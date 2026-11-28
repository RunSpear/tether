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
  getPhase,
  recordEvaluation,
  resolveTiebreaker,
} from './engine/rules';
import type {
  Difficulty,
  GameMode,
  GameState,
  Move,
  MoveEvaluation,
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
  const [swapMode, setSwapMode] = useState<boolean>(false);

  const [gameState, setGameState] = useState<GameState>(() => createInitialState(false));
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
  const isBotTurn = mode === 'bot' && gameState.currentTurn === 'O' && !isFinished;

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

  const drainEvaluationsSync = useCallback((targetMatchId: number) => {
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
      .find((ev) => !(mode === 'bot' && ev.player === 'O'));
    if (latestHuman) {
      setLastHumanEval(latestHuman);
    }
  }, [mode]);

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
          if (!(mode === 'bot' && evaluation.player === 'O')) {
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
    [drainEvaluationsSync, mode],
  );

  const resetMatch = useCallback(
    (nextSwapMode: boolean) => {
      matchIdRef.current += 1;
      clearPendingEvaluations();
      setGameState(createInitialState(nextSwapMode));
      setStats(createInitialStats());
      setLastHumanEval(null);
      setSelectedCell(null);
      setIsSwapArmed(false);
      setIsBotThinking(false);
      setIsMatchModalOpen(false);
    },
    [clearPendingEvaluations],
  );

  const handleModeChange = useCallback(
    (nextMode: GameMode) => {
      if (nextMode === mode) return;
      setMode(nextMode);
      resetMatch(swapMode);
    },
    [mode, resetMatch, swapMode],
  );

  const handleDifficultyChange = useCallback(
    (nextDifficulty: Difficulty) => {
      if (nextDifficulty === difficulty) return;
      setDifficulty(nextDifficulty);
      resetMatch(swapMode);
    },
    [difficulty, resetMatch, swapMode],
  );

  const handleToggleSwapMode = useCallback(
    (enabled: boolean) => {
      if (enabled === swapMode) return;
      setSwapMode(enabled);
      resetMatch(enabled);
    },
    [resetMatch, swapMode],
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

  const validSlideTargets = useMemo(() => {
    if (selectedCell === null || phase !== 'movement' || isBotTurn || isFinished) {
      return [];
    }
    return getLegalSlidesForPiece(gameState, selectedCell);
  }, [gameState, isBotTurn, isFinished, phase, selectedCell]);

  const validSwapTargets = useMemo(() => {
    if (selectedCell === null || phase !== 'movement' || !isSwapArmed || isBotTurn || isFinished) {
      return [];
    }
    return getLegalSwapsForPiece(gameState, selectedCell);
  }, [gameState, isBotTurn, isFinished, isSwapArmed, phase, selectedCell]);

  const handleCellClick = useCallback(
    (index: number) => {
      if (isFinished || isBotTurn) return;

      if (phase === 'placement') {
        if (gameState.board[index] !== null) return;
        if (gameState.moveCount < 2 && index === 4) return;
        commitMove({ type: 'place', to: index });
        return;
      }

      const cellOwner = gameState.board[index];

      // Clicking own piece selects or switches selection.
      if (cellOwner === gameState.currentTurn) {
        setSelectedCell((prev) => (prev === index ? null : index));
        return;
      }

      if (selectedCell === null) return;

      if (isSwapArmed) {
        if (validSwapTargets.includes(index)) {
          commitMove({ type: 'swap', from: selectedCell, to: index });
        }
        return;
      }

      if (validSlideTargets.includes(index)) {
        commitMove({ type: 'slide', from: selectedCell, to: index });
      }
    },
    [
      commitMove,
      gameState.board,
      gameState.currentTurn,
      gameState.moveCount,
      isBotTurn,
      isFinished,
      isSwapArmed,
      phase,
      selectedCell,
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
      setIsSwapArmed((prev) => !prev);
    },
    [gameState.currentTurn, gameState.oHasSwap, gameState.swapMode, gameState.xHasSwap, isBotTurn, isFinished, phase],
  );

  const xLabel = mode === 'bot' ? 'You' : 'Player X';
  const oLabel = mode === 'bot' ? `Bot · ${difficulty}` : 'Player O';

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
        return `${turnName}: place a piece (center locked)`;
      }
      return `${turnName}: place a piece`;
    }
    if (isSwapArmed) {
      return selectedCell !== null
        ? `${turnName}: tap any opponent piece to swap`
        : `${turnName}: select a piece to swap`;
    }
    return selectedCell !== null
      ? `${turnName}: tap any empty square to move`
      : `${turnName}: select a piece to move`;
  }, [
    difficulty,
    gameState.currentTurn,
    gameState.moveCount,
    gameState.status,
    isBotThinking,
    isSwapArmed,
    oLabel,
    phase,
    selectedCell,
    stats,
    xLabel,
  ]);

  const showRepetitionWarning =
    gameState.status.state === 'playing' && gameState.currentStateRepetition === 2;

  return (
    <div className="h-[100dvh] max-h-[100dvh] w-full overflow-hidden bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] flex flex-col items-center justify-between px-3 py-2.5 sm:px-5 sm:py-4 gap-2 transition-colors duration-150 ease-out">
      <Header
        mode={mode}
        difficulty={difficulty}
        swapMode={swapMode}
        phase={phase}
        theme={theme}
        onModeChange={handleModeChange}
        onDifficultyChange={handleDifficultyChange}
        onToggleSwapMode={handleToggleSwapMode}
        onReset={() => resetMatch(swapMode)}
        onOpenRules={() => setIsRulesOpen(true)}
        onToggleTheme={handleToggleTheme}
      />

      <main className="w-full flex-1 min-h-0 flex flex-col items-center justify-center gap-2 sm:gap-2.5">
        {/* Status strip */}
        <div className="w-full max-w-[420px] min-h-[28px] flex items-center justify-between gap-2 px-1">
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

        {/* Opponent / Player O tray */}
        <PieceTray
          player="O"
          label={oLabel}
          unplacedCount={gameState.oPiecesToPlace}
          isActive={!isFinished && gameState.currentTurn === 'O'}
          isBot={mode === 'bot'}
          swapMode={gameState.swapMode}
          phase={phase}
          hasSwap={gameState.oHasSwap}
          isSwapArmed={gameState.currentTurn === 'O' && isSwapArmed}
          canArmSwap={
            !isFinished &&
            mode === 'human' &&
            gameState.currentTurn === 'O' &&
            phase === 'movement' &&
            gameState.oHasSwap
          }
          onToggleSwap={() => handleToggleSwapButton('O')}
          stats={stats.O}
        />

        <Board
          gameState={gameState}
          selectedCell={selectedCell}
          validSlideTargets={validSlideTargets}
          validSwapTargets={validSwapTargets}
          isSwapArmed={isSwapArmed}
          isInteractive={!isFinished && !isBotTurn}
          onCellClick={handleCellClick}
        />

        {/* Player X tray */}
        <PieceTray
          player="X"
          label={xLabel}
          unplacedCount={gameState.xPiecesToPlace}
          isActive={!isFinished && gameState.currentTurn === 'X'}
          isBot={false}
          swapMode={gameState.swapMode}
          phase={phase}
          hasSwap={gameState.xHasSwap}
          isSwapArmed={gameState.currentTurn === 'X' && isSwapArmed}
          canArmSwap={
            !isFinished &&
            gameState.currentTurn === 'X' &&
            phase === 'movement' &&
            gameState.xHasSwap
          }
          onToggleSwap={() => handleToggleSwapButton('X')}
          stats={stats.X}
        />
      </main>

      <RulesModal isOpen={isRulesOpen} onClose={() => setIsRulesOpen(false)} />

      <MatchModal
        isOpen={isMatchModalOpen}
        gameState={gameState}
        mode={mode}
        difficulty={difficulty}
        stats={stats}
        onPlayAgain={() => resetMatch(swapMode)}
        onInspectBoard={() => setIsMatchModalOpen(false)}
      />
    </div>
  );
}

export default App;
