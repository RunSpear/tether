import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import type { WorkerRequest, WorkerResponse } from './bot/botWorker';
import { evaluateMoveQuality, getBotMoveWithMeta } from './bot/minimax';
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
  EngineStats,
  GameMode,
  GameState,
  GridSize,
  LastMoveInfo,
  Move,
  MoveEvaluation,
  MovementMode,
  Player,
  PlayerStats,
  SimSpeed,
} from './engine/types';

interface PendingEval {
  matchId: number;
  stateBeforeMove: GameState;
  move: Move;
}

interface PendingBotRequest {
  requestId: number;
  matchId: number;
  state: GameState;
  startedAt: number;
  minDelayMs: number;
}

const BOT_MIN_PACING_MS = 320;
const SIM_SPEED_MS: Record<SimSpeed, number> = {
  slow: 900,
  normal: 450,
  fast: 100,
};
const THEME_STORAGE_KEY = 'tether-theme';

function toLastMoveInfo(move: Move, player: Player): LastMoveInfo {
  if (move.type === 'place') {
    return { to: move.to, player };
  }
  if (move.type === 'swap') {
    return { from: move.from, to: move.to, player, isSwap: true };
  }
  return { from: move.from, to: move.to, player };
}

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
  const [isSimPaused, setIsSimPaused] = useState<boolean>(false);
  const [simSpeed, setSimSpeed] = useState<SimSpeed>('normal');
  const [isMuted, setIsMuted] = useState<boolean>(() => soundEngine.isMuted);

  const [gameState, setGameState] = useState<GameState>(() =>
    createInitialState(false, 'free', 3),
  );
  const [lastMove, setLastMove] = useState<LastMoveInfo | null>(null);
  const [engineStats, setEngineStats] = useState<EngineStats | null>(null);
  const [botStatsByPlayer, setBotStatsByPlayer] = useState<Record<Player, EngineStats | null>>({
    X: null,
    O: null,
  });
  const [stats, setStats] = useState<Record<Player, PlayerStats>>(() => createInitialStats());
  const [lastHumanEval, setLastHumanEval] = useState<MoveEvaluation | null>(null);

  const [selectedCell, setSelectedCell] = useState<number | null>(null);
  const [isSwapArmed, setIsSwapArmed] = useState<boolean>(false);
  const [isBotThinking, setIsBotThinking] = useState<boolean>(false);
  const [isRulesOpen, setIsRulesOpen] = useState<boolean>(false);
  const [isMatchModalOpen, setIsMatchModalOpen] = useState<boolean>(false);

  const workerRef = useRef<Worker | null>(null);
  const matchIdRef = useRef<number>(1);
  const botRequestIdRef = useRef<number>(0);
  const evalRequestIdRef = useRef<number>(0);
  const pendingBotReqRef = useRef<PendingBotRequest | null>(null);
  const pendingEvalsRef = useRef<Map<number, PendingEval>>(new Map());
  const botTimerRef = useRef<number | null>(null);
  const fallbackEvalTimerRef = useRef<number | null>(null);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const humanPlayerRef = useRef(humanPlayer);
  humanPlayerRef.current = humanPlayer;
  const simSpeedRef = useRef(simSpeed);
  simSpeedRef.current = simSpeed;

  const phase = getPhase(gameState);
  const isFinished = gameState.status.state !== 'playing';
  const isBotVsBot = mode === 'bot-vs-bot';
  const botPlayer = getOpponent(humanPlayer);
  const isBotTurn =
    !isFinished && (isBotVsBot || (mode === 'bot' && gameState.currentTurn === botPlayer));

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

  const handleToggleMute = useCallback(() => {
    setIsMuted(soundEngine.toggleMute());
  }, []);

  // Lazy-unlock Web Audio on the first user gesture (excluding direct mute button clicks).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-audio-toggle]')) {
        return;
      }
      soundEngine.unlock();
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
    const onKeyDown = () => {
      soundEngine.unlock();
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };

    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const playOutcomeSfx = useCallback(
    (status: GameState['status'], move: Move, isBotMove: boolean) => {
      let moveScale = 1;
      let terminalScale = 1;

      if (isBotMove) {
        if (modeRef.current === 'bot-vs-bot') {
          if (simSpeedRef.current === 'fast') {
            moveScale = 0;
            terminalScale = 0.5;
          } else {
            moveScale = 0.45;
            terminalScale = 0.65;
          }
        } else {
          moveScale = 0.9;
          terminalScale = 1;
        }
      }

      if (moveScale > 0) {
        if (move.type === 'swap') {
          soundEngine.playSwap(moveScale);
        } else {
          soundEngine.playPlace(moveScale);
        }
      }

      if (status.state === 'won') {
        soundEngine.playWin(terminalScale);
      } else if (status.state === 'draw-repetition') {
        soundEngine.playDraw(terminalScale);
      }
    },
    [],
  );

  const clearPendingWork = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    if (fallbackEvalTimerRef.current !== null) {
      window.clearTimeout(fallbackEvalTimerRef.current);
      fallbackEvalTimerRef.current = null;
    }
    pendingBotReqRef.current = null;
    pendingEvalsRef.current.clear();
  }, []);

  const applyEvaluationResult = useCallback((evaluation: MoveEvaluation) => {
    setStats((prev) => recordEvaluation(prev, evaluation));
    if (
      modeRef.current === 'human' ||
      (modeRef.current === 'bot' && evaluation.player === humanPlayerRef.current)
    ) {
      setLastHumanEval(evaluation);
    }
  }, []);

  const drainEvaluationsSync = useCallback((targetMatchId: number) => {
    if (fallbackEvalTimerRef.current !== null) {
      window.clearTimeout(fallbackEvalTimerRef.current);
      fallbackEvalTimerRef.current = null;
    }
    const items = Array.from(pendingEvalsRef.current.values()).filter(
      (item) => item.matchId === targetMatchId,
    );
    pendingEvalsRef.current.clear();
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
      .find(
        (ev) =>
          modeRef.current === 'human' ||
          (modeRef.current === 'bot' && ev.player === humanPlayerRef.current),
      );
    if (latestHuman) {
      setLastHumanEval(latestHuman);
    }
  }, []);

  const scheduleEvaluation = useCallback(
    (stateBeforeMove: GameState, move: Move, isTerminal: boolean) => {
      const currentMatchId = matchIdRef.current;
      const reqId = ++evalRequestIdRef.current;
      pendingEvalsRef.current.set(reqId, {
        matchId: currentMatchId,
        stateBeforeMove,
        move,
      });

      if (isTerminal) {
        drainEvaluationsSync(currentMatchId);
        return;
      }

      const worker = workerRef.current;
      if (worker) {
        const message: WorkerRequest = {
          type: 'evaluate-move',
          requestId: reqId,
          stateBeforeMove,
          chosenMove: move,
        };
        worker.postMessage(message);
        return;
      }

      if (fallbackEvalTimerRef.current === null) {
        fallbackEvalTimerRef.current = window.setTimeout(() => {
          fallbackEvalTimerRef.current = null;
          drainEvaluationsSync(matchIdRef.current);
        }, 0);
      }
    },
    [drainEvaluationsSync],
  );

  const commitBotMove = useCallback(
    (stateAtRequest: GameState, botMove: Move) => {
      const nextState = applyMove(stateAtRequest, botMove);
      const terminal = nextState.status.state !== 'playing';
      scheduleEvaluation(stateAtRequest, botMove, terminal);
      playOutcomeSfx(nextState.status, botMove, true);
      setLastMove(toLastMoveInfo(botMove, stateAtRequest.currentTurn));
      setGameState(nextState);
      setSelectedCell(null);
      setIsSwapArmed(false);
      setIsBotThinking(false);
      if (terminal) {
        setIsMatchModalOpen(true);
      }
    },
    [playOutcomeSfx, scheduleEvaluation],
  );

  // Initialize module Web Worker once for bot search and move grading.
  useEffect(() => {
    if (typeof Worker === 'undefined') {
      return;
    }

    const worker = new Worker(new URL('./bot/botWorker.ts', import.meta.url), {
      type: 'module',
    });
    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;

      if (response.type === 'progress') {
        const pending = pendingBotReqRef.current;
        if (
          !pending ||
          response.requestId !== pending.requestId ||
          response.requestId !== botRequestIdRef.current ||
          pending.matchId !== matchIdRef.current
        ) {
          return;
        }
        const progressStats: EngineStats = {
          depth: response.depth,
          nodes: response.nodes,
          score: response.score,
          mateIn: response.mateIn,
        };
        const botTurn = pending.state.currentTurn;
        setEngineStats(progressStats);
        setBotStatsByPlayer((prev) => ({
          ...prev,
          [botTurn]: progressStats,
        }));
        return;
      }

      if (response.type === 'result') {
        const pending = pendingBotReqRef.current;
        if (
          !pending ||
          response.requestId !== pending.requestId ||
          response.requestId !== botRequestIdRef.current ||
          pending.matchId !== matchIdRef.current
        ) {
          return;
        }
        pendingBotReqRef.current = null;

        const finalStats: EngineStats = {
          depth: response.depth,
          nodes: response.nodes,
          score: response.score,
          mateIn: response.mateIn,
        };
        const botTurn = pending.state.currentTurn;
        setEngineStats(finalStats);
        setBotStatsByPlayer((prev) => ({
          ...prev,
          [botTurn]: finalStats,
        }));

        const elapsed = performance.now() - pending.startedAt;
        const remainingDelay = Math.max(0, pending.minDelayMs - elapsed);

        if (remainingDelay === 0) {
          commitBotMove(pending.state, response.move);
        } else {
          const { requestId, matchId, state } = pending;
          botTimerRef.current = window.setTimeout(() => {
            botTimerRef.current = null;
            if (matchIdRef.current !== matchId || botRequestIdRef.current !== requestId) {
              return;
            }
            commitBotMove(state, response.move);
          }, remainingDelay);
        }
        return;
      }

      if (response.type === 'evaluate-move-result') {
        const item = pendingEvalsRef.current.get(response.requestId);
        if (!item) return;
        pendingEvalsRef.current.delete(response.requestId);
        if (item.matchId !== matchIdRef.current) return;
        applyEvaluationResult(response.evaluation);
        return;
      }

      if (response.type === 'error') {
        const pending = pendingBotReqRef.current;
        if (pending && response.requestId === pending.requestId) {
          pendingBotReqRef.current = null;
          setIsBotThinking(false);
        }
        pendingEvalsRef.current.delete(response.requestId);
      }
    };

    return () => {
      worker.terminate();
      workerRef.current = null;
      clearPendingWork();
    };
  }, [applyEvaluationResult, clearPendingWork, commitBotMove]);

  const resetMatch = useCallback(
    (
      nextSwapMode: boolean,
      nextMovementMode: MovementMode = movementMode,
      nextGridSize: GridSize = gridSize,
    ) => {
      matchIdRef.current += 1;
      botRequestIdRef.current += 1;
      clearPendingWork();
      setGameState(createInitialState(nextSwapMode, nextMovementMode, nextGridSize));
      setLastMove(null);
      setEngineStats(null);
      setBotStatsByPlayer({ X: null, O: null });
      setStats(createInitialStats());
      setLastHumanEval(null);
      setSelectedCell(null);
      setIsSwapArmed(false);
      setIsBotThinking(false);
      setIsSimPaused(false);
      setIsMatchModalOpen(false);
    },
    [clearPendingWork, gridSize, movementMode],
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

  const handleToggleSimPause = useCallback(() => {
    setIsSimPaused((prev) => !prev);
  }, []);

  const commitMove = useCallback(
    (move: Move) => {
      const nextState = applyMove(gameState, move);
      const terminal = nextState.status.state !== 'playing';
      scheduleEvaluation(gameState, move, terminal);
      playOutcomeSfx(nextState.status, move, false);
      setLastMove(toLastMoveInfo(move, gameState.currentTurn));
      setGameState(nextState);
      setSelectedCell(null);
      setIsSwapArmed(false);
      if (terminal) {
        setIsMatchModalOpen(true);
      }
    },
    [gameState, playOutcomeSfx, scheduleEvaluation],
  );

  // Bot turn execution via Web Worker (vs Bot and Bot vs Bot simulation).
  useEffect(() => {
    if (!isBotTurn || (isBotVsBot && isSimPaused)) {
      setIsBotThinking(false);
      return;
    }

    const activeMatchId = matchIdRef.current;
    const activeRequestId = ++botRequestIdRef.current;
    const minDelayMs = isBotVsBot ? SIM_SPEED_MS[simSpeed] : BOT_MIN_PACING_MS;
    setIsBotThinking(true);

    const worker = workerRef.current;
    if (worker) {
      pendingBotReqRef.current = {
        requestId: activeRequestId,
        matchId: activeMatchId,
        state: gameState,
        startedAt: performance.now(),
        minDelayMs,
      };
      const request: WorkerRequest = {
        type: 'bot-move',
        requestId: activeRequestId,
        state: gameState,
        difficulty,
        randomizeTies: isBotVsBot,
      };
      worker.postMessage(request);

      return () => {
        botRequestIdRef.current += 1;
        pendingBotReqRef.current = null;
        if (botTimerRef.current !== null) {
          window.clearTimeout(botTimerRef.current);
          botTimerRef.current = null;
        }
      };
    }

    botTimerRef.current = window.setTimeout(() => {
      botTimerRef.current = null;
      if (matchIdRef.current !== activeMatchId || botRequestIdRef.current !== activeRequestId) {
        return;
      }
      const result = getBotMoveWithMeta(gameState, difficulty, isBotVsBot);
      const botTurn = gameState.currentTurn;
      setEngineStats(result.stats);
      setBotStatsByPlayer((prev) => ({
        ...prev,
        [botTurn]: result.stats,
      }));
      commitBotMove(gameState, result.move);
    }, minDelayMs);

    return () => {
      botRequestIdRef.current += 1;
      if (botTimerRef.current !== null) {
        window.clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
    };
  }, [commitBotMove, difficulty, gameState, isBotTurn, isBotVsBot, isSimPaused, simSpeed]);

  // In FIFO Phase 2 (when Swap is not armed), automatically select the active player's oldest piece.
  const effectiveSelectedCell = useMemo(() => {
    if (
      gameState.movementMode === 'fifo' &&
      phase === 'movement' &&
      !isSwapArmed &&
      !isBotTurn &&
      !isBotVsBot &&
      !isFinished
    ) {
      return getOldestPiece(gameState, gameState.currentTurn);
    }
    return selectedCell;
  }, [gameState, isBotTurn, isBotVsBot, isFinished, isSwapArmed, phase, selectedCell]);

  const validSlideTargets = useMemo(() => {
    if (
      effectiveSelectedCell === null ||
      phase !== 'movement' ||
      isBotTurn ||
      isBotVsBot ||
      isFinished
    ) {
      return [];
    }
    return getLegalSlidesForPiece(gameState, effectiveSelectedCell);
  }, [effectiveSelectedCell, gameState, isBotTurn, isBotVsBot, isFinished, phase]);

  const validSwapTargets = useMemo(() => {
    if (
      effectiveSelectedCell === null ||
      phase !== 'movement' ||
      !isSwapArmed ||
      isBotTurn ||
      isBotVsBot ||
      isFinished
    ) {
      return [];
    }
    return getLegalSwapsForPiece(gameState, effectiveSelectedCell);
  }, [effectiveSelectedCell, gameState, isBotTurn, isBotVsBot, isFinished, isSwapArmed, phase]);

  const handleCellClick = useCallback(
    (index: number) => {
      if (isFinished || isBotTurn || isBotVsBot) return;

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
      isBotVsBot,
      isFinished,
      isSwapArmed,
      phase,
      validSlideTargets,
      validSwapTargets,
    ],
  );

  const handleToggleSwapButton = useCallback(
    (player: Player) => {
      if (isFinished || isBotTurn || isBotVsBot || phase !== 'movement' || !gameState.swapMode) {
        return;
      }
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
      isBotVsBot,
      isFinished,
      phase,
    ],
  );

  const getPlayerLabel = useCallback(
    (player: Player) => {
      if (mode === 'bot') {
        return player === humanPlayer ? `You (${player})` : `Bot · ${difficulty} (${player})`;
      }
      if (mode === 'bot-vs-bot') {
        return `Bot · ${difficulty} (${player})`;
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
    if (isBotVsBot) {
      const moveNum = gameState.moveCount + 1;
      if (isSimPaused) {
        return `Move ${moveNum} · Paused (Bot ${gameState.currentTurn})`;
      }
      return `Move ${moveNum} · Bot (${gameState.currentTurn}) thinking…`;
    }
    if (isBotThinking) {
      return `Bot (${difficulty}) is thinking…`;
    }
    const turnName = gameState.currentTurn === 'X' ? xLabel : oLabel;
    if (phase === 'placement') {
      if (gameState.gridSize === 3 && gameState.moveCount < 2) {
        return `${turnName}: place a piece (center locked)`;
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
    isBotVsBot,
    isSimPaused,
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
    !isBotVsBot &&
    !isFinished;

  const topPlayer: Player = mode === 'bot' ? botPlayer : 'O';
  const bottomPlayer: Player = mode === 'bot' ? humanPlayer : 'X';
  const totalPiecesPerPlayer = getPiecesPerPlayer(gameState.gridSize);

  const renderTray = (player: Player) => {
    const isPlayerBot = isBotVsBot || (mode === 'bot' && player === botPlayer);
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
        isPaused={isBotVsBot && isSimPaused}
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
        engineStats={isPlayerBot ? botStatsByPlayer[player] : null}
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
        isMuted={isMuted}
        onModeChange={handleModeChange}
        onDifficultyChange={handleDifficultyChange}
        onGridSizeChange={handleGridSizeChange}
        onMovementModeChange={handleMovementModeChange}
        onToggleSwapMode={handleToggleSwapMode}
        onHumanPlayerChange={handleHumanPlayerChange}
        onReset={() => resetMatch(swapMode, movementMode, gridSize)}
        onOpenRules={() => setIsRulesOpen(true)}
        onToggleTheme={handleToggleTheme}
        onToggleMute={handleToggleMute}
      />

      <main className="w-full flex-1 min-h-0 flex flex-col items-center justify-center gap-1.5 sm:gap-2">
        {/* Status strip */}
        <div className="w-full max-w-[420px] min-h-[26px] flex items-center justify-between gap-2 px-1">
          <p
            className="text-xs sm:text-sm font-medium text-[#1C1B18] dark:text-[#F2F0EA] truncate tabular-nums"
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
            {lastHumanEval && !isBotVsBot && !showRepetitionWarning && !isFinished && (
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
          lastMove={lastMove}
          engineStats={engineStats}
          showEvalBar={mode !== 'human'}
          selectedCell={effectiveSelectedCell}
          validSlideTargets={validSlideTargets}
          validSwapTargets={validSwapTargets}
          oldestXCell={oldestXCell}
          oldestOCell={oldestOCell}
          highlightSelectablePieces={highlightSelectablePieces}
          isSwapArmed={isSwapArmed}
          isInteractive={!isFinished && !isBotTurn && !isBotVsBot}
          compact={isBotVsBot}
          fastAnimations={isBotVsBot && simSpeed === 'fast'}
          onCellClick={handleCellClick}
        />

        {renderTray(bottomPlayer)}

        {isBotVsBot && (
          <div
            aria-label="Simulation playback controls"
            className="w-full max-w-[420px] shrink-0 flex items-center justify-between gap-2 rounded-xl bg-[#ECEAE2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] px-2.5 py-1.5"
          >
            <button
              type="button"
              disabled={isFinished}
              onClick={handleToggleSimPause}
              className="min-h-[32px] px-3 rounded-lg bg-[#1C1B18] dark:bg-[#F2F0EA] text-[#F7F6F2] dark:text-[#161614] text-xs font-medium hover:opacity-90 disabled:opacity-40 transition-opacity duration-150 ease-out cursor-pointer disabled:cursor-not-allowed"
            >
              {isSimPaused ? 'Play' : 'Pause'}
            </button>

            <div
              role="group"
              aria-label="Simulation speed"
              className="inline-flex rounded-lg bg-[#F7F6F2] dark:bg-[#161614] p-0.5 border border-[#D6D3C9] dark:border-[#36342F] text-xs"
            >
              {(['slow', 'normal', 'fast'] as const).map((speed) => (
                <button
                  key={speed}
                  type="button"
                  onClick={() => setSimSpeed(speed)}
                  className={`px-2.5 py-1 rounded-md font-medium capitalize transition-all duration-150 ease-out cursor-pointer ${
                    simSpeed === speed
                      ? 'bg-[#ECEAE2] dark:bg-[#22211E] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                      : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
                  }`}
                >
                  {speed}
                </button>
              ))}
            </div>
          </div>
        )}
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
