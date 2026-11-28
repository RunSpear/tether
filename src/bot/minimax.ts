import {
  WIN_LINES,
  findWinningLine,
  getLegalMoves,
  getOpponent,
  getPhase,
  getStateHash,
  isLegalSwap,
  movesEqual,
} from '../engine/rules';
import type {
  Board,
  Difficulty,
  GameState,
  Move,
  MoveEvaluation,
  MoveGrade,
  MovementMode,
  Player,
} from '../engine/types';

interface SearchNode {
  board: Board;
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

const WIN_BASE = 100;
const FORCED_THRESHOLD = 50;
const FREE_TUFF_DEPTH = 5;

function toSearchNode(state: GameState): SearchNode {
  return {
    board: state.board.slice(),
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
  const { board, currentTurn, moveCount, movementMode } = node;

  if (node.xPiecesToPlace > 0 || node.oPiecesToPlace > 0) {
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        if (moveCount < 2 && i === 4) continue;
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
        for (let to = 0; to < 9; to++) {
          if (board[to] === null) {
            moves.push({ type: 'slide', from: oldest, to });
          }
        }
      }
    }
  } else {
    for (let from = 0; from < 9; from++) {
      if (board[from] !== currentTurn) continue;
      for (let to = 0; to < 9; to++) {
        if (board[to] === null) {
          moves.push({ type: 'slide', from, to });
        }
      }
    }
  }

  const hasSwap = node.swapMode && (currentTurn === 'X' ? node.xHasSwap : node.oHasSwap);
  if (hasSwap) {
    for (let from = 0; from < 9; from++) {
      if (board[from] !== currentTurn) continue;
      for (let to = 0; to < 9; to++) {
        if (isLegalSwap(board, currentTurn, from, to)) {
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

function evaluateStatic(node: SearchNode): number {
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
  for (let i = 0; i < WIN_LINES.length; i++) {
    const [a, b, c] = WIN_LINES[i];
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

function getOpponentThreatTargets(board: Board, opponent: Player): Set<number> {
  const targets = new Set<number>();
  for (let i = 0; i < WIN_LINES.length; i++) {
    const [a, b, c] = WIN_LINES[i];
    const cells = [a, b, c];
    let oppCount = 0;
    let emptyIdx = -1;
    for (let k = 0; k < 3; k++) {
      const idx = cells[k];
      if (board[idx] === opponent) oppCount++;
      else if (board[idx] === null) emptyIdx = idx;
    }
    if (oppCount === 2 && emptyIdx !== -1) {
      targets.add(emptyIdx);
    }
  }
  return targets;
}

function orderMoves(node: SearchNode, moves: Move[]): Move[] {
  const opp = getOpponent(node.currentTurn);
  const threatTargets = getOpponentThreatTargets(node.board, opp);

  return moves.slice().sort((a, b) => {
    const scoreA = movePriority(a, threatTargets);
    const scoreB = movePriority(b, threatTargets);
    return scoreB - scoreA;
  });
}

function movePriority(move: Move, threatTargets: Set<number>): number {
  let priority = move.type === 'swap' ? 0 : 10;
  if (move.to === 4) priority += 6;
  if (move.type !== 'swap' && threatTargets.has(move.to)) priority += 4;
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
  const lockSuffix = node.moveCount < 2 ? 'L' : '';
  return `${base}|${node.xPiecesToPlace}${node.oPiecesToPlace}${lockSuffix}`;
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
): { score: number; pathDependent: boolean } {
  const legalMoves = generateSearchMoves(node);
  if (legalMoves.length === 0) {
    // Current side to move has zero legal moves and loses immediately.
    return { score: -(WIN_BASE - ply), pathDependent: false };
  }

  const mover = node.currentTurn;

  // Fast check for immediate 1-move wins before exploring deeper subtrees.
  for (let i = 0; i < legalMoves.length; i++) {
    const move = legalMoves[i];
    const next = applySearchMove(node, move);
    if (findWinningLine(next.board, mover) !== null) {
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

    // Check if opponent is left with zero legal moves.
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
        // Threefold repetition draw.
        score = 0;
        pathDependent = true;
      } else {
        repMap.set(hash, nextCount);
        const child = negamax(next, depth - 1, -curBeta, -curAlpha, ply + 1, repMap, tt, true);
        score = -child.score;
        if (child.pathDependent) {
          pathDependent = true;
        }
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
      }
    } else {
      const child = negamax(next, depth - 1, -curBeta, -curAlpha, ply + 1, repMap, tt, false);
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

  if (tt && ttKey !== '' && !pathDependent) {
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
): Array<{ move: Move; score: number }> {
  const node = toSearchNode(state);
  const legalMoves = getLegalMoves(state);
  const repMap = useCycleDetection ? buildRepetitionMap(state) : new Map<string, number>();
  const tt = new Map<string, TTEntry>();
  const mover = node.currentTurn;
  const results: Array<{ move: Move; score: number }> = [];

  for (let i = 0; i < legalMoves.length; i++) {
    const move = legalMoves[i];
    const next = applySearchMove(node, move);

    if (findWinningLine(next.board, mover) !== null) {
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
        score = -negamax(next, depth - 1, -1000, 1000, 1, repMap, tt, true).score;
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
      }
    } else if (depth <= 1) {
      score = -evaluateStatic(next);
    } else {
      score = -negamax(next, depth - 1, -1000, 1000, 1, repMap, tt, false).score;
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
    if (findWinningLine(next.board, opp) !== null) {
      return true;
    }
  }
  return false;
}

export function getEasyMove(state: GameState): Move {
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
    return pickRandom(safeMoves);
  }

  return pickRandom(legalMoves);
}

function shuffle<T>(items: T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getMediumMove(state: GameState): Move {
  // Depth 2 search without cycle-forcing so Medium plays like a beatable casual tactician.
  const scored = scoreRootMoves(state, 2, false);
  if (scored.length === 0) {
    throw new Error('No legal moves available.');
  }

  const sorted = shuffle(scored).sort((a, b) => b.score - a.score);
  const bestScore = sorted[0].score;

  // Always take an immediate 1-move win.
  if (bestScore === WIN_BASE - 1) {
    const immediateWins = sorted.filter((s) => s.score === bestScore).map((s) => s.move);
    return pickRandom(immediateWins);
  }

  const node = toSearchNode(state);
  const safeSecondThird = sorted
    .slice(1, 3)
    .filter((candidate) => !opponentHasImmediateWin(applySearchMove(node, candidate.move)))
    .map((candidate) => candidate.move);

  // 35% chance to pick the 2nd or 3rd best legal move if it doesn't hand over an immediate win.
  if (safeSecondThird.length > 0 && Math.random() < 0.35) {
    return pickRandom(safeSecondThird);
  }

  const topMoves = sorted.filter((s) => s.score === bestScore).map((s) => s.move);
  return pickRandom(topMoves);
}

export function getTuffDepth(state: GameState): number {
  if (state.movementMode === 'free') {
    return FREE_TUFF_DEPTH;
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

export function getTuffMove(state: GameState): Move {
  const scored = scoreRootMoves(state, getTuffDepth(state));
  if (scored.length === 0) {
    throw new Error('No legal moves available.');
  }

  let bestScore = -Infinity;
  for (let i = 0; i < scored.length; i++) {
    if (scored[i].score > bestScore) {
      bestScore = scored[i].score;
    }
  }

  const bestMoves = scored.filter((s) => s.score === bestScore).map((s) => s.move);
  return pickRandom(bestMoves);
}

export function getBotMove(state: GameState, difficulty: Difficulty): Move {
  switch (difficulty) {
    case 'Easy':
      return getEasyMove(state);
    case 'Medium':
      return getMediumMove(state);
    case 'Tuff':
      return getTuffMove(state);
  }
}

function classifyMoveGrade(chosenScore: number, bestScore: number): { grade: MoveGrade; points: number } {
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
  if (delta <= 2) {
    return { grade: 'Tuff', points: 3 };
  }
  if (delta <= 8) {
    return { grade: 'Solid', points: 2 };
  }
  return { grade: 'Sloppy', points: 1 };
}

export function evaluateMoveQuality(stateBeforeMove: GameState, chosenMove: Move): MoveEvaluation {
  const evalDepth =
    stateBeforeMove.movementMode === 'fifo'
      ? Math.min(getTuffDepth(stateBeforeMove), 10)
      : FREE_TUFF_DEPTH;
  const scored = scoreRootMoves(stateBeforeMove, evalDepth);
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

  const { grade, points } = classifyMoveGrade(chosenScore, bestScore);
  return {
    player: stateBeforeMove.currentTurn,
    move: chosenMove,
    grade,
    points,
    chosenScore,
    bestScore,
  };
}
