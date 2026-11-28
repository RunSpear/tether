import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { evaluateMoveQuality, getBotMove } from './bot/minimax';
import { Board } from './components/Board';
import { Header, type Theme } from './components/Header';
import { MatchModal } from './components/MatchModal';
import { PieceTray } from './components/PieceTray';
import { RulesModal } from './components/RulesModal';
import {
  applyMove,
  createInitialState,
  createInitialStats,
  getLegalSlidesForPiece,
  getLegalSwapsForPiece,
  getOldestPiece,
  getOpponent,
  getPhase,
  getPiecesPerPlayer,
  isCellLocked,
  recordEvaluation,
  resolveTiebreaker,
} from './engine/rules';
import type {
  Difficulty,
  GameMode,
  GameState,
  GridSize,
  Move,
  MoveEvaluation,
  MovementMode,
  Player,
  PlayerStats,
} from './engine/types';

interface PendingEval {
  matchId: number;
  stateBeforeMove: GameState;
  move: Move;
}

const BOT_DELAY_MS = 360;
const THEME_STORAGE_KEY = 'tether-theme';

function getInitialTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage access errors.
  }
  return 'light';
}

export function App() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [mode, setMode] = useState<GameMode>('bot');
  const [difficulty, setDifficulty] = useState<Difficulty>('Medium');
  const [gridSize, setGridSize] = useState<GridSize>(3);
  const [movementMode, setMovementMode] = useState<MovementMode>('free');
  const [swapMode, setSwapMode] = useState<boolean>(false);
  const [humanPlayer, setHumanPlayer] = useState<Player>('X');

  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialState(false, 'free', 3),
  );
  const [stats, setStats] = useState<Record<Player, PlayerStats>>(() => createInitialStats());
  const [lastHumanEval, setLastHumanEval] = useState<MoveEvaluation | null>(null);

  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [isSwapArmed, setIsSwapArmed] = useState<boolean>(false);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);
  const [isRulesOpen, setIsRulesOpen] = useState<boolean>(false);
  const [isMatchModalOpen, setIsMatchModalOpen] = useState<boolean>(false);

  const matchIdRef = useRef<number>(1);
  const pendingEvalsRef = useRef<PendingEval[]>([]);
  const evalTimerRef = useRef<number | null>(null);

  const phase = getPhase(gameState);
  const isFinished = gameState.status.state !== 'playing';
  const botPlayer = getOpponent(humanPlayer);
  const isBotTurn = mode === 'bot' && gameState.currentTurn === botPlayer && !isFinished;

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage access errors.
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const clearPendingEvaluations = useCallback(() => {
    if (evalTimerRef.current !== null) {
      window.clearTimeout(evalTimerRef.current);
      evalTimerRef.current = null;
    }
    pendingEvalsRef.current = [];
  }, []);

  const drainEvaluationsSync = useCallback(
    (targetMatchId: number) => {
      if (evalTimerRef.current !== null) {
        window.clearTimeout(evalTimerRef.current);
        evalTimerRef.current = null;
      }
      const items = pendingEvalsRef.current.filter((item) => item.matchId === targetMatchId);
      pendingEvalsRef.current = [];
      if (items.length === 0) return;

      const evals = items.map((item) => evaluateMoveQuality(item.stateBeforeMove, item.move));
      if (matchIdRef.current !== targetMatchId) return;

      setStats((prev) => {
        let updated = prev;
        for (let i = 0; i < evals.length; i++) {
          updated = recordEvaluation(updated, evals[i]);
        }
        return updated;
      });

      const latestHuman = [...evals]
        .reverse()
        .find((ev) => mode === 'human' || ev.player === humanPlayer);
      if (latestHuman) {
        setLastHumanEval(latestHuman);
      }
    },
    [humanPlayer, mode],
  );

  const scheduleEvaluation = useCallback(
    (stateBeforeMove: GameState, move: Move, isTerminal: boolean) => {
      const currentMatchId = matchIdRef.current;
      pendingEvalsRef.current.push({
        matchId: currentMatchId,
        stateBeforeMove,
        move,
      });

      if (isTerminal) {
        drainEvaluationsSync(currentMatchId);
        return;
      }

      if (evalTimerRef.current === null) {
        evalTimerRef.current = window.setTimeout(() => {
          evalTimerRef.current = null;
          const nextItem = pendingEvalsRef.current.shift();
          if (!nextItem || nextItem.matchId !== matchIdRef.current) return;

          const evaluation = evaluateMoveQuality(nextItem.stateBeforeMove, nextItem.move);
          if (nextItem.matchId !== matchIdRef.current) return;

          setStats((prev) => recordEvaluation(prev, evaluation));
          if (mode === 'human' || evaluation.player === humanPlayer) {
            setLastHumanEval(evaluation);
          }

          if (pendingEvalsRef.current.length > 0) {
            evalTimerRef.current = window.setTimeout(() => {
              evalTimerRef.current = null;
              drainEvaluationsSync(matchIdRef.current);
            }, 0);
          }
        }, 0);
      }
    },
    [drainEvaluationsSync, humanPlayer, mode],
  );

  const resetMatch = useCallback(
    (
      nextSwapMode: boolean,
      nextMovementMode: MovementMode = movementMode,
      nextGridSize: GridSize = gridSize,
    ) => {
      matchIdRef.current += 1;
      clearPendingEvaluations();
      setGameState(createInitialState(nextSwapMode, nextMovementMode, nextGridSize));
      setStats(createInitialStats());
      setLastHumanEval(null);
      setSelectedCell(null);
      setIsSwapArmed(false);
      setIsBotThinking(false);
      setIsMatchModalOpen(false);
    },
    [clearPendingEvaluations, gridSize, movementMode],
  );

  const handleModeChange = useCallback(
    (nextMode: GameMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      resetMatch(swapMode, movementMode, gridSize);
    },
    [gridSize, mode, movementMode, resetMatch, swapMode],
  );

  const handleDifficultyChange = useCallback(
    (nextDifficulty: Difficulty) => {
      if (nextDifficulty === difficulty) return;
      setDifficulty(nextDifficulty);
      resetMatch(swapMode, movementMode, gridSize);
    },
    [difficulty, gridSize, movementMode, resetMatch, swapMode],
  );

  const handleGridSizeChange = useCallback(
    (nextGridSize: GridSize) => {
      if (nextGridSize === gridSize) return;
      setGridSize(nextGridSize);
      resetMatch(swapMode, movementMode, nextGridSize);
    },
    [gridSize, movementMode, resetMatch, swapMode],
  );

  const handleMovementModeChange = useCallback(
    (nextMovementMode: MovementMode) => {
      if (nextMovementMode === movementMode) return;
      setMovementMode(nextMovementMode);
      resetMatch(swapMode, nextMovementMode, gridSize);
    },
    [gridSize, movementMode, resetMatch, swapMode],
  );

  const handleToggleSwapMode = useCallback(
    (enabled: boolean) => {
      if (enabled === swapMode) return;
      setSwapMode(enabled);
      resetMatch(enabled, movementMode, gridSize);
    },
    [gridSize, movementMode, resetMatch, swapMode],
  );

  const handleHumanPlayerChange = useCallback(
    (nextPlayer: Player) => {
      if (nextPlayer === humanPlayer) return;
      setHumanPlayer(nextPlayer);
      resetMatch(swapMode, movementMode, gridSize);
    },
    [gridSize, humanPlayer, movementMode, resetMatch, swapMode],
  );

  const commitMove = useCallback(
    (move: Move) => {
      const nextState = applyMove(gameState, move);
      const terminal = nextState.status.state !== 'playing';
      scheduleEvaluation(gameState, move, terminal);
      setGameState(nextState);
      setSelectedCell(null);
      setIsSwapArmed(false);
      if (terminal) {
        setIsMatchModalOpen(true);
      }
    },
    [gameState, scheduleEvaluation],
  );

  // Bot turn execution with brief natural delay.
  useEffect(() => {
    if (!isBotTurn) {
      setIsBotThinking(false);
      return;
    }

    const activeMatchId = matchIdRef.current;
    setIsBotThinking(true);

    const timerId = window.setTimeout(() => {
      if (matchIdRef.current !== activeMatchId) return;
      const botMove = getBotMove(gameState, difficulty);
      const nextState = applyMove(gameState, botMove);
      const terminal = nextState.status.state !== 'playing';
      scheduleEvaluation(gameState, botMove, terminal);
      setGameState(nextState);
      setSelectedCell(null);
      setIsSwapArmed(false);
      setIsBotThinking(false);
      if (terminal) {
        setIsMatchModalOpen(true);
      }
    }, BOT_DELAY_MS);

    return () => {
      window.clearTimeout(timerId);
    };
  }, [difficulty, gameState, isBotTurn, scheduleEvaluation]);

  useEffect(() => {
    return () => {
      clearPendingEvaluations();
    };
  }, [clearPendingEvaluations]);

  // In FIFO Phase 2 (when Swap is not armed), automatically select the active player's oldest piece.
  const effectiveSelectedCell = useMemo(() => {
    if (
      gameState.movementMode === 'fifo' &&
      phase === 'movement' &&
      !isSwapArmed &&
      !isBotTurn &&
      !isFinished
    ) {
      return getOldestPiece(gameState, gameState.currentTurn);
    }
    return selectedCell;
  }, [gameState, isBotTurn, isFinished, isSwapArmed, phase, selectedCell]);

  const validSlideTargets = useMemo(() => {
    if (effectiveSelectedCell === null || phase !== 'movement' || isBotTurn || isFinished) {
      return [];
    }
    return getLegalSlidesForPiece(gameState, effectiveSelectedCell);
  }, [effectiveSelectedCell, gameState, isBotTurn, isFinished, phase]);

  const validSwapTargets = useMemo(() => {
    if (
      effectiveSelectedCell === null ||
      phase !== 'movement' ||
      !isSwapArmed ||
      isBotTurn ||
      isFinished
    ) {
      return [];
    }
    return getLegalSwapsForPiece(gameState, effectiveSelectedCell);
  }, [effectiveSelectedCell, gameState, isBotTurn, isFinished, isSwapArmed, phase]);

  const handleCellClick = useCallback(
    (index: number) => {
      if (isFinished || isBotTurn) return;

      if (phase === 'placement') {
        if (gameState.board[index] !== null) return;
        if (isCellLocked(gameState, index)) return;
        commitMove({ type: 'place', to: index });
        return;
      }

      if (gameState.movementMode === 'fifo' && !isSwapArmed) {
        if (effectiveSelectedCell !== null && validSlideTargets.includes(index)) {
          commitMove({ type: 'slide', from: effectiveSelectedCell, to: index });
        }
        return;
      }

      const cellOwner = gameState.board[index];

      // Clicking own piece selects or switches selection.
      if (cellOwner === gameState.currentTurn) {
        setSelectedCell((prev) => (prev === index ? null : index));
        return;
      }

      if (effectiveSelectedCell === null) return;

      if (isSwapArmed) {
        if (validSwapTargets.includes(index)) {
          commitMove({ type: 'swap', from: effectiveSelectedCell, to: index });
        }
        return;
      }

      if (validSlideTargets.includes(index)) {
        commitMove({ type: 'slide', from: effectiveSelectedCell, to: index });
      }
    },
    [
      commitMove,
      effectiveSelectedCell,
      gameState,
      isBotTurn,
      isFinished,
      isSwapArmed,
      phase,
      validSlideTargets,
      validSwapTargets,
    ],
  );

  const handleToggleSwapButton = useCallback(
    (player: Player) => {
      if (isFinished || isBotTurn || phase !== 'movement' || !gameState.swapMode) return;
      if (gameState.currentTurn !== player) return;
      const hasSwap = player === 'X' ? gameState.xHasSwap : gameState.oHasSwap;
      if (!hasSwap) return;
      setSelectedCell(null);
      setIsSwapArmed((prev) => !prev);
    },
    [
      gameState.currentTurn,
      gameState.oHasSwap,
      gameState.swapMode,
      gameState.xHasSwap,
      isBotTurn,
      isFinished,
      phase,
    ],
  );

  const getPlayerLabel = useCallback(
    (player: Player) => {
      if (mode === 'bot') {
        return player === humanPlayer ? `You (${player})` : `Bot · ${difficulty} (${player})`;
      }
      return `Player ${player}`;
    },
    [difficulty, humanPlayer, mode],
  );

  const xLabel = getPlayerLabel('X');
  const oLabel = getPlayerLabel('O');

  const statusText = useMemo(() => {
    if (gameState.status.state === 'won') {
      const winnerName = gameState.status.winner === 'X' ? xLabel : oLabel;
      return `${winnerName} wins`;
    }
    if (gameState.status.state === 'draw-repetition') {
      const tie = resolveTiebreaker(stats);
      if (tie.reason === 'tiebreaker' && tie.winner !== null) {
        return `3× Draw · ${tie.winner === 'X' ? xLabel : oLabel} wins tiebreaker`;
      }
      return '3× Repetition · True Draw';
    }
    if (isBotThinking) {
      return `Bot (${difficulty}) is thinking…`;
    }
    const turnName = gameState.currentTurn === 'X' ? xLabel : oLabel;
    if (phase === 'placement') {
      if (gameState.moveCount < 2) {
        return gameState.gridSize === 4
          ? `${turnName}: place a piece (center 4 locked)`
          : `${turnName}: place a piece (center locked)`;
      }
      return `${turnName}: place a piece`;
    }
    if (isSwapArmed) {
      return effectiveSelectedCell !== null
        ? `${turnName}: tap any opponent piece to swap`
        : `${turnName}: select a piece to swap`;
    }
    if (gameState.movementMode === 'fifo') {
      return `${turnName}: move your oldest piece to an empty square`;
    }
    if (effectiveSelectedCell === null) {
      return mode === 'bot'
        ? 'Select one of your pieces to move'
        : `${turnName}: select one of your pieces to move`;
    }
    return `${turnName}: tap any empty square to move`;
  }, [
    difficulty,
    effectiveSelectedCell,
    gameState.currentTurn,
    gameState.gridSize,
    gameState.moveCount,
    gameState.movementMode,
    gameState.status,
    isBotThinking,
    isSwapArmed,
    mode,
    oLabel,
    phase,
    stats,
    xLabel,
  ]);

  const showRepetitionWarning =
    gameState.status.state === 'playing' && gameState.currentStateRepetition === 2;

  const oldestXCell =
    gameState.movementMode === 'fifo' ? getOldestPiece(gameState, 'X') : null;
  const oldestOCell =
    gameState.movementMode === 'fifo' ? getOldestPiece(gameState, 'O') : null;
  const highlightSelectablePieces =
    gameState.movementMode === 'free' &&
    phase === 'movement' &&
    effectiveSelectedCell === null &&
    !isSwapArmed &&
    !isBotTurn &&
    !isFinished;

  const topPlayer: Player = mode === 'bot' ? botPlayer : 'O';
  const bottomPlayer: Player = mode === 'bot' ? humanPlayer : 'X';
  const totalPiecesPerPlayer = getPiecesPerPlayer(gameState.gridSize);

  const renderTray = (player: Player) => {
    const isPlayerBot = mode === 'bot' && player === botPlayer;
    const unplaced = player === 'X' ? gameState.xPiecesToPlace : gameState.oPiecesToPlace;
    const hasSwap = player === 'X' ? gameState.xHasSwap : gameState.oHasSwap;

    return (
      <PieceTray
        player={player}
        label={getPlayerLabel(player)}
        unplacedCount={unplaced}
        totalPieces={totalPiecesPerPlayer}
        isActive={!isFinished && gameState.currentTurn === player}
        isBot={isPlayerBot}
        swapMode={gameState.swapMode}
        phase={phase}
        hasSwap={hasSwap}
        isSwapArmed={gameState.currentTurn === player && isSwapArmed}
        canArmSwap={
          !isFinished &&
          !isPlayerBot &&
          gameState.currentTurn === player &&
          phase === 'movement' &&
          hasSwap
        }
        onToggleSwap={() => handleToggleSwapButton(player)}
        stats={stats[player]}
      />
    );
  };

  return (
    <div className="h-[100dvh] max-h-[100dvh] w-full overflow-hidden bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] flex flex-col items-center justify-between px-3 py-2 sm:px-5 sm:py-3.5 gap-1.5 transition-colors duration-150 ease-out">
      <Header
        mode={mode}
        difficulty={difficulty}
        gridSize={gridSize}
        movementMode={movementMode}
        swapMode={swapMode}
        humanPlayer={humanPlayer}
        phase={phase}
        theme={theme}
        onModeChange={handleModeChange}
        onDifficultyChange={handleDifficultyChange}
        onGridSizeChange={handleGridSizeChange}
        onMovementModeChange={handleMovementModeChange}
        onToggleSwapMode={handleToggleSwapMode}
        onHumanPlayerChange={handleHumanPlayerChange}
        onReset={() => resetMatch(swapMode, movementMode, gridSize)}
        onOpenRules={() => setIsRulesOpen(true)}
        onToggleTheme={handleToggleTheme}
      />

      <main className="w-full flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2">
        {/* Status strip */}
        <div className="w-full max-w-[420px] min-h-[26px] flex items-center justify-between gap-2 px-1">
          <p
            className="text-xs sm:text-sm font-medium text-[#1C1B18] dark:text-[#F2F0EA] truncate"
            aria-live="polite"
          >
            {statusText}
          </p>

          <div className="flex items-center gap-1.5 shrink-0">
            {showRepetitionWarning && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#ECEAE2] dark:bg-[#22211E] border border-[#B8432E]/40 dark:border-[#E67663]/50 text-[#B8432E] dark:text-[#E67663] tabular-nums">
                Repetition 2/3
              </span>
            )}
            {lastHumanEval && !showRepetitionWarning && !isFinished && (
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#ECEAE2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] text-[#5C5A54] dark:text-[#A3A096] tabular-nums">
                {lastHumanEval.grade} +{lastHumanEval.points}
              </span>
            )}
            {isFinished && !isMatchModalOpen && (
              <button
                type="button"
                onClick={() => setIsMatchModalOpen(true)}
                className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-[#1C1B18] dark:bg-[#F2F0EA] text-[#F7F6F2] dark:text-[#161614] cursor-pointer"
              >
                Summary
              </button>
            )}
          </div>
        </div>

        {renderTray(topPlayer)}

        <Board
          gameState={gameState}
          selectedCell={effectiveSelectedCell}
          validSlideTargets={validSlideTargets}
          validSwapTargets={validSwapTargets}
          oldestXCell={oldestXCell}
          oldestOCell={oldestOCell}
          highlightSelectablePieces={highlightSelectablePieces}
          isSwapArmed={isSwapArmed}
          isInteractive={!isFinished && !isBotTurn}
          onCellClick={handleCellClick}
        />

        {renderTray(bottomPlayer)}
      </main>

      <RulesModal isOpen={isRulesOpen} onClose={() => setIsRulesOpen(false)} />

      <MatchModal
        isOpen={isMatchModalOpen}
        gameState={gameState}
        mode={mode}
        difficulty={difficulty}
        humanPlayer={humanPlayer}
        stats={stats}
        onPlayAgain={() => resetMatch(swapMode, movementMode, gridSize)}
        onInspectBoard={() => setIsMatchModalOpen(false)}
      />
    </div>
  );
}

export default App;
