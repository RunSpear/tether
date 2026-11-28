import { getBitboard4x4MoveWithMeta } from './bitboard4x4';
import {
  CENTER_CELLS_4,
  WIN_LINES_3,
  WIN_LINES_4,
  findWinningLine,
  getCenterCells,
  getLegalMoves,
  getOpponent,
  getPhase,
  getStateHash,
  getWinLines,
  isLegalSwap,
  movesEqual,
} from '../engine/rules';
import type {
  Board,
  Difficulty,
  EngineStats,
  GameState,
  GridSize,
  Move,
  MoveEvaluation,
  MoveGrade,
  MovementMode,
  Player,
  SearchProgressCallback,
} from '../engine/types';

interface SearchNode {
  board: Board;
  gridSize: GridSize;
  currentTurn: Player;
  movementMode: MovementMode;
  xPiecesToPlace: number;
  oPiecesToPlace: number;
  xQueue: number[];
  oQueue: number[];
  moveCount: number;
  swapMode: boolean;
  xHasSwap: boolean;
  oHasSwap: boolean;
}

type TTFlag = 'EXACT' | 'LOWER' | 'UPPER';

interface TTEntry {
  depth: number;
  score: number;
  flag: TTFlag;
}

interface SearchBudget {
  nodes: number;
  deadline: number;
  timedOut: boolean;
}

const WIN_BASE = 10000;
const FORCED_THRESHOLD = 5000;
const INF = 100000;
const FREE_TUFF_DEPTH_3 = 5;
const TUFF_4X4_BUDGET_MS = 300;

function toSearchNode(state: GameState): SearchNode {
  return {
    board: state.board.slice(),
    gridSize: state.gridSize,
    currentTurn: state.currentTurn,
    movementMode: state.movementMode,
    xPiecesToPlace: state.xPiecesToPlace,
    oPiecesToPlace: state.oPiecesToPlace,
    xQueue: state.xQueue.slice(),
    oQueue: state.oQueue.slice(),
    moveCount: state.moveCount,
    swapMode: state.swapMode,
    xHasSwap: state.xHasSwap,
    oHasSwap: state.oHasSwap,
  };
}

function generateSearchMoves(node: SearchNode): Move[] {
  const moves: Move[] = [];
  const { board, currentTurn, moveCount, movementMode, gridSize } = node;
  const cellCount = board.length;

  if (node.xPiecesToPlace > 0 || node.oPiecesToPlace > 0) {
    const centerLocked = gridSize === 3 && moveCount < 2;
    const centers = centerLocked ? getCenterCells(gridSize) : [];
    for (let i = 0; i < cellCount; i++) {
      if (board[i] === null) {
        if (centerLocked && centers.includes(i)) continue;
        moves.push({ type: 'place', to: i });
      }
    }
    return moves;
  }

  if (movementMode === 'fifo') {
    const queue = currentTurn === 'X' ? node.xQueue : node.oQueue;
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

  const hasSwap = node.swapMode && (currentTurn === 'X' ? node.xHasSwap : node.oHasSwap);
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

function replaceQueueCell(queue: number[], oldCell: number, newCell: number): number[] {
  const idx = queue.indexOf(oldCell);
  if (idx === -1) return queue.slice();
  const next = queue.slice();
  next[idx] = newCell;
  return next;
}

function applySearchMove(node: SearchNode, move: Move): SearchNode {
  const nextBoard = node.board.slice();
  const mover = node.currentTurn;
  const opponent = getOpponent(mover);
  let nextXPieces = node.xPiecesToPlace;
  let nextOPieces = node.oPiecesToPlace;
  let nextXQueue = node.xQueue.slice();
  let nextOQueue = node.oQueue.slice();
  let nextXHasSwap = node.xHasSwap;
  let nextOHasSwap = node.oHasSwap;

  if (move.type === 'place') {
    nextBoard[move.to] = mover;
    if (mover === 'X') {
      nextXPieces -= 1;
      nextXQueue.push(move.to);
    } else {
      nextOPieces -= 1;
      nextOQueue.push(move.to);
    }
  } else if (move.type === 'slide') {
    if (node.movementMode === 'fifo') {
      if (mover === 'X') {
        nextXQueue = nextXQueue.slice(1);
        nextXQueue.push(move.to);
      } else {
        nextOQueue = nextOQueue.slice(1);
        nextOQueue.push(move.to);
      }
    } else {
      if (mover === 'X') {
        nextXQueue = replaceQueueCell(nextXQueue, move.from, move.to);
      } else {
        nextOQueue = replaceQueueCell(nextOQueue, move.from, move.to);
      }
    }
    nextBoard[move.from] = null;
    nextBoard[move.to] = mover;
  } else {
    nextBoard[move.from] = opponent;
    nextBoard[move.to] = mover;
    if (mover === 'X') {
      nextXHasSwap = false;
      nextXQueue = replaceQueueCell(nextXQueue, move.from, move.to);
      nextOQueue = replaceQueueCell(nextOQueue, move.to, move.from);
    } else {
      nextOHasSwap = false;
      nextOQueue = replaceQueueCell(nextOQueue, move.from, move.to);
      nextXQueue = replaceQueueCell(nextXQueue, move.to, move.from);
    }
  }

  return {
    board: nextBoard,
    gridSize: node.gridSize,
    currentTurn: opponent,
    movementMode: node.movementMode,
    xPiecesToPlace: nextXPieces,
    oPiecesToPlace: nextOPieces,
    xQueue: nextXQueue,
    oQueue: nextOQueue,
    moveCount: node.moveCount + 1,
    swapMode: node.swapMode,
    xHasSwap: nextXHasSwap,
    oHasSwap: nextOHasSwap,
  };
}

function evaluateStatic3(node: SearchNode): number {
  const me = node.currentTurn;
  const opp = getOpponent(me);
  const { board } = node;
  const isFifoMovement =
    node.movementMode === 'fifo' && node.xPiecesToPlace === 0 && node.oPiecesToPlace === 0;
  const myOldest = isFifoMovement ? (me === 'X' ? node.xQueue[0] : node.oQueue[0]) : -1;
  const oppOldest = isFifoMovement ? (opp === 'X' ? node.xQueue[0] : node.oQueue[0]) : -1;
  let score = 0;

  // Center control.
  if (board[4] === me) score += 12;
  else if (board[4] === opp) score -= 12;

  // Corner control.
  const corners = [0, 2, 6, 8];
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    if (board[c] === me) score += 2;
    else if (board[c] === opp) score -= 2;
  }

  // 2-in-a-row threats (in FIFO movement, only active if the oldest vanishing piece isn't in the line).
  for (let i = 0; i < WIN_LINES_3.length; i++) {
    const [a, b, c] = WIN_LINES_3[i];
    let meCount = 0;
    let oppCount = 0;

    const cells = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const idx = cells[k];
      if (board[idx] === me) meCount++;
      else if (board[idx] === opp) oppCount++;
    }

    if (meCount === 2 && oppCount === 0) {
      const active = !isFifoMovement || (a !== myOldest && b !== myOldest && c !== myOldest);
      score += active ? 14 : 3;
    } else if (oppCount === 2 && meCount === 0) {
      const active = !isFifoMovement || (a !== oppOldest && b !== oppOldest && c !== oppOldest);
      score -= active ? 11 : 3;
    }
  }

  // Swap token value when Swap Mode is active.
  if (node.swapMode) {
    const mySwap = me === 'X' ? node.xHasSwap : node.oHasSwap;
    const oppSwap = opp === 'X' ? node.xHasSwap : node.oHasSwap;
    if (mySwap) score += 6;
    if (oppSwap) score -= 6;
  }

  return Math.max(-45, Math.min(45, score));
}

function evaluateStatic4(node: SearchNode): number {
  const me = node.currentTurn;
  const opp = getOpponent(me);
  const { board } = node;
  const isFifoMovement =
    node.movementMode === 'fifo' && node.xPiecesToPlace === 0 && node.oPiecesToPlace === 0;
  const myOldest = isFifoMovement ? (me === 'X' ? node.xQueue[0] : node.oQueue[0]) : -1;
  const oppOldest = isFifoMovement ? (opp === 'X' ? node.xQueue[0] : node.oQueue[0]) : -1;
  let score = 0;

  // Inner center control bonus (+4 per cell).
  for (let i = 0; i < CENTER_CELLS_4.length; i++) {
    const cell = CENTER_CELLS_4[i];
    if (board[cell] === me) score += 4;
    else if (board[cell] === opp) score -= 4;
  }

  // Score all 10 unblocked 4-in-a-row winning lines.
  for (let i = 0; i < WIN_LINES_4.length; i++) {
    const line = WIN_LINES_4[i];
    let meCount = 0;
    let oppCount = 0;
    let meHasOldest = false;
    let oppHasOldest = false;

    for (let k = 0; k < 4; k++) {
      const idx = line[k];
      const owner = board[idx];
      if (owner === me) {
        meCount++;
        if (idx === myOldest) meHasOldest = true;
      } else if (owner === opp) {
        oppCount++;
        if (idx === oppOldest) oppHasOldest = true;
      }
    }

    if (meCount > 0 && oppCount === 0) {
      if (meCount === 3) {
        score += meHasOldest ? 20 : 80;
      } else if (meCount === 2) {
        score += 15;
      } else {
        score += 3;
      }
    } else if (oppCount > 0 && meCount === 0) {
      if (oppCount === 3) {
        score -= oppHasOldest ? 20 : 80;
      } else if (oppCount === 2) {
        score -= 15;
      } else {
        score -= 3;
      }
    }
  }

  if (node.swapMode) {
    const mySwap = me === 'X' ? node.xHasSwap : node.oHasSwap;
    const oppSwap = opp === 'X' ? node.xHasSwap : node.oHasSwap;
    if (mySwap) score += 12;
    if (oppSwap) score -= 12;
  }

  return Math.max(-4000, Math.min(4000, score));
}

function evaluateStatic(node: SearchNode): number {
  return node.gridSize === 4 ? evaluateStatic4(node) : evaluateStatic3(node);
}

function getOpponentThreatTargets(board: Board, opponent: Player, gridSize: GridSize): Set<number> {
  const targets = new Set<number>();
  const lines = getWinLines(gridSize);
  const needed = gridSize - 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let oppCount = 0;
    let emptyIdx = -1;
    let emptyCount = 0;
    for (let k = 0; k < line.length; k++) {
      const idx = line[k];
      if (board[idx] === opponent) {
        oppCount++;
      } else if (board[idx] === null) {
        emptyIdx = idx;
        emptyCount++;
      }
    }
    if (oppCount === needed && emptyCount === 1 && emptyIdx !== -1) {
      targets.add(emptyIdx);
    }
  }
  return targets;
}

function orderMoves(node: SearchNode, moves: Move[]): Move[] {
  const opp = getOpponent(node.currentTurn);
  const threatTargets = getOpponentThreatTargets(node.board, opp, node.gridSize);
  const centers = getCenterCells(node.gridSize);

  return moves.slice().sort((a, b) => {
    const scoreA = movePriority(a, threatTargets, centers);
    const scoreB = movePriority(b, threatTargets, centers);
    return scoreB - scoreA;
  });
}

function movePriority(
  move: Move,
  threatTargets: Set<number>,
  centers: readonly number[],
): number {
  let priority = move.type === 'swap' ? 0 : 10;
  if (move.type !== 'swap' && threatTargets.has(move.to)) priority += 30;
  if (centers.includes(move.to)) priority += 12;
  return priority;
}

function getTTKey(node: SearchNode): string {
  const base = getStateHash(
    node.board,
    node.currentTurn,
    node.xHasSwap,
    node.oHasSwap,
    node.movementMode,
    node.xQueue,
    node.oQueue,
  );
  const lockSuffix = node.gridSize === 3 && node.moveCount < 2 ? 'L' : '';
  return `${node.gridSize}|${base}|${node.xPiecesToPlace}${node.oPiecesToPlace}${lockSuffix}`;
}

function toTTScore(score: number, ply: number): number {
  if (score >= FORCED_THRESHOLD) return score + ply;
  if (score <= -FORCED_THRESHOLD) return score - ply;
  return score;
}

function fromTTScore(ttScore: number, ply: number): number {
  if (ttScore >= FORCED_THRESHOLD) return ttScore - ply;
  if (ttScore <= -FORCED_THRESHOLD) return ttScore + ply;
  return ttScore;
}

function negamax(
  node: SearchNode,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  repMap: Map<string, number>,
  tt: Map<string, TTEntry> | null,
  useCycleDetection = true,
  budget: SearchBudget | null = null,
): { score: number; pathDependent: boolean } {
  if (budget) {
    budget.nodes += 1;
    if ((budget.nodes & 255) === 0 && performance.now() >= budget.deadline) {
      budget.timedOut = true;
      return { score: 0, pathDependent: true };
    }
  }

  const legalMoves = generateSearchMoves(node);
  if (legalMoves.length === 0) {
    return { score: -(WIN_BASE - ply), pathDependent: false };
  }

  const mover = node.currentTurn;

  // Fast check for immediate 1-move wins before exploring deeper subtrees.
  for (let i = 0; i < legalMoves.length; i++) {
    if (budget) {
      budget.nodes += 1;
    }
    const move = legalMoves[i];
    const next = applySearchMove(node, move);
    if (findWinningLine(next.board, mover, node.gridSize) !== null) {
      return { score: WIN_BASE - (ply + 1), pathDependent: false };
    }
  }

  if (depth <= 0) {
    return { score: evaluateStatic(node), pathDependent: false };
  }

  const stateHash = useCycleDetection
    ? getStateHash(
        node.board,
        node.currentTurn,
        node.xHasSwap,
        node.oHasSwap,
        node.movementMode,
        node.xQueue,
        node.oQueue,
      )
    : '';
  const hasPriorRepetition = useCycleDetection && (repMap.get(stateHash) ?? 0) > 0;
  const ttKey = tt && !hasPriorRepetition ? getTTKey(node) : '';
  const origAlpha = alpha;
  let curAlpha = alpha;
  let curBeta = beta;

  if (tt && ttKey !== '') {
    const cached = tt.get(ttKey);
    if (cached && cached.depth >= depth) {
      const restored = fromTTScore(cached.score, ply);
      if (cached.flag === 'EXACT') {
        return { score: restored, pathDependent: false };
      }
      if (cached.flag === 'LOWER' && restored > curAlpha) {
        curAlpha = restored;
      } else if (cached.flag === 'UPPER' && restored < curBeta) {
        curBeta = restored;
      }
      if (curAlpha >= curBeta) {
        return { score: restored, pathDependent: false };
      }
    }
  }

  const ordered = orderMoves(node, legalMoves);
  let best = -Infinity;
  let pathDependent = hasPriorRepetition;

  for (let i = 0; i < ordered.length; i++) {
    const next = applySearchMove(node, ordered[i]);

    const oppMoves = generateSearchMoves(next);
    if (oppMoves.length === 0) {
      return { score: WIN_BASE - (ply + 1), pathDependent: false };
    }

    let score: number;
    if (useCycleDetection) {
      const hash = getStateHash(
        next.board,
        next.currentTurn,
        next.xHasSwap,
        next.oHasSwap,
        next.movementMode,
        next.xQueue,
        next.oQueue,
      );
      const nextCount = (repMap.get(hash) ?? 0) + 1;

      if (nextCount >= 3) {
        score = 0;
        pathDependent = true;
      } else {
        repMap.set(hash, nextCount);
        const child = negamax(
          next,
          depth - 1,
          -curBeta,
          -curAlpha,
          ply + 1,
          repMap,
          tt,
          true,
          budget,
        );
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
        if (budget?.timedOut) {
          return { score: 0, pathDependent: true };
        }
        score = -child.score;
        if (child.pathDependent) {
          pathDependent = true;
        }
      }
    } else {
      const child = negamax(
        next,
        depth - 1,
        -curBeta,
        -curAlpha,
        ply + 1,
        repMap,
        tt,
        false,
        budget,
      );
      if (budget?.timedOut) {
        return { score: 0, pathDependent: true };
      }
      score = -child.score;
    }

    if (score > best) {
      best = score;
    }
    if (score > curAlpha) {
      curAlpha = score;
    }
    if (curAlpha >= curBeta) {
      break;
    }
  }

  if (tt && ttKey !== '' && !pathDependent && !budget?.timedOut) {
    let flag: TTFlag = 'EXACT';
    if (best <= origAlpha) {
      flag = 'UPPER';
    } else if (best >= curBeta) {
      flag = 'LOWER';
    }
    tt.set(ttKey, {
      depth,
      score: toTTScore(best, ply),
      flag,
    });
  }

  return { score: best, pathDependent };
}

function buildRepetitionMap(state: GameState): Map<string, number> {
  const map = new Map<string, number>();
  const entries = Object.entries(state.repetitionCounts);
  for (let i = 0; i < entries.length; i++) {
    const [hash, count] = entries[i];
    if (count > 0) {
      map.set(hash, count);
    }
  }
  return map;
}

function scoreRootMoves(
  state: GameState,
  depth: number,
  useCycleDetection = true,
  sharedTT?: Map<string, TTEntry>,
  orderedRootMoves?: Move[],
  budget: SearchBudget | null = null,
): Array<{ move: Move; score: number }> {
  const node = toSearchNode(state);
  const legalMoves = orderedRootMoves ?? orderMoves(node, getLegalMoves(state));
  const repMap = useCycleDetection ? buildRepetitionMap(state) : new Map<string, number>();
  const tt = sharedTT ?? new Map<string, TTEntry>();
  const mover = node.currentTurn;
  const results: Array<{ move: Move; score: number }> = [];

  for (let i = 0; i < legalMoves.length; i++) {
    if (budget) {
      budget.nodes += 1;
    }
    const move = legalMoves[i];
    const next = applySearchMove(node, move);

    if (findWinningLine(next.board, mover, node.gridSize) !== null) {
      results.push({ move, score: WIN_BASE - 1 });
      continue;
    }

    if (generateSearchMoves(next).length === 0) {
      results.push({ move, score: WIN_BASE - 1 });
      continue;
    }

    let score: number;
    if (useCycleDetection) {
      const hash = getStateHash(
        next.board,
        next.currentTurn,
        next.xHasSwap,
        next.oHasSwap,
        next.movementMode,
        next.xQueue,
        next.oQueue,
      );
      const nextCount = (repMap.get(hash) ?? 0) + 1;

      if (nextCount >= 3) {
        score = 0;
      } else if (depth <= 1) {
        score = -evaluateStatic(next);
      } else {
        repMap.set(hash, nextCount);
        const child = negamax(next, depth - 1, -INF, INF, 1, repMap, tt, true, budget);
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
        if (budget?.timedOut) {
          return results;
        }
        score = -child.score;
      }
    } else if (depth <= 1) {
      score = -evaluateStatic(next);
    } else {
      const child = negamax(next, depth - 1, -INF, INF, 1, repMap, tt, false, budget);
      if (budget?.timedOut) {
        return results;
      }
      score = -child.score;
    }

    results.push({ move, score });
  }

  return results;
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function opponentHasImmediateWin(node: SearchNode): boolean {
  const opp = node.currentTurn;
  const oppMoves = generateSearchMoves(node);
  for (let i = 0; i < oppMoves.length; i++) {
    const next = applySearchMove(node, oppMoves[i]);
    if (findWinningLine(next.board, opp, node.gridSize) !== null) {
      return true;
    }
  }
  return false;
}

export interface BotMoveResult {
  move: Move;
  stats: EngineStats;
}

function buildEngineStats(
  depth: number,
  nodes: number,
  moverScore: number,
  mover: Player,
): EngineStats {
  const normalizedScore = mover === 'X' ? moverScore : -moverScore;
  const absScore = Math.abs(moverScore);
  if (absScore >= FORCED_THRESHOLD) {
    const pliesToMate = Math.max(1, WIN_BASE - absScore);
    return {
      depth,
      nodes,
      score: normalizedScore,
      mateIn: Math.ceil(pliesToMate / 2),
    };
  }
  return {
    depth,
    nodes,
    score: normalizedScore,
  };
}

function findMaxScoredValue(scored: Array<{ move: Move; score: number }>): number {
  let maxScore = -Infinity;
  for (let i = 0; i < scored.length; i++) {
    if (scored[i].score > maxScore) {
      maxScore = scored[i].score;
    }
  }
  return maxScore;
}

function selectEasyMoveWithCount(state: GameState): { move: Move; legalCount: number } {
  const legalMoves = getLegalMoves(state);
  if (legalMoves.length === 0) {
    throw new Error('No legal moves available.');
  }

  const node = toSearchNode(state);
  const safeMoves: Move[] = [];

  for (let i = 0; i < legalMoves.length; i++) {
    const next = applySearchMove(node, legalMoves[i]);
    if (!opponentHasImmediateWin(next)) {
      safeMoves.push(legalMoves[i]);
    }
  }

  // 10% chance to block an immediate 1-move win when a threat exists; 90% random legal move.
  if (safeMoves.length > 0 && safeMoves.length < legalMoves.length && Math.random() < 0.1) {
    return { move: pickRandom(safeMoves), legalCount: legalMoves.length };
  }

  return { move: pickRandom(legalMoves), legalCount: legalMoves.length };
}

export function getEasyMove(state: GameState): Move {
  return selectEasyMoveWithCount(state).move;
}

function shuffle<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function selectMediumMoveFromScored(
  state: GameState,
  scored: Array<{ move: Move; score: number }>,
): { move: Move; bestScore: number } {
  const sorted = shuffle(scored).sort((a, b) => b.score - a.score);
  const bestScore = sorted[0].score;

  // Always take an immediate 1-move win.
  if (bestScore === WIN_BASE - 1) {
    const immediateWins = sorted.filter((s) => s.score === bestScore).map((s) => s.move);
    return { move: pickRandom(immediateWins), bestScore };
  }

  const node = toSearchNode(state);
  const safeSecondThird = sorted
    .slice(1, 3)
    .filter((candidate) => !opponentHasImmediateWin(applySearchMove(node, candidate.move)))
    .map((candidate) => candidate.move);

  // 35% chance to pick the 2nd or 3rd best legal move if it doesn't hand over an immediate win.
  if (safeSecondThird.length > 0 && Math.random() < 0.35) {
    return { move: pickRandom(safeSecondThird), bestScore };
  }

  const topMoves = sorted.filter((s) => s.score === bestScore).map((s) => s.move);
  return { move: pickRandom(topMoves), bestScore };
}

export function getMediumMove(state: GameState): Move {
  // Depth 2 search without cycle-forcing so Medium plays like a beatable casual tactician.
  const scored = scoreRootMoves(state, 2, false);
  if (scored.length === 0) {
    throw new Error('No legal moves available.');
  }
  return selectMediumMoveFromScored(state, scored).move;
}

export function getTuffDepth(state: GameState): number {
  if (state.gridSize === 4) {
    return state.movementMode === 'fifo' ? 10 : 5;
  }

  if (state.movementMode === 'free') {
    return FREE_TUFF_DEPTH_3;
  }

  if (getPhase(state) === 'placement') {
    const remaining = state.xPiecesToPlace + state.oPiecesToPlace;
    if (remaining >= 5) return 6;
    if (remaining >= 3) return 7;
    return 9;
  }

  const hasAnySwap = state.swapMode && (state.xHasSwap || state.oHasSwap);
  return hasAnySwap ? 10 : 12;
}

function pickScoredMove(
  scored: Array<{ move: Move; score: number }>,
  moveCount: number,
  randomizeTies: boolean,
): Move {
  let bestScore = -Infinity;
  for (let i = 0; i < scored.length; i++) {
    if (scored[i].score > bestScore) {
      bestScore = scored[i].score;
    }
  }

  if (!randomizeTies || bestScore >= FORCED_THRESHOLD) {
    const bestMoves = scored.filter((s) => s.score === bestScore).map((s) => s.move);
    return pickRandom(bestMoves);
  }

  // Never randomize away from a forced block when safe moves exist.
  const safeEntries = scored.filter(
    (s) => bestScore <= -FORCED_THRESHOLD || s.score > -FORCED_THRESHOLD,
  );

  // Opening jitter (plies 0-1): pick randomly among the top 3 highest-scoring legal moves.
  if (moveCount <= 1) {
    const topThree = shuffle(safeEntries)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((s) => s.move);
    return pickRandom(topThree);
  }

  // Midgame tie-breaking: randomly pick among safe moves within +-2 points of bestScore.
  const nearBest = safeEntries
    .filter((s) => bestScore - s.score <= 2)
    .map((s) => s.move);
  return pickRandom(nearBest.length > 0 ? nearBest : [scored[0].move]);
}

function getTuffMove4(
  state: GameState,
  randomizeTies = false,
  onProgress?: SearchProgressCallback,
): BotMoveResult {
  const maxDepth = getTuffDepth(state);
  const tt = new Map<string, TTEntry>();
  const node = toSearchNode(state);
  let orderedMoves = orderMoves(node, getLegalMoves(state));
  if (orderedMoves.length === 0) {
    throw new Error('No legal moves available.');
  }

  // Always complete depth 1 without timeout so we have a guaranteed valid evaluation.
  const depth1Budget: SearchBudget = { nodes: 0, deadline: Infinity, timedOut: false };
  let bestScored = scoreRootMoves(state, 1, true, tt, orderedMoves, depth1Budget);
  let totalNodes = depth1Budget.nodes;
  let depthCompleted = 1;
  let currentBest = findMaxScoredValue(bestScored);
  onProgress?.(buildEngineStats(depthCompleted, totalNodes, currentBest, state.currentTurn));

  const deadline = performance.now() + TUFF_4X4_BUDGET_MS;

  for (let depth = 2; depth <= maxDepth; depth++) {
    if (performance.now() >= deadline) {
      break;
    }

    // Check if depth - 1 already found a forced win.
    if (currentBest >= FORCED_THRESHOLD) {
      break;
    }

    // PV ordering from previous completed iteration.
    orderedMoves = bestScored
      .slice()
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.move);

    const budget: SearchBudget = { nodes: 0, deadline, timedOut: false };
    const nextScored = scoreRootMoves(state, depth, true, tt, orderedMoves, budget);
    totalNodes += budget.nodes;
    if (budget.timedOut || nextScored.length !== orderedMoves.length) {
      break;
    }
    bestScored = nextScored;
    depthCompleted = depth;
    currentBest = findMaxScoredValue(bestScored);
    onProgress?.(buildEngineStats(depthCompleted, totalNodes, currentBest, state.currentTurn));
  }

  const move = pickScoredMove(bestScored, state.moveCount, randomizeTies);
  return {
    move,
    stats: buildEngineStats(depthCompleted, totalNodes, currentBest, state.currentTurn),
  };
}

export function getTuffMoveWithMeta(
  state: GameState,
  randomizeTies = false,
  onProgress?: SearchProgressCallback,
): BotMoveResult {
  if (state.gridSize === 4 && state.movementMode === 'free') {
    const result = getBitboard4x4MoveWithMeta(state, 800, 10, randomizeTies, onProgress);
    return {
      move: result.move,
      stats: {
        depth: result.depthCompleted,
        nodes: result.nodes,
        score: result.score,
        mateIn: result.mateIn,
      },
    };
  }

  if (state.gridSize === 4) {
    return getTuffMove4(state, randomizeTies, onProgress);
  }

  const depth = getTuffDepth(state);
  const budget: SearchBudget = { nodes: 0, deadline: Infinity, timedOut: false };
  const scored = scoreRootMoves(state, depth, true, undefined, undefined, budget);
  if (scored.length === 0) {
    throw new Error('No legal moves available.');
  }

  const bestScore = findMaxScoredValue(scored);
  const stats = buildEngineStats(depth, budget.nodes, bestScore, state.currentTurn);
  onProgress?.(stats);
  return {
    move: pickScoredMove(scored, state.moveCount, randomizeTies),
    stats,
  };
}

export function getTuffMove(state: GameState, randomizeTies = false): Move {
  return getTuffMoveWithMeta(state, randomizeTies).move;
}

export function getBotMoveWithMeta(
  state: GameState,
  difficulty: Difficulty,
  randomizeTies = false,
  onProgress?: SearchProgressCallback,
): BotMoveResult {
  switch (difficulty) {
    case 'Easy': {
      const { move, legalCount } = selectEasyMoveWithCount(state);
      const next = applySearchMove(toSearchNode(state), move);
      const moverWon = findWinningLine(next.board, state.currentTurn, state.gridSize) !== null;
      const moverScore = moverWon ? WIN_BASE - 1 : -evaluateStatic(next);
      const stats = buildEngineStats(1, legalCount, moverScore, state.currentTurn);
      onProgress?.(stats);
      return { move, stats };
    }
    case 'Medium': {
      const budget: SearchBudget = { nodes: 0, deadline: Infinity, timedOut: false };
      const scored = scoreRootMoves(state, 2, false, undefined, undefined, budget);
      if (scored.length === 0) {
        throw new Error('No legal moves available.');
      }
      const { move, bestScore } = selectMediumMoveFromScored(state, scored);
      const stats = buildEngineStats(2, budget.nodes, bestScore, state.currentTurn);
      onProgress?.(stats);
      return { move, stats };
    }
    case 'Tuff':
      return getTuffMoveWithMeta(state, randomizeTies, onProgress);
  }
}

export function getBotMove(
  state: GameState,
  difficulty: Difficulty,
  randomizeTies = false,
): Move {
  return getBotMoveWithMeta(state, difficulty, randomizeTies).move;
}

function classifyMoveGrade(
  chosenScore: number,
  bestScore: number,
  gridSize: GridSize,
): { grade: MoveGrade; points: number } {
  if (chosenScore <= -FORCED_THRESHOLD && bestScore > -FORCED_THRESHOLD) {
    return { grade: 'Blunder', points: 0 };
  }

  if (bestScore >= FORCED_THRESHOLD) {
    if (chosenScore === bestScore) {
      return { grade: 'Tuff', points: 3 };
    }
    return { grade: 'Sloppy', points: 1 };
  }

  if (bestScore <= -FORCED_THRESHOLD) {
    if (chosenScore >= bestScore) {
      return { grade: 'Tuff', points: 3 };
    }
    if (bestScore - chosenScore <= 2) {
      return { grade: 'Solid', points: 2 };
    }
    return { grade: 'Sloppy', points: 1 };
  }

  const delta = bestScore - chosenScore;
  const tuffTol = gridSize === 4 ? 10 : 2;
  const solidTol = gridSize === 4 ? 35 : 8;
  if (delta <= tuffTol) {
    return { grade: 'Tuff', points: 3 };
  }
  if (delta <= solidTol) {
    return { grade: 'Solid', points: 2 };
  }
  return { grade: 'Sloppy', points: 1 };
}

function getEvaluationDepth(state: GameState): number {
  if (state.gridSize === 4) {
    if (state.movementMode === 'fifo') {
      const remaining = state.xPiecesToPlace + state.oPiecesToPlace;
      return remaining >= 8 ? 3 : 4;
    }
    return 2;
  }

  return state.movementMode === 'fifo'
    ? Math.min(getTuffDepth(state), 10)
    : FREE_TUFF_DEPTH_3;
}

export function evaluateMoveQuality(stateBeforeMove: GameState, chosenMove: Move): MoveEvaluation {
  const scored = scoreRootMoves(stateBeforeMove, getEvaluationDepth(stateBeforeMove));
  let bestScore = -Infinity;
  let chosenScore = -Infinity;

  for (let i = 0; i < scored.length; i++) {
    if (scored[i].score > bestScore) {
      bestScore = scored[i].score;
    }
    if (movesEqual(scored[i].move, chosenMove)) {
      chosenScore = scored[i].score;
    }
  }

  if (chosenScore === -Infinity) {
    throw new Error('Chosen move is not a legal move in stateBeforeMove.');
  }

  const { grade, points } = classifyMoveGrade(
    chosenScore,
    bestScore,
    stateBeforeMove.gridSize,
  );
  return {
    player: stateBeforeMove.currentTurn,
    move: chosenMove,
    grade,
    points,
    chosenScore,
    bestScore,
  };
}
