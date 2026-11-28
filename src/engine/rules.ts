import type {
  Board,
  GameState,
  GridSize,
  Move,
  MoveEvaluation,
  MovementMode,
  Phase,
  Player,
  PlayerStats,
  TiebreakerResult,
} from './types';

export const WIN_LINES_3: readonly (readonly number[])[] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export const WIN_LINES_4: readonly (readonly number[])[] = [
  // Rows
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
  // Columns
  [0, 4, 8, 12],
  [1, 5, 9, 13],
  [2, 6, 10, 14],
  [3, 7, 11, 15],
  // Main diagonals
  [0, 5, 10, 15],
  [3, 6, 9, 12],
];

export const WIN_LINES = WIN_LINES_3;

export const CENTER_CELLS_3: readonly number[] = [4];
export const CENTER_CELLS_4: readonly number[] = [5, 6, 9, 10];

export function getWinLines(gridSize: GridSize): readonly (readonly number[])[] {
  return gridSize === 4 ? WIN_LINES_4 : WIN_LINES_3;
}

export function getPiecesPerPlayer(gridSize: GridSize): number {
  return gridSize === 4 ? 5 : 3;
}

export function getCenterCells(gridSize: GridSize): readonly number[] {
  return gridSize === 4 ? CENTER_CELLS_4 : CENTER_CELLS_3;
}

export function getCellCount(gridSize: GridSize): number {
  return gridSize * gridSize;
}

export function getOpponent(player: Player): Player {
  return player === 'X' ? 'O' : 'X';
}

export function getPhase(state: Pick<GameState, 'xPiecesToPlace' | 'oPiecesToPlace'>): Phase {
  return state.xPiecesToPlace > 0 || state.oPiecesToPlace > 0 ? 'placement' : 'movement';
}

export function isCenterLocked(
  state: Pick<GameState, 'gridSize' | 'xPiecesToPlace' | 'oPiecesToPlace' | 'moveCount'>,
): boolean {
  return state.gridSize === 3 && getPhase(state) === 'placement' && state.moveCount < 2;
}

export function isCellLocked(
  state: Pick<GameState, 'xPiecesToPlace' | 'oPiecesToPlace' | 'moveCount' | 'gridSize'>,
  cellIndex: number,
): boolean {
  return isCenterLocked(state) && getCenterCells(state.gridSize).includes(cellIndex);
}

export function getOldestPiece(
  state: Pick<GameState, 'xPiecesToPlace' | 'oPiecesToPlace' | 'xQueue' | 'oQueue'>,
  player: Player,
): number | null {
  if (getPhase(state) !== 'movement') {
    return null;
  }
  const queue = player === 'X' ? state.xQueue : state.oQueue;
  return queue.length > 0 ? queue[0] : null;
}

export function boardToString(board: Board): string {
  let out = '';
  for (let i = 0; i < board.length; i++) {
    const cell = board[i];
    out += cell === 'X' ? 'X' : cell === 'O' ? 'O' : '.';
  }
  return out;
}

export function getStateHash(
  board: Board,
  currentTurn: Player,
  xHasSwap: boolean,
  oHasSwap: boolean,
  movementMode: MovementMode = 'free',
  xQueue: readonly number[] = [],
  oQueue: readonly number[] = [],
): string {
  const base = `${boardToString(board)}|${currentTurn}|${xHasSwap}|${oHasSwap}`;
  if (movementMode === 'fifo') {
    // Use comma delimiter on 4x4 (indices 0..15) to avoid multi-digit concatenation collisions.
    const sep = board.length > 9 ? ',' : '';
    return `${base}|${xQueue.join(sep)}|${oQueue.join(sep)}`;
  }
  return base;
}

export function findWinningLine(
  board: Board,
  player: Player,
  gridSize?: GridSize,
): number[] | null {
  const resolvedSize: GridSize = gridSize ?? (board.length === 16 ? 4 : 3);
  const lines = getWinLines(resolvedSize);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let allMatch = true;
    for (let k = 0; k < line.length; k++) {
      if (board[line[k]] !== player) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) {
      return line.slice();
    }
  }
  return null;
}

export function createInitialState(
  swapMode: boolean,
  movementMode: MovementMode = 'free',
  gridSize: GridSize = 3,
): GameState {
  const pieces = getPiecesPerPlayer(gridSize);
  return {
    board: Array(getCellCount(gridSize)).fill(null),
    gridSize,
    currentTurn: 'X',
    movementMode,
    xPiecesToPlace: pieces,
    oPiecesToPlace: pieces,
    xQueue: [],
    oQueue: [],
    moveCount: 0,
    swapMode,
    xHasSwap: swapMode,
    oHasSwap: swapMode,
    repetitionCounts: {},
    currentStateRepetition: 0,
    lastMove: null,
    status: { state: 'playing' },
  };
}

export function isLegalSwap(
  board: Board,
  player: Player,
  from: number,
  to: number,
  gridSize?: GridSize,
): boolean {
  const opponent = getOpponent(player);
  if (board[from] !== player || board[to] !== opponent) {
    return false;
  }
  const swapped = board.slice();
  swapped[from] = opponent;
  swapped[to] = player;
  const resolvedSize: GridSize = gridSize ?? (board.length === 16 ? 4 : 3);
  // Swaps are strictly tactical repositioning: illegal if either player completes N-in-a-row.
  return (
    findWinningLine(swapped, player, resolvedSize) === null &&
    findWinningLine(swapped, opponent, resolvedSize) === null
  );
}

export function getLegalMoves(state: GameState): Move[] {
  if (state.status.state !== 'playing') {
    return [];
  }

  const moves: Move[] = [];
  const { board, currentTurn, movementMode, gridSize } = state;
  const cellCount = board.length;

  if (getPhase(state) === 'placement') {
    const centerLocked = isCenterLocked(state);
    const centers = centerLocked ? getCenterCells(gridSize) : [];
    for (let i = 0; i < cellCount; i++) {
      if (board[i] === null) {
        if (centerLocked && centers.includes(i)) {
          continue;
        }
        moves.push({ type: 'place', to: i });
      }
    }
    return moves;
  }

  if (movementMode === 'fifo') {
    const queue = currentTurn === 'X' ? state.xQueue : state.oQueue;
    if (queue.length > 0) {
      const oldest = queue[0];
      if (board[oldest] === currentTurn) {
        for (let to = 0; to < cellCount; to++) {
          if (board[to] === null) {
            moves.push({ type: 'slide', from: oldest, to });
          }
        }
      }
    }
  } else {
    for (let from = 0; from < cellCount; from++) {
      if (board[from] !== currentTurn) continue;
      for (let to = 0; to < cellCount; to++) {
        if (board[to] === null) {
          moves.push({ type: 'slide', from, to });
        }
      }
    }
  }

  const hasSwap = state.swapMode && (currentTurn === 'X' ? state.xHasSwap : state.oHasSwap);
  if (hasSwap) {
    for (let from = 0; from < cellCount; from++) {
      if (board[from] !== currentTurn) continue;
      for (let to = 0; to < cellCount; to++) {
        if (isLegalSwap(board, currentTurn, from, to, gridSize)) {
          moves.push({ type: 'swap', from, to });
        }
      }
    }
  }

  return moves;
}

export function getLegalSlidesForPiece(state: GameState, from: number): number[] {
  if (state.status.state !== 'playing' || getPhase(state) !== 'movement') {
    return [];
  }
  if (state.board[from] !== state.currentTurn) {
    return [];
  }
  if (state.movementMode === 'fifo') {
    const oldest = getOldestPiece(state, state.currentTurn);
    if (oldest === null || from !== oldest) {
      return [];
    }
  }
  const targets: number[] = [];
  for (let to = 0; to < state.board.length; to++) {
    if (state.board[to] === null) {
      targets.push(to);
    }
  }
  return targets;
}

export function getLegalSwapsForPiece(state: GameState, from: number): number[] {
  if (state.status.state !== 'playing' || getPhase(state) !== 'movement' || !state.swapMode) {
    return [];
  }
  const hasSwap = state.currentTurn === 'X' ? state.xHasSwap : state.oHasSwap;
  if (!hasSwap || state.board[from] !== state.currentTurn) {
    return [];
  }
  const targets: number[] = [];
  for (let to = 0; to < state.board.length; to++) {
    if (isLegalSwap(state.board, state.currentTurn, from, to, state.gridSize)) {
      targets.push(to);
    }
  }
  return targets;
}

export function movesEqual(a: Move, b: Move): boolean {
  if (a.type !== b.type || a.to !== b.to) return false;
  if (a.type === 'place' && b.type === 'place') return true;
  if (a.type !== 'place' && b.type !== 'place') return a.from === b.from;
  return false;
}

function replaceQueueIndex(queue: number[], oldCell: number, newCell: number): number[] {
  const idx = queue.indexOf(oldCell);
  if (idx === -1) return queue;
  const next = queue.slice();
  next[idx] = newCell;
  return next;
}

export function applyMove(state: GameState, move: Move): GameState {
  if (state.status.state !== 'playing') {
    throw new Error('Cannot apply move to a finished game.');
  }

  const mover = state.currentTurn;
  const opponent = getOpponent(mover);
  const phase = getPhase(state);
  const nextBoard = state.board.slice();

  let nextXPieces = state.xPiecesToPlace;
  let nextOPieces = state.oPiecesToPlace;
  let nextXQueue = state.xQueue.slice();
  let nextOQueue = state.oQueue.slice();
  let nextXHasSwap = state.xHasSwap;
  let nextOHasSwap = state.oHasSwap;

  if (move.type === 'place') {
    if (phase !== 'placement') {
      throw new Error('Cannot place piece during movement phase.');
    }
    if (isCellLocked(state, move.to)) {
      throw new Error('Round 1 restriction: center square(s) are locked for the first turn.');
    }
    if (nextBoard[move.to] !== null) {
      throw new Error('Target cell is already occupied.');
    }
    nextBoard[move.to] = mover;
    if (mover === 'X') {
      nextXPieces -= 1;
      nextXQueue.push(move.to);
    } else {
      nextOPieces -= 1;
      nextOQueue.push(move.to);
    }
  } else if (move.type === 'slide') {
    if (phase !== 'movement') {
      throw new Error('Cannot slide piece during placement phase.');
    }
    if (nextBoard[move.from] !== mover || nextBoard[move.to] !== null) {
      throw new Error('Invalid move source or target.');
    }
    if (state.movementMode === 'fifo') {
      const activeQueue = mover === 'X' ? nextXQueue : nextOQueue;
      if (activeQueue.length === 0 || activeQueue[0] !== move.from) {
        throw new Error('In FIFO mode, you must move your oldest piece.');
      }
      const rotated = activeQueue.slice(1);
      rotated.push(move.to);
      if (mover === 'X') {
        nextXQueue = rotated;
      } else {
        nextOQueue = rotated;
      }
    } else {
      if (mover === 'X') {
        nextXQueue = replaceQueueIndex(nextXQueue, move.from, move.to);
      } else {
        nextOQueue = replaceQueueIndex(nextOQueue, move.from, move.to);
      }
    }
    nextBoard[move.from] = null;
    nextBoard[move.to] = mover;
  } else {
    if (phase !== 'movement' || !state.swapMode) {
      throw new Error('Swap is only legal during movement phase in Swap Mode.');
    }
    const moverHasSwap = mover === 'X' ? state.xHasSwap : state.oHasSwap;
    if (!moverHasSwap) {
      throw new Error('Player has no remaining Swap Token.');
    }
    if (!isLegalSwap(state.board, mover, move.from, move.to, state.gridSize)) {
      throw new Error('Illegal swap move.');
    }
    nextBoard[move.from] = opponent;
    nextBoard[move.to] = mover;
    if (mover === 'X') {
      nextXHasSwap = false;
      nextXQueue = replaceQueueIndex(nextXQueue, move.from, move.to);
      nextOQueue = replaceQueueIndex(nextOQueue, move.to, move.from);
    } else {
      nextOHasSwap = false;
      nextOQueue = replaceQueueIndex(nextOQueue, move.from, move.to);
      nextXQueue = replaceQueueIndex(nextXQueue, move.to, move.from);
    }
  }

  const nextMoveCount = state.moveCount + 1;
  const winningLine = findWinningLine(nextBoard, mover, state.gridSize);
  if (winningLine) {
    return {
      board: nextBoard,
      gridSize: state.gridSize,
      currentTurn: opponent,
      movementMode: state.movementMode,
      xPiecesToPlace: nextXPieces,
      oPiecesToPlace: nextOPieces,
      xQueue: nextXQueue,
      oQueue: nextOQueue,
      moveCount: nextMoveCount,
      swapMode: state.swapMode,
      xHasSwap: nextXHasSwap,
      oHasSwap: nextOHasSwap,
      repetitionCounts: { ...state.repetitionCounts },
      currentStateRepetition: 0,
      lastMove: move,
      status: {
        state: 'won',
        winner: mover,
        reason: 'three-in-a-row',
        winningLine,
      },
    };
  }

  const draftForOpponentCheck: GameState = {
    board: nextBoard,
    gridSize: state.gridSize,
    currentTurn: opponent,
    movementMode: state.movementMode,
    xPiecesToPlace: nextXPieces,
    oPiecesToPlace: nextOPieces,
    xQueue: nextXQueue,
    oQueue: nextOQueue,
    moveCount: nextMoveCount,
    swapMode: state.swapMode,
    xHasSwap: nextXHasSwap,
    oHasSwap: nextOHasSwap,
    repetitionCounts: state.repetitionCounts,
    currentStateRepetition: 0,
    lastMove: move,
    status: { state: 'playing' },
  };

  if (getLegalMoves(draftForOpponentCheck).length === 0) {
    return {
      ...draftForOpponentCheck,
      repetitionCounts: { ...state.repetitionCounts },
      status: {
        state: 'won',
        winner: mover,
        reason: 'no-legal-moves',
        winningLine: null,
      },
    };
  }

  const hash = getStateHash(
    nextBoard,
    opponent,
    nextXHasSwap,
    nextOHasSwap,
    state.movementMode,
    nextXQueue,
    nextOQueue,
  );
  const nextRepetitionCounts = { ...state.repetitionCounts };
  const nextCount = (nextRepetitionCounts[hash] ?? 0) + 1;
  nextRepetitionCounts[hash] = nextCount;

  return {
    board: nextBoard,
    gridSize: state.gridSize,
    currentTurn: opponent,
    movementMode: state.movementMode,
    xPiecesToPlace: nextXPieces,
    oPiecesToPlace: nextOPieces,
    xQueue: nextXQueue,
    oQueue: nextOQueue,
    moveCount: nextMoveCount,
    swapMode: state.swapMode,
    xHasSwap: nextXHasSwap,
    oHasSwap: nextOHasSwap,
    repetitionCounts: nextRepetitionCounts,
    currentStateRepetition: nextCount,
    lastMove: move,
    status: nextCount >= 3 ? { state: 'draw-repetition' } : { state: 'playing' },
  };
}

export function createEmptyPlayerStats(): PlayerStats {
  return {
    points: 0,
    movesEvaluated: 0,
    maxPoints: 0,
    grades: {
      Tuff: 0,
      Solid: 0,
      Sloppy: 0,
      Blunder: 0,
    },
  };
}

export function createInitialStats(): Record<Player, PlayerStats> {
  return {
    X: createEmptyPlayerStats(),
    O: createEmptyPlayerStats(),
  };
}

export function recordEvaluation(
  stats: Record<Player, PlayerStats>,
  evaluation: MoveEvaluation,
): Record<Player, PlayerStats> {
  const prev = stats[evaluation.player];
  return {
    ...stats,
    [evaluation.player]: {
      points: prev.points + evaluation.points,
      movesEvaluated: prev.movesEvaluated + 1,
      maxPoints: prev.maxPoints + 3,
      grades: {
        ...prev.grades,
        [evaluation.grade]: prev.grades[evaluation.grade] + 1,
      },
    },
  };
}

export function getExactAccuracyPercent(playerStats: PlayerStats): number {
  if (playerStats.maxPoints === 0) return 0;
  return (playerStats.points / playerStats.maxPoints) * 100;
}

export function getAccuracyPercent(playerStats: PlayerStats): number {
  if (playerStats.maxPoints === 0) return 100;
  return Math.round((playerStats.points / playerStats.maxPoints) * 100);
}

export function resolveTiebreaker(stats: Record<Player, PlayerStats>): TiebreakerResult {
  const xAcc = getExactAccuracyPercent(stats.X);
  const oAcc = getExactAccuracyPercent(stats.O);
  if (Math.abs(xAcc - oAcc) <= 0.01) {
    return { winner: null, reason: 'true-draw' };
  }
  return { winner: xAcc > oAcc ? 'X' : 'O', reason: 'tiebreaker' };
}
