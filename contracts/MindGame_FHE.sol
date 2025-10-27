pragma solidity ^0.8.24;

import { FHE, euint32, ebool } from "@fhevm/solidity/lib/FHE.sol";
import { SepoliaConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract MindGameFHE is SepoliaConfig {
    using FHE for euint32;
    using FHE for ebool;

    address public owner;
    mapping(address => bool) public providers;
    mapping(address => uint256) public lastSubmissionTime;
    mapping(address => uint256) public lastDecryptionRequestTime;
    uint256 public cooldownSeconds;
    bool public paused;
    uint256 public currentBatchId;
    bool public batchOpen;

    struct DecryptionContext {
        uint256 batchId;
        bytes32 stateHash;
        bool processed;
    }
    mapping(uint256 => DecryptionContext) public decryptionContexts;

    struct Game {
        euint32 id;
        euint32 whitePlayerId;
        euint32 blackPlayerId;
        euint32 status; // 0: Ongoing, 1: White Won, 2: Black Won, 3: Draw
        euint32 movesCount;
        euint32[64] board; // Encrypted board state (e.g., 0=empty, 1=white pawn, 2=black pawn, etc.)
    }
    mapping(uint256 => Game) public games; // gameId => Game
    mapping(uint256 => euint32[64]) public gameHistory; // gameId => encrypted board state history (flattened)

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);
    event ProviderAdded(address indexed provider);
    event ProviderRemoved(address indexed provider);
    event CooldownSet(uint256 oldCooldownSeconds, uint256 newCooldownSeconds);
    event Paused(address account);
    event Unpaused(address account);
    event BatchOpened(uint256 batchId);
    event BatchClosed(uint256 batchId);
    event GameCreated(uint256 indexed gameId, euint32 indexed whitePlayerId, euint32 indexed blackPlayerId);
    event MoveSubmitted(uint256 indexed gameId, euint32 indexed playerId, euint32 encryptedMove);
    event DecryptionRequested(uint256 indexed requestId, uint256 batchId, bytes32 stateHash);
    event GameDecided(uint256 indexed gameId, euint32 status);

    error NotOwner();
    error NotProvider();
    error PausedContract();
    error CooldownActive();
    error BatchNotOpen();
    error GameNotFound();
    error InvalidPlayer();
    error InvalidMove();
    error GameNotOngoing();
    error ReplayDetected();
    error StateMismatch();
    error InvalidProof();
    error DecryptionFailed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    modifier onlyProvider() {
        if (!providers[msg.sender]) revert NotProvider();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert PausedContract();
        _;
    }

    modifier checkCooldownSubmission() {
        if (block.timestamp < lastSubmissionTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    modifier checkCooldownDecryption() {
        if (block.timestamp < lastDecryptionRequestTime[msg.sender] + cooldownSeconds) {
            revert CooldownActive();
        }
        _;
    }

    constructor() {
        owner = msg.sender;
        providers[msg.sender] = true;
        cooldownSeconds = 10; // Default cooldown
        currentBatchId = 1;
        batchOpen = false;
        emit ProviderAdded(msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        address previousOwner = owner;
        owner = newOwner;
        emit OwnershipTransferred(previousOwner, newOwner);
    }

    function addProvider(address provider) external onlyOwner {
        providers[provider] = true;
        emit ProviderAdded(provider);
    }

    function removeProvider(address provider) external onlyOwner {
        providers[provider] = false;
        emit ProviderRemoved(provider);
    }

    function setCooldownSeconds(uint256 newCooldownSeconds) external onlyOwner {
        uint256 oldCooldownSeconds = cooldownSeconds;
        cooldownSeconds = newCooldownSeconds;
        emit CooldownSet(oldCooldownSeconds, newCooldownSeconds);
    }

    function pause() external onlyOwner whenNotPaused {
        paused = true;
        emit Paused(msg.sender);
    }

    function unpause() external onlyOwner {
        paused = false;
        emit Unpaused(msg.sender);
    }

    function openBatch() external onlyOwner whenNotPaused {
        if (batchOpen) {
            currentBatchId++;
        }
        batchOpen = true;
        emit BatchOpened(currentBatchId);
    }

    function closeBatch() external onlyOwner whenNotPaused {
        if (!batchOpen) revert BatchNotOpen();
        batchOpen = false;
        emit BatchClosed(currentBatchId);
    }

    function createGame(euint32 whitePlayerId, euint32 blackPlayerId) external onlyProvider whenNotPaused checkCooldownSubmission {
        if (!batchOpen) revert BatchNotOpen();
        lastSubmissionTime[msg.sender] = block.timestamp;

        uint256 gameId = uint256(keccak256(abi.encodePacked(block.timestamp, whitePlayerId, blackPlayerId)));
        Game storage game = games[gameId];
        game.id = FHE.asEuint32(uint32(gameId));
        game.whitePlayerId = whitePlayerId;
        game.blackPlayerId = blackPlayerId;
        game.status = FHE.asEuint32(0); // Ongoing
        game.movesCount = FHE.asEuint32(0);

        // Initialize board to empty (0)
        for (uint i = 0; i < 64; i++) {
            game.board[i] = FHE.asEuint32(0);
        }
        gameHistory[gameId] = game.board;

        emit GameCreated(gameId, whitePlayerId, blackPlayerId);
    }

    function submitMove(uint256 gameId, euint32 playerId, euint32 encryptedMove) external onlyProvider whenNotPaused checkCooldownSubmission {
        if (!batchOpen) revert BatchNotOpen();
        lastSubmissionTime[msg.sender] = block.timestamp;

        Game storage game = games[gameId];
        if (game.id.isZero()) revert GameNotFound();
        if (!game.status.eq(FHE.asEuint32(0))) revert GameNotOngoing(); // Game must be ongoing

        bool isWhite = playerId.eq(game.whitePlayerId);
        bool isBlack = playerId.eq(game.blackPlayerId);
        if (!isWhite && !isBlack) revert InvalidPlayer();

        // Simplified move logic: encryptedMove contains piece type and position
        // Actual game logic would be more complex (e.g., validate move, update board)
        // Here, we just store the move and increment count for demonstration
        // A real implementation would update game.board and gameHistory

        game.movesCount = game.movesCount.add(FHE.asEuint32(1));
        // Example: store the encrypted move in a conceptual "moves list"
        // In a real game, this would update the board state.
        // For this example, we'll just emit the move.

        emit MoveSubmitted(gameId, playerId, encryptedMove);
    }

    function requestGameResultDecryption(uint256 gameId) external onlyProvider whenNotPaused checkCooldownDecryption {
        if (batchOpen) revert BatchNotOpen(); // Only allow decryption requests after batch is closed
        lastDecryptionRequestTime[msg.sender] = block.timestamp;

        Game storage game = games[gameId];
        if (game.id.isZero()) revert GameNotFound();

        // Prepare ciphertexts for decryption: game status
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = game.status.toBytes32();

        bytes32 stateHash = keccak256(abi.encode(cts, address(this)));
        uint256 requestId = FHE.requestDecryption(cts, this.myCallback.selector);

        decryptionContexts[requestId] = DecryptionContext({
            batchId: currentBatchId,
            stateHash: stateHash,
            processed: false
        });

        emit DecryptionRequested(requestId, currentBatchId, stateHash);
    }

    function myCallback(uint256 requestId, bytes memory cleartexts, bytes memory proof) external {
        if (decryptionContexts[requestId].processed) revert ReplayDetected();

        // Rebuild cts from current contract storage in the exact same order
        // For this example, we need to know which game's status was requested.
        // This simplified example assumes we can retrieve the game ID from the request context or it's fixed.
        // In a more robust system, the DecryptionContext would store the gameId.
        // For this demo, we'll assume the request was for a specific game (e.g., gameId = 1 for simplicity).
        // A real implementation would need to map requestId to the specific game data.
        // This is a simplification for the example.
        uint256 gameId = 1; // Example: hardcoded gameId. In reality, this would be stored in DecryptionContext.

        Game storage game = games[gameId];
        if (game.id.isZero()) revert GameNotFound();

        bytes32[] memory currentCts = new bytes32[](1);
        currentCts[0] = game.status.toBytes32();

        bytes32 currentStateHash = keccak256(abi.encode(currentCts, address(this)));
        if (currentStateHash != decryptionContexts[requestId].stateHash) {
            revert StateMismatch();
        }

        // @dev: State hash verification ensures that the contract state (specifically the ciphertexts)
        // hasn't changed between the decryption request and the callback execution.
        // This prevents scenarios where an attacker might alter the state after a request
        // but before decryption, leading to inconsistent or maliciously influenced results.

        FHE.checkSignatures(requestId, cleartexts, proof);
        // @dev: Proof verification (checkSignatures) is crucial for ensuring that the decryption
        // was performed correctly by the FHEVM network and that the cleartexts are authentic
        // and correspond to the original ciphertexts.

        // Decode cleartexts
        // cleartexts is abi.encodePacked of all decrypted values
        // Each euint32 is 4 bytes
        uint256 statusValue = uint256(uint32(bytes4(cleartexts)));

        // Finalize
        decryptionContexts[requestId].processed = true;

        // Emit event with the decrypted game status
        emit GameDecided(gameId, FHE.asEuint32(uint32(statusValue)));
    }

    function _hashCiphertexts(bytes32[] memory cts) internal pure returns (bytes32) {
        return keccak256(abi.encode(cts, address(this)));
    }

    function _initIfNeeded(euint32 storage item, uint32 value) internal {
        if (item.isZero()) {
            item = FHE.asEuint32(value);
        }
    }

    function _requireInitialized(euint32 storage item) internal view {
        if (item.isZero()) {
            revert("NotInitialized");
        }
    }
}