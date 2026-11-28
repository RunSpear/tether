import {
  ADJACENCY,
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
  Player,
} from '../engine/types';

interface SearchNode {
  board: Board;
  currentTurn: Player;
  xPiecesToPlace: number;
  oPiecesToPlace: number;
  moveCount: number;
  swapMode: boolean;
  xHasSwap: boolean;
  oHasSwap: boolean;
}

const WIN_BASE = 100;
const FORCED_THRESHOLD = 50;

function toSearchNode(state: GameState): SearchNode {
  return {
    board: state.board.slice(),
    currentTurn: state.currentTurn,
    xPiecesToPlace: state.xPiecesToPlace,
    oPiecesToPlace: state.oPiecesToPlace,
    moveCount: state.moveCount,
    swapMode: state.swapMode,
    xHasSwap: state.xHasSwap,
    oHasSwap: state.oHasSwap,
  };
}

function generateSearchMoves(node: SearchNode): Move[] {
  const moves: Move[] = [];
  const { board, currentTurn, moveCount } = node;

  if (node.xPiecesToPlace > 0 || node.oPiecesToPlace > 0) {
    for (let i = 0; i < 9; i++) {
      if (board[i] === null) {
        if (moveCount === 0 && i === 4) continue;
        moves.push({ type: 'place', to: i });
      }
    }
    return moves;
  }

  for (let from = 0; from < 9; from++) {
    if (board[from] !== currentTurn) continue;
    const neighbors = ADJACENCY[from];
    for (let j = 0; j < neighbors.length; j++) {
      const to = neighbors[j];
      if (board[to] === null) {
        moves.push({ type: 'slide', from, to });
      }
    }
  }

  const hasSwap = node.swapMode && (currentTurn === 'X' ? node.xHasSwap : node.oHasSwap);
  if (hasSwap) {
    for (let from = 0; from < 9; from++) {
      if (board[from] !== currentTurn) continue;
      const neighbors = ADJACENCY[from];
      for (let j = 0; j < neighbors.length; j++) {
        const to = neighbors[j];
        if (isLegalSwap(board, currentTurn, from, to)) {
          moves.push({ type: 'swap', from, to });
        }
      }
    }
  }

  return moves;
}

function applySearchMove(node: SearchNode, move: Move): SearchNode {
  const nextBoard = node.board.slice();
  const mover = node.currentTurn;
  const opponent = getOpponent(mover);
  let nextXPieces = node.xPiecesToPlace;
  let nextOPieces = node.oPiecesToPlace;
  let nextXHasSwap = node.xHasSwap;
  let nextOHasSwap = node.oHasSwap;

  if (move.type === 'place') {
    nextBoard[move.to] = mover;
    if (mover === 'X') nextXPieces -= 1;
    else nextOPieces -= 1;
  } else if (move.type === 'slide') {
    nextBoard[move.from] = null;
    nextBoard[move.to] = mover;
  } else {
    nextBoard[move.from] = opponent;
    nextBoard[move.to] = mover;
    if (mover === 'X') nextXHasSwap = false;
    else nextOHasSwap = false;
  }

  return {
    board: nextBoard,
    currentTurn: opponent,
    xPiecesToPlace: nextXPieces,
    oPiecesToPlace: nextOPieces,
    moveCount: node.moveCount + 1,
    swapMode: node.swapMode,
    xHasSwap: nextXHasSwap,
    oHasSwap: nextOHasSwap,
  };
}

function isReachableThreat(board: Board, player: Player, emptyCell: number, isPlacement: boolean): boolean {
  if (isPlacement) return true;
  const neighbors = ADJACENCY[emptyCell];
  for (let i = 0; i < neighbors.length; i++) {
    if (board[neighbors[i]] === player) {
      return true;
    }
  }
  return false;
}

function evaluateStatic(node: SearchNode): number {
  const me = node.currentTurn;
  const opp = getOpponent(me);
  const { board } = node;
  const isPlacement = node.xPiecesToPlace > 0 || node.oPiecesToPlace > 0;
  let score = 0;

  // Center control is the strongest positional anchor in Tapatan topology.
  if (board[4] === me) score += 12;
  else if (board[4] === opp) score -= 12;

  // Corner control.
  const corners = [0, 2, 6, 8];
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    if (board[c] === me) score += 2;
    else if (board[c] === opp) score -= 2;
  }

  // 2-in-a-row threats.
  for (let i = 0; i < WIN_LINES.length; i++) {
    const [a, b, c] = WIN_LINES[i];
    let meCount = 0;
    let oppCount = 0;
    let emptyIdx = -1;

    const cells = [a, b, c];
    for (let k = 0; k < 3; k++) {
      const idx = cells[k];
      if (board[idx] === me) meCount++;
      else if (board[idx] === opp) oppCount++;
      else emptyIdx = idx;
    }

    if (meCount === 2 && oppCount === 0 && emptyIdx !== -1) {
      score += isReachableThreat(board, me, emptyIdx, isPlacement) ? 14 : 4;
    } else if (oppCount === 2 && meCount === 0 && emptyIdx !== -1) {
      score -= isReachableThreat(board, opp, emptyIdx, isPlacement) ? 11 : 4;
    }
  }

  // Phase 2 mobility advantage.
  if (!isPlacement) {
    let mySlides = 0;
    let oppSlides = 0;
    for (let from = 0; from < 9; from++) {
      const owner = board[from];
      if (owner === null) continue;
      const neighbors = ADJACENCY[from];
      let open = 0;
      for (let j = 0; j < neighbors.length; j++) {
        if (board[neighbors[j]] === null) open++;
      }
      if (owner === me) mySlides += open;
      else oppSlides += open;
    }
    score += Math.round((mySlides - oppSlides) * 1.5);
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

function negamax(
  node: SearchNode,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  repMap: Map<string, number>,
  useCycleDetection = true,
): number {
  const legalMoves = generateSearchMoves(node);
  if (legalMoves.length === 0) {
    // Current side to move has zero legal moves and loses immediately.
    return -(WIN_BASE - ply);
  }

  const mover = node.currentTurn;

  // Fast check for immediate 1-move wins before exploring deeper subtrees.
  for (let i = 0; i < legalMoves.length; i++) {
    const move = legalMoves[i];
    const next = applySearchMove(node, move);
    if (findWinningLine(next.board, mover) !== null) {
      return WIN_BASE - (ply + 1);
    }
  }

  if (depth <= 0) {
    return evaluateStatic(node);
  }

  const ordered = orderMoves(node, legalMoves);
  let best = -Infinity;
  let curAlpha = alpha;

  for (let i = 0; i < ordered.length; i++) {
    const next = applySearchMove(node, ordered[i]);

    // Check if opponent is left with zero legal moves.
    const oppMoves = generateSearchMoves(next);
    if (oppMoves.length === 0) {
      return WIN_BASE - (ply + 1);
    }

    let score: number;
    if (useCycleDetection) {
      const hash = getStateHash(next.board, next.currentTurn, next.xHasSwap, next.oHasSwap);
      const nextCount = (repMap.get(hash) ?? 0) + 1;

      if (nextCount >= 3) {
        // Threefold repetition draw.
        score = 0;
      } else {
        repMap.set(hash, nextCount);
        score = -negamax(next, depth - 1, -beta, -curAlpha, ply + 1, repMap, true);
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
      }
    } else {
      score = -negamax(next, depth - 1, -beta, -curAlpha, ply + 1, repMap, false);
    }

    if (score > best) {
      best = score;
    }
    if (score > curAlpha) {
      curAlpha = score;
    }
    if (curAlpha >= beta) {
      break;
    }
  }

  return best;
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
      const hash = getStateHash(next.board, next.currentTurn, next.xHasSwap, next.oHasSwap);
      const nextCount = (repMap.get(hash) ?? 0) + 1;

      if (nextCount >= 3) {
        score = 0;
      } else if (depth <= 1) {
        score = -evaluateStatic(next);
      } else {
        repMap.set(hash, nextCount);
        score = -negamax(next, depth - 1, -1000, 1000, 1, repMap, true);
        if (nextCount === 1) {
          repMap.delete(hash);
        } else {
          repMap.set(hash, nextCount - 1);
        }
      }
    } else if (depth <= 1) {
      score = -evaluateStatic(next);
    } else {
      score = -negamax(next, depth - 1, -1000, 1000, 1, repMap, false);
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

function getTuffDepth(state: GameState): number {
  if (getPhase(state) === 'placement') {
    return 6;
  }
  const hasAnySwap = state.swapMode && (state.xHasSwap || state.oHasSwap);
  return hasAnySwap ? 7 : 8;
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
  const scored = scoreRootMoves(stateBeforeMove, 6);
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
