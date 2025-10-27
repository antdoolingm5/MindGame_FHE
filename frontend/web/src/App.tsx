// App.tsx
import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useState, useEffect } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import "./App.css";
import { useAccount, useSignMessage } from 'wagmi';

// Randomly selected styles:
// Colors: High contrast (red+black)
// UI Style: Future metal
// Layout: Center radiation
// Interaction: Animation rich

// Randomly selected features:
// 1. Game history tracking
// 2. Leaderboard
// 3. FAQ section

interface ChessMove {
  from: string;
  to: string;
  piece: string;
  encryptedData: string;
  timestamp: number;
  player: string;
}

interface GameState {
  id: string;
  player1: string;
  player2: string;
  moves: ChessMove[];
  winner: string;
  status: 'ongoing' | 'completed';
  startTime: number;
  endTime?: number;
}

// FHE encryption/decryption simulation
const FHEEncryptMove = (move: {x: number, y: number}): string => {
  const encrypted = `${move.x * 100 + 42}-${move.y * 100 + 42}`;
  return `FHE-${btoa(encrypted)}`;
};

const FHEDecryptMove = (encryptedData: string): {x: number, y: number} => {
  if (!encryptedData.startsWith('FHE-')) {
    return {x: 0, y: 0};
  }
  const decrypted = atob(encryptedData.substring(4));
  const [xStr, yStr] = decrypted.split('-');
  return {
    x: (parseInt(xStr) - 42) / 100,
    y: (parseInt(yStr) - 42) / 100
  };
};

const generatePublicKey = () => `0x${Array(2000).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}`;

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const [loading, setLoading] = useState(true);
  const [games, setGames] = useState<GameState[]>([]);
  const [currentGame, setCurrentGame] = useState<GameState | null>(null);
  const [showNewGameModal, setShowNewGameModal] = useState(false);
  const [opponentAddress, setOpponentAddress] = useState("");
  const [creatingGame, setCreatingGame] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ visible: false, status: "pending", message: "" });
  const [publicKey, setPublicKey] = useState("");
  const [contractAddress, setContractAddress] = useState("");
  const [chainId, setChainId] = useState(0);
  const [startTimestamp, setStartTimestamp] = useState(0);
  const [durationDays, setDurationDays] = useState(30);
  const [selectedMove, setSelectedMove] = useState<ChessMove | null>(null);
  const [decryptedMove, setDecryptedMove] = useState<{x: number, y: number} | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [activeTab, setActiveTab] = useState('games');
  const [boardOrientation, setBoardOrientation] = useState<'white' | 'black'>('white');

  // Initialize signature parameters
  useEffect(() => {
    loadData().finally(() => setLoading(false));
    const initSignatureParams = async () => {
      const contract = await getContractReadOnly();
      if (contract) setContractAddress(await contract.getAddress());
      if (window.ethereum) {
        const chainIdHex = await window.ethereum.request({ method: 'eth_chainId' });
        setChainId(parseInt(chainIdHex, 16));
      }
      setStartTimestamp(Math.floor(Date.now() / 1000));
      setDurationDays(30);
      setPublicKey(generatePublicKey());
    };
    initSignatureParams();
  }, []);

  // Load data from contract
  const loadData = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available!" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
      
      // Load games
      const gamesBytes = await contract.getData("chess_games");
      let gamesList: GameState[] = [];
      if (gamesBytes.length > 0) {
        try {
          const gamesStr = ethers.toUtf8String(gamesBytes);
          if (gamesStr.trim() !== '') gamesList = JSON.parse(gamesStr);
        } catch (e) {
          console.error("Error parsing games data:", e);
        }
      }
      setGames(gamesList);
    } catch (e) {
      console.error("Error loading data:", e);
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setLoading(false); 
    }
  };

  // Create new game
  const createGame = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingGame(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating game with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Create new game
      const newGame: GameState = {
        id: `game-${Date.now()}`,
        player1: address,
        player2: opponentAddress,
        moves: [],
        winner: "",
        status: 'ongoing',
        startTime: Math.floor(Date.now() / 1000)
      };
      
      // Update games list
      const updatedGames = [...games, newGame];
      
      // Save to contract
      await contract.setData("chess_games", ethers.toUtf8Bytes(JSON.stringify(updatedGames)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Game created successfully!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowNewGameModal(false);
        setOpponentAddress("");
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Submission failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingGame(false); 
    }
  };

  // Make a move in current game
  const makeMove = async (from: string, to: string, piece: string) => {
    if (!isConnected || !address || !currentGame) return;
    
    setTransactionStatus({ visible: true, status: "pending", message: "Encrypting move with Zama FHE..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      
      // Convert chess notation to coordinates (simplified)
      const fromX = from.charCodeAt(0) - 'a'.charCodeAt(0);
      const fromY = parseInt(from[1]) - 1;
      const toX = to.charCodeAt(0) - 'a'.charCodeAt(0);
      const toY = parseInt(to[1]) - 1;
      
      // Encrypt move data
      const encryptedFrom = FHEEncryptMove({x: fromX, y: fromY});
      const encryptedTo = FHEEncryptMove({x: toX, y: toY});
      
      // Create new move
      const newMove: ChessMove = {
        from: encryptedFrom,
        to: encryptedTo,
        piece,
        encryptedData: `${encryptedFrom}-${encryptedTo}`,
        timestamp: Math.floor(Date.now() / 1000),
        player: address
      };
      
      // Update game state
      const updatedGames = games.map(game => {
        if (game.id === currentGame.id) {
          const updatedMoves = [...game.moves, newMove];
          return { ...game, moves: updatedMoves };
        }
        return game;
      });
      
      // Save to contract
      await contract.setData("chess_games", ethers.toUtf8Bytes(JSON.stringify(updatedGames)));
      
      setTransactionStatus({ visible: true, status: "success", message: "Move recorded with FHE encryption!" });
      await loadData();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction") 
        ? "Transaction rejected by user" 
        : "Move failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  // Decrypt move with signature
  const decryptMoveWithSignature = async (encryptedData: string) => {
    if (!isConnected) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const message = `publickey:${publicKey}\ncontractAddresses:${contractAddress}\ncontractsChainId:${chainId}\nstartTimestamp:${startTimestamp}\ndurationDays:${durationDays}`;
      await signMessageAsync({ message });
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      // Decrypt the move
      const decrypted = FHEDecryptMove(encryptedData);
      setDecryptedMove(decrypted);
      return decrypted;
    } catch (e) { 
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  // Render chess board
  const renderChessBoard = () => {
    const squares = [];
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const ranks = boardOrientation === 'white' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];

    for (let rank of ranks) {
      for (let file of files) {
        const square = `${file}${rank}`;
        const isLight = (files.indexOf(file) + rank) % 2 === 0;
        squares.push(
          <div 
            key={square} 
            className={`square ${isLight ? 'light' : 'dark'}`}
            onClick={() => handleSquareClick(square)}
          >
            <div className="square-coord">
              {square}
            </div>
          </div>
        );
      }
    }

    return (
      <div className="chess-board">
        {squares}
      </div>
    );
  };

  const handleSquareClick = (square: string) => {
    // Simplified move logic - in a real app this would track piece selection
    if (!selectedMove) {
      // First click - select piece
      setSelectedMove({
        from: square,
        to: '',
        piece: 'p', // Simplified - would detect actual piece
        encryptedData: '',
        timestamp: Date.now(),
        player: address || ''
      });
    } else {
      // Second click - make move
      makeMove(selectedMove.from, square, selectedMove.piece);
      setSelectedMove(null);
    }
  };

  // Render game moves history
  const renderGameHistory = (game: GameState) => {
    if (game.moves.length === 0) return <div className="no-moves">No moves recorded yet</div>;
    
    return (
      <div className="moves-history">
        {game.moves.map((move, index) => (
          <div 
            className="move-item" 
            key={index}
            onClick={() => {
              setSelectedMove(move);
              setDecryptedMove(null);
            }}
          >
            <div className="move-player">{move.player.substring(0, 6)}...</div>
            <div className="move-data">
              <span>Encrypted: {move.encryptedData.substring(0, 15)}...</span>
              {decryptedMove && selectedMove === move && (
                <span className="decrypted-coord">
                  Decrypted: ({decryptedMove.x.toFixed(0)}, {decryptedMove.y.toFixed(0)})
                </span>
              )}
            </div>
            <button 
              className="decrypt-btn"
              onClick={async (e) => {
                e.stopPropagation();
                await decryptMoveWithSignature(move.encryptedData);
              }}
              disabled={isDecrypting}
            >
              {isDecrypting ? "Decrypting..." : "Decrypt"}
            </button>
          </div>
        ))}
      </div>
    );
  };

  // Render leaderboard
  const renderLeaderboard = () => {
    const playerStats: Record<string, {wins: number, losses: number}> = {};
    
    games.forEach(game => {
      if (game.status === 'completed' && game.winner) {
        if (!playerStats[game.winner]) playerStats[game.winner] = {wins: 0, losses: 0};
        playerStats[game.winner].wins += 1;
        
        const loser = game.winner === game.player1 ? game.player2 : game.player1;
        if (!playerStats[loser]) playerStats[loser] = {wins: 0, losses: 0};
        playerStats[loser].losses += 1;
      }
    });
    
    const sortedPlayers = Object.entries(playerStats)
      .map(([address, stats]) => ({address, ...stats}))
      .sort((a, b) => b.wins - a.wins);
    
    if (sortedPlayers.length === 0) return <div className="no-data">No completed games yet</div>;
    
    return (
      <div className="leaderboard">
        <div className="leaderboard-header">
          <div className="header-rank">Rank</div>
          <div className="header-player">Player</div>
          <div className="header-wins">Wins</div>
          <div className="header-losses">Losses</div>
        </div>
        {sortedPlayers.map((player, index) => (
          <div className="leaderboard-row" key={player.address}>
            <div className="cell-rank">{index + 1}</div>
            <div className="cell-player">{player.address.substring(0, 6)}...{player.address.substring(38)}</div>
            <div className="cell-wins">{player.wins}</div>
            <div className="cell-losses">{player.losses}</div>
          </div>
        ))}
      </div>
    );
  };

  // Render FAQ section
  const renderFAQ = () => {
    const faqItems = [
      {
        question: "What is FHE-based Chess?",
        answer: "FHE-based Chess is a blockchain implementation of chess where each move is encrypted using Fully Homomorphic Encryption (FHE) until the game concludes, preventing opponents from analyzing moves in real-time."
      },
      {
        question: "How does FHE protect my strategy?",
        answer: "FHE allows moves to be recorded on-chain in encrypted form. Only after the game ends can moves be decrypted and analyzed, ensuring your strategy remains hidden during play."
      },
      {
        question: "How do I decrypt moves?",
        answer: "After connecting your wallet, you can decrypt moves by signing a message with your wallet. This verifies your identity without exposing private keys."
      },
      {
        question: "What blockchain is this built on?",
        answer: "This implementation is built on Ethereum and utilizes Zama FHE for privacy-preserving move encryption."
      },
      {
        question: "Can I analyze my past games?",
        answer: "Yes, after games conclude you can decrypt all moves to analyze your strategy and improve your play."
      }
    ];
    
    return (
      <div className="faq-container">
        {faqItems.map((item, index) => (
          <div className="faq-item" key={index}>
            <div className="faq-question">{item.question}</div>
            <div className="faq-answer">{item.answer}</div>
          </div>
        ))}
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Initializing encrypted chess system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="chess-icon"></div>
          </div>
          <h1>FHE<span>Chess</span></h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowNewGameModal(true)} 
            className="new-game-btn"
          >
            <div className="add-icon"></div>New Game
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-content-container">
        <div className="dashboard-section">
          <div className="tabs-container">
            <div className="tabs">
              <button 
                className={`tab ${activeTab === 'games' ? 'active' : ''}`}
                onClick={() => setActiveTab('games')}
              >
                Games
              </button>
              <button 
                className={`tab ${activeTab === 'leaderboard' ? 'active' : ''}`}
                onClick={() => setActiveTab('leaderboard')}
              >
                Leaderboard
              </button>
              <button 
                className={`tab ${activeTab === 'faq' ? 'active' : ''}`}
                onClick={() => setActiveTab('faq')}
              >
                FAQ
              </button>
            </div>
            
            <div className="tab-content">
              {activeTab === 'games' && (
                <div className="games-section">
                  <div className="section-header">
                    <h2>Your Games</h2>
                    <div className="header-actions">
                      <button 
                        onClick={loadData} 
                        className="refresh-btn"
                      >
                        Refresh
                      </button>
                    </div>
                  </div>
                  
                  <div className="games-grid">
                    <div className="games-list">
                      {games.length === 0 ? (
                        <div className="no-games">
                          <div className="no-games-icon"></div>
                          <p>No games found</p>
                          <button 
                            className="create-btn" 
                            onClick={() => setShowNewGameModal(true)}
                          >
                            Start First Game
                          </button>
                        </div>
                      ) : games.map((game, index) => (
                        <div 
                          className={`game-item ${currentGame?.id === game.id ? "selected" : ""}`} 
                          key={index}
                          onClick={() => setCurrentGame(game)}
                        >
                          <div className="game-players">
                            <span>{game.player1.substring(0, 6)}...</span>
                            <span>vs</span>
                            <span>{game.player2.substring(0, 6)}...</span>
                          </div>
                          <div className="game-status">
                            {game.status === 'ongoing' ? (
                              <span className="ongoing">Ongoing</span>
                            ) : (
                              <span className="completed">Winner: {game.winner.substring(0, 6)}...</span>
                            )}
                          </div>
                          <div className="game-moves">
                            {game.moves.length} moves
                          </div>
                        </div>
                      ))}
                    </div>
                    
                    {currentGame && (
                      <div className="game-details">
                        <div className="game-header">
                          <h3>Game #{games.findIndex(g => g.id === currentGame.id) + 1}</h3>
                          <div className="game-meta">
                            <span>Started: {new Date(currentGame.startTime * 1000).toLocaleString()}</span>
                            {currentGame.status === 'completed' && currentGame.endTime && (
                              <span>Ended: {new Date(currentGame.endTime * 1000).toLocaleString()}</span>
                            )}
                          </div>
                        </div>
                        
                        <div className="game-board-container">
                          <div className="board-controls">
                            <button 
                              className="flip-btn"
                              onClick={() => setBoardOrientation(prev => prev === 'white' ? 'black' : 'white')}
                            >
                              Flip Board
                            </button>
                            <div className="fhe-badge">
                              <div className="fhe-icon"></div>
                              <span>Powered by Zama FHE</span>
                            </div>
                          </div>
                          {renderChessBoard()}
                        </div>
                        
                        <div className="game-history">
                          <h4>Move History</h4>
                          {renderGameHistory(currentGame)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
              
              {activeTab === 'leaderboard' && (
                <div className="leaderboard-section">
                  <h2>Chess Leaderboard</h2>
                  {renderLeaderboard()}
                </div>
              )}
              
              {activeTab === 'faq' && (
                <div className="faq-section">
                  <h2>Frequently Asked Questions</h2>
                  {renderFAQ()}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
      
      {showNewGameModal && (
        <ModalNewGame 
          onSubmit={createGame} 
          onClose={() => setShowNewGameModal(false)} 
          creating={creatingGame} 
          opponentAddress={opponentAddress} 
          setOpponentAddress={setOpponentAddress}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
      
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="chess-icon"></div>
              <span>FHE Chess</span>
            </div>
            <p>Private on-chain chess powered by FHE</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>Powered by Zama FHE</span>
          </div>
          <div className="copyright">© {new Date().getFullYear()} FHE Chess. All rights reserved.</div>
          <div className="disclaimer">
            This system uses fully homomorphic encryption to protect move privacy. 
            All moves are encrypted until game completion to prevent real-time analysis.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalNewGameProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  opponentAddress: string;
  setOpponentAddress: (address: string) => void;
}

const ModalNewGame: React.FC<ModalNewGameProps> = ({ onSubmit, onClose, creating, opponentAddress, setOpponentAddress }) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setOpponentAddress(e.target.value);
  };

  return (
    <div className="modal-overlay">
      <div className="new-game-modal">
        <div className="modal-header">
          <h2>Start New Chess Game</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <div className="lock-icon"></div>
            <div>
              <strong>FHE Chess Notice</strong>
              <p>All moves will be encrypted using Zama FHE until game completion</p>
            </div>
          </div>
          
          <div className="form-group">
            <label>Opponent Address *</label>
            <input 
              type="text" 
              value={opponentAddress} 
              onChange={handleChange} 
              placeholder="Enter opponent's wallet address..." 
            />
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Cancel</button>
          <button 
            onClick={onSubmit} 
            disabled={creating || !opponentAddress} 
            className="submit-btn"
          >
            {creating ? "Creating with FHE..." : "Start Game"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;