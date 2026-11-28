import { findWinningLine, getOpponent, getPhase } from '../engine/rules';
import type { EngineStats, GameState, Move, SearchProgressCallback } from '../engine/types';

export const WIN_MASKS: readonly number[] = [
  // Rows
  0x000f,
  0x00f0,
  0x0f00,
  0xf000,
  // Columns
  0x1111,
  0x2222,
  0x4444,
  0x8888,
  // Main diagonals
  0x8421,
  0x1248,
];

export const INNER_CENTER_MASK = 0b0000_0110_0110_0000; // 0x0660: cells 5, 6, 9, 10

const WIN_BASE = 10000;
const FORCED_THRESHOLD = 5000;
const INF = 100000;

const MAX_PLY = 16;
const MAX_MOVES_PER_PLY = 64;
const NO_MOVE = -1;

const TT_EXACT = 0;
const TT_LOWER = 1;
const TT_UPPER = 2;

const SWAP_FLAG = 0x200;
const PLACE_FROM = 16;

interface TTEntry {
  depth: number;
  score: number;
  flag: number;
  bestMove: number;
}

interface SearchContext {
  tt: Map<number, TTEntry>;
  repMap: Map<number, number>;
  moveBuf: Int32Array;
  scoreBuf: Int32Array;
  killers0: Int32Array;
  killers1: Int32Array;
  nodes: number;
  deadline: number;
  timedOut: boolean;
}

const POPCOUNT8 = new Uint8Array(256);
for (let i = 1; i < 256; i++) {
  POPCOUNT8[i] = POPCOUNT8[i >> 1] + (i & 1);
}

function popcount16(n: number): number {
  return POPCOUNT8[n & 0xff] + POPCOUNT8[(n >>> 8) & 0xff];
}

function hasWin(mask: number): boolean {
  return (
    (mask & 0x000f) === 0x000f ||
    (mask & 0x00f0) === 0x00f0 ||
    (mask & 0x0f00) === 0x0f00 ||
    (mask & 0xf000) === 0xf000 ||
    (mask & 0x1111) === 0x1111 ||
    (mask & 0x2222) === 0x2222 ||
    (mask & 0x4444) === 0x4444 ||
    (mask & 0x8888) === 0x8888 ||
    (mask & 0x8421) === 0x8421 ||
    (mask & 0x1248) === 0x1248
  );
}

function packKey(xMask: number, oMask: number, flags: number): number {
  return (xMask * 65536 + oMask) * 8 + flags;
}

function encodeMove(from: number, to: number, isSwap: boolean): number {
  return (isSwap ? SWAP_FLAG : 0) | (from << 4) | to;
}

function decodeMove(code: number): Move {
  const to = code & 0x0f;
  const from = (code >>> 4) & 0x1f;
  if ((code & SWAP_FLAG) !== 0) {
    return { type: 'swap', from, to };
  }
  if (from === PLACE_FROM) {
    return { type: 'place', to };
  }
  return { type: 'slide', from, to };
}

function getOpponentThreatMask(oppMask: number, occupied: number): number {
  let threatMask = 0;
  for (let i = 0; i < 10; i++) {
    const winMask = WIN_MASKS[i];
    if ((occupied & winMask) !== winMask && popcount16(oppMask & winMask) === 3) {
      const missing = winMask & ~occupied;
      if (popcount16(missing) === 1) {
        threatMask |= missing;
      }
    }
  }
  return threatMask;
}

function evaluateBitboard(
  myMask: number,
  oppMask: number,
  myHasSwap: boolean,
  oppHasSwap: boolean,
  swapMode: boolean,
): number {
  let score = 0;

  for (let i = 0; i < 10; i++) {
    const winMask = WIN_MASKS[i];
    const myLine = myMask & winMask;
    const oppLine = oppMask & winMask;

    if (myLine !== 0 && oppLine === 0) {
      const cnt = popcount16(myLine);
      if (cnt === 3) {
        // Active-turn 3-in-a-row threat in Free Mode is lethal.
        score += 180;
      } else if (cnt === 2) {
        score += 18;
      } else {
        score += 3;
      }
    } else if (oppLine !== 0 && myLine === 0) {
      const cnt = popcount16(oppLine);
      if (cnt === 3) {
        score -= 120;
      } else if (cnt === 2) {
        score -= 18;
      } else {
        score -= 3;
      }
    }
  }

  score += (popcount16(myMask & INNER_CENTER_MASK) - popcount16(oppMask & INNER_CENTER_MASK)) * 5;

  if (swapMode) {
    if (myHasSwap) score += 12;
    if (oppHasSwap) score -= 12;
  }

  if (score > 4000) return 4000;
  if (score < -4000) return -4000;
  return score;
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

function generateOrderedMoves(
  ctx: SearchContext,
  ply: number,
  myMask: number,
  oppMask: number,
  myHasSwap: boolean,
  isPlacement: boolean,
  ttMove: number,
): number {
  const base = ply * MAX_MOVES_PER_PLY;
  const moveBuf = ctx.moveBuf;
  const scoreBuf = ctx.scoreBuf;
  const occupied = myMask | oppMask;
  const empty = (~occupied) & 0xffff;
  const oppThreatMask = getOpponentThreatMask(oppMask, occupied);
  const k0 = ctx.killers0[ply];
  const k1 = ctx.killers1[ply];
  let count = 0;

  if (isPlacement) {
    let e = empty;
    while (e !== 0) {
      const bit = e & -e;
      const to = 31 - Math.clz32(bit);
      e ^= bit;

      const code = encodeMove(PLACE_FROM, to, false);
      let priority = 100;
      if (code === ttMove) {
        priority = 10000;
      } else if ((oppThreatMask & bit) !== 0) {
        priority = 5000;
      } else if (code === k0) {
        priority = 3000;
      } else if (code === k1) {
        priority = 2500;
      } else if ((INNER_CENTER_MASK & bit) !== 0) {
        priority = 1000;
      }

      moveBuf[base + count] = code;
      scoreBuf[base + count] = priority;
      count++;
    }
    return count;
  }

  // Movement phase: slides from any owned bit to any empty bit.
  let m = myMask;
  while (m !== 0) {
    const fromBit = m & -m;
    const from = 31 - Math.clz32(fromBit);
    m ^= fromBit;

    let e = empty;
    while (e !== 0) {
      const toBit = e & -e;
      const to = 31 - Math.clz32(toBit);
      e ^= toBit;

      const code = encodeMove(from, to, false);
      let priority = 100;
      if (code === ttMove) {
        priority = 10000;
      } else if ((oppThreatMask & toBit) !== 0 && (oppThreatMask & fromBit) === 0) {
        priority = 5000;
      } else if (code === k0) {
        priority = 3000;
      } else if (code === k1) {
        priority = 2500;
      } else if ((INNER_CENTER_MASK & toBit) !== 0) {
        priority = 1000;
      }

      moveBuf[base + count] = code;
      scoreBuf[base + count] = priority;
      count++;
    }
  }

  // Swaps: trade any owned bit with any opponent bit, banned if either player forms 4-in-a-row.
  if (myHasSwap) {
    let sm = myMask;
    while (sm !== 0) {
      const fromBit = sm & -sm;
      const from = 31 - Math.clz32(fromBit);
      sm ^= fromBit;

      let om = oppMask;
      while (om !== 0) {
        const toBit = om & -om;
        const to = 31 - Math.clz32(toBit);
        om ^= toBit;

        const nextMy = (myMask ^ fromBit) | toBit;
        const nextOpp = (oppMask ^ toBit) | fromBit;
        if (hasWin(nextMy) || hasWin(nextOpp)) {
          continue;
        }

        const code = encodeMove(from, to, true);
        let priority = 20;
        if (code === ttMove) {
          priority = 10000;
        } else if (code === k0) {
          priority = 2900;
        } else if (code === k1) {
          priority = 2400;
        }
        moveBuf[base + count] = code;
        scoreBuf[base + count] = priority;
        count++;
      }
    }
  }

  return count;
}

function pickNextBestMove(ctx: SearchContext, base: number, startIdx: number, count: number): number {
  const moveBuf = ctx.moveBuf;
  const scoreBuf = ctx.scoreBuf;
  let bestIdx = startIdx;
  let bestScore = scoreBuf[base + startIdx];

  for (let i = startIdx + 1; i < count; i++) {
    const s = scoreBuf[base + i];
    if (s > bestScore) {
      bestScore = s;
      bestIdx = i;
    }
  }

  if (bestIdx !== startIdx) {
    const tmpM = moveBuf[base + startIdx];
    moveBuf[base + startIdx] = moveBuf[base + bestIdx];
    moveBuf[base + bestIdx] = tmpM;

    const tmpS = scoreBuf[base + startIdx];
    scoreBuf[base + startIdx] = scoreBuf[base + bestIdx];
    scoreBuf[base + bestIdx] = tmpS;
  }

  return moveBuf[base + startIdx];
}

function negamaxBitboard(
  ctx: SearchContext,
  xMask: number,
  oMask: number,
  turnIsX: boolean,
  xHasSwap: boolean,
  oHasSwap: boolean,
  swapMode: boolean,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  outResult: { score: number; pathDependent: boolean },
): void {
  ctx.nodes++;
  if ((ctx.nodes & 2047) === 0 && performance.now() >= ctx.deadline) {
    ctx.timedOut = true;
    outResult.score = 0;
    outResult.pathDependent = true;
    return;
  }

  const myMask = turnIsX ? xMask : oMask;
  const oppMask = turnIsX ? oMask : xMask;
  const myCount = popcount16(myMask);
  const oppCount = popcount16(oppMask);
  const isPlacement = myCount < 5 || oppCount < 5;
  const myHasSwap = swapMode && (turnIsX ? xHasSwap : oHasSwap);
  const oppHasSwap = swapMode && (turnIsX ? oHasSwap : xHasSwap);

  // Fast immediate-win check before generating/ordering full move list.
  if (isPlacement) {
    let e = (~(myMask | oppMask)) & 0xffff;
    while (e !== 0) {
      const bit = e & -e;
      e ^= bit;
      if (hasWin(myMask | bit)) {
        outResult.score = WIN_BASE - (ply + 1);
        outResult.pathDependent = false;
        return;
      }
    }
  } else {
    const empty = (~(myMask | oppMask)) & 0xffff;
    let m = myMask;
    while (m !== 0) {
      const fromBit = m & -m;
      m ^= fromBit;
      const baseMask = myMask ^ fromBit;
      let e = empty;
      while (e !== 0) {
        const toBit = e & -e;
        e ^= toBit;
        if (hasWin(baseMask | toBit)) {
          outResult.score = WIN_BASE - (ply + 1);
          outResult.pathDependent = false;
          return;
        }
      }
    }
  }

  if (depth <= 0) {
    outResult.score = evaluateBitboard(myMask, oppMask, myHasSwap, oppHasSwap, swapMode);
    outResult.pathDependent = false;
    return;
  }

  const flags = (turnIsX ? 4 : 0) | (xHasSwap ? 2 : 0) | (oHasSwap ? 1 : 0);
  const stateKey = packKey(xMask, oMask, flags);
  const hasPriorRep = (ctx.repMap.get(stateKey) ?? 0) > 0;

  let ttMove = NO_MOVE;
  const origAlpha = alpha;
  let curAlpha = alpha;
  let curBeta = beta;

  if (!hasPriorRep) {
    const cached = ctx.tt.get(stateKey);
    if (cached !== undefined) {
      ttMove = cached.bestMove;
      if (cached.depth >= depth) {
        const restored = fromTTScore(cached.score, ply);
        if (cached.flag === TT_EXACT) {
          outResult.score = restored;
          outResult.pathDependent = false;
          return;
        }
        if (cached.flag === TT_LOWER && restored > curAlpha) {
          curAlpha = restored;
        } else if (cached.flag === TT_UPPER && restored < curBeta) {
          curBeta = restored;
        }
        if (curAlpha >= curBeta) {
          outResult.score = restored;
          outResult.pathDependent = false;
          return;
        }
      }
    }
  }

  const count = generateOrderedMoves(ctx, ply, myMask, oppMask, myHasSwap, isPlacement, ttMove);
  if (count === 0) {
    outResult.score = -(WIN_BASE - ply);
    outResult.pathDependent = false;
    return;
  }

  const base = ply * MAX_MOVES_PER_PLY;
  let best = -INF;
  let bestMove = NO_MOVE;
  let pathDependent = hasPriorRep;
  const childResult = { score: 0, pathDependent: false };

  for (let i = 0; i < count; i++) {
    const code = pickNextBestMove(ctx, base, i, count);
    const to = code & 0x0f;
    const from = (code >>> 4) & 0x1f;
    const isSwap = (code & SWAP_FLAG) !== 0;

    let nextXMask = xMask;
    let nextOMask = oMask;
    let nextXSwap = xHasSwap;
    let nextOSwap = oHasSwap;

    if (isSwap) {
      const fromBit = 1 << from;
      const toBit = 1 << to;
      if (turnIsX) {
        nextXMask = (xMask ^ fromBit) | toBit;
        nextOMask = (oMask ^ toBit) | fromBit;
        nextXSwap = false;
      } else {
        nextOMask = (oMask ^ fromBit) | toBit;
        nextXMask = (xMask ^ toBit) | fromBit;
        nextOSwap = false;
      }
    } else if (from === PLACE_FROM) {
      const toBit = 1 << to;
      if (turnIsX) nextXMask = xMask | toBit;
      else nextOMask = oMask | toBit;
    } else {
      const deltaBit = (1 << from) | (1 << to);
      if (turnIsX) nextXMask = xMask ^ deltaBit;
      else nextOMask = oMask ^ deltaBit;
    }

    const nextFlags = (!turnIsX ? 4 : 0) | (nextXSwap ? 2 : 0) | (nextOSwap ? 1 : 0);
    const nextKey = packKey(nextXMask, nextOMask, nextFlags);
    const nextRep = (ctx.repMap.get(nextKey) ?? 0) + 1;

    let score: number;
    if (nextRep >= 3) {
      score = 0;
      pathDependent = true;
    } else {
      ctx.repMap.set(nextKey, nextRep);
      negamaxBitboard(
        ctx,
        nextXMask,
        nextOMask,
        !turnIsX,
        nextXSwap,
        nextOSwap,
        swapMode,
        depth - 1,
        -curBeta,
        -curAlpha,
        ply + 1,
        childResult,
      );
      if (nextRep === 1) {
        ctx.repMap.delete(nextKey);
      } else {
        ctx.repMap.set(nextKey, nextRep - 1);
      }
      if (ctx.timedOut) {
        outResult.score = 0;
        outResult.pathDependent = true;
        return;
      }
      score = -childResult.score;
      if (childResult.pathDependent) {
        pathDependent = true;
      }
    }

    if (score > best) {
      best = score;
      bestMove = code;
    }
    if (score > curAlpha) {
      curAlpha = score;
    }
    if (curAlpha >= curBeta) {
      if (code !== ctx.killers0[ply]) {
        ctx.killers1[ply] = ctx.killers0[ply];
        ctx.killers0[ply] = code;
      }
      break;
    }
  }

  if (!hasPriorRep && !pathDependent && !ctx.timedOut) {
    let flag = TT_EXACT;
    if (best <= origAlpha) {
      flag = TT_UPPER;
    } else if (best >= curBeta) {
      flag = TT_LOWER;
    }
    ctx.tt.set(stateKey, {
      depth,
      score: toTTScore(best, ply),
      flag,
      bestMove,
    });
  }

  outResult.score = best;
  outResult.pathDependent = pathDependent;
}

function buildNumericRepMap(state: GameState): Map<number, number> {
  const repMap = new Map<number, number>();
  const entries = Object.entries(state.repetitionCounts);

  for (let i = 0; i < entries.length; i++) {
    const [hash, count] = entries[i];
    if (count <= 0) continue;
    const parts = hash.split('|');
    if (parts.length < 4 || parts[0].length !== 16) continue;

    const boardStr = parts[0];
    let xMask = 0;
    let oMask = 0;
    for (let idx = 0; idx < 16; idx++) {
      const ch = boardStr[idx];
      if (ch === 'X') xMask |= 1 << idx;
      else if (ch === 'O') oMask |= 1 << idx;
    }
    const turnIsX = parts[1] === 'X';
    const xSwap = parts[2] === 'true';
    const oSwap = parts[3] === 'true';
    const flags = (turnIsX ? 4 : 0) | (xSwap ? 2 : 0) | (oSwap ? 1 : 0);
    repMap.set(packKey(xMask, oMask, flags), count);
  }

  return repMap;
}

function boardToBitmasks(state: GameState): { xMask: number; oMask: number } {
  let xMask = 0;
  let oMask = 0;
  for (let i = 0; i < 16; i++) {
    const cell = state.board[i];
    if (cell === 'X') xMask |= 1 << i;
    else if (cell === 'O') oMask |= 1 << i;
  }
  return { xMask, oMask };
}

function scoreBitboardRoot(
  ctx: SearchContext,
  xMask: number,
  oMask: number,
  turnIsX: boolean,
  xHasSwap: boolean,
  oHasSwap: boolean,
  swapMode: boolean,
  rootMoves: Int32Array,
  rootCount: number,
  depth: number,
  outScores: Int32Array,
  tieWindowMargin: number,
): boolean {
  const childResult = { score: 0, pathDependent: false };
  let bestSoFar = -INF;

  for (let i = 0; i < rootCount; i++) {
    ctx.nodes++;
    const code = rootMoves[i];
    const to = code & 0x0f;
    const from = (code >>> 4) & 0x1f;
    const isSwap = (code & SWAP_FLAG) !== 0;

    let nextXMask = xMask;
    let nextOMask = oMask;
    let nextXSwap = xHasSwap;
    let nextOSwap = oHasSwap;

    if (isSwap) {
      const fromBit = 1 << from;
      const toBit = 1 << to;
      if (turnIsX) {
        nextXMask = (xMask ^ fromBit) | toBit;
        nextOMask = (oMask ^ toBit) | fromBit;
        nextXSwap = false;
      } else {
        nextOMask = (oMask ^ fromBit) | toBit;
        nextXMask = (xMask ^ toBit) | fromBit;
        nextOSwap = false;
      }
    } else if (from === PLACE_FROM) {
      const toBit = 1 << to;
      if (turnIsX) nextXMask = xMask | toBit;
      else nextOMask = oMask | toBit;
    } else {
      const deltaBit = (1 << from) | (1 << to);
      if (turnIsX) nextXMask = xMask ^ deltaBit;
      else nextOMask = oMask ^ deltaBit;
    }

    const moverMask = turnIsX ? nextXMask : nextOMask;
    if (hasWin(moverMask)) {
      outScores[i] = WIN_BASE - 1;
      if (outScores[i] > bestSoFar) bestSoFar = outScores[i];
      continue;
    }

    const nextFlags = (!turnIsX ? 4 : 0) | (nextXSwap ? 2 : 0) | (nextOSwap ? 1 : 0);
    const nextKey = packKey(nextXMask, nextOMask, nextFlags);
    const nextRep = (ctx.repMap.get(nextKey) ?? 0) + 1;

    let score: number;
    if (nextRep >= 3) {
      score = 0;
    } else if (depth <= 1) {
      const childMyMask = !turnIsX ? nextXMask : nextOMask;
      const childOppMask = !turnIsX ? nextOMask : nextXMask;
      const childMySwap = swapMode && (!turnIsX ? nextXSwap : nextOSwap);
      const childOppSwap = swapMode && (!turnIsX ? nextOSwap : nextXSwap);
      score = -evaluateBitboard(childMyMask, childOppMask, childMySwap, childOppSwap, swapMode);
    } else {
      const childBeta = tieWindowMargin > 0 && i > 0 ? tieWindowMargin - bestSoFar : INF;
      ctx.repMap.set(nextKey, nextRep);
      negamaxBitboard(
        ctx,
        nextXMask,
        nextOMask,
        !turnIsX,
        nextXSwap,
        nextOSwap,
        swapMode,
        depth - 1,
        -INF,
        childBeta,
        1,
        childResult,
      );
      if (nextRep === 1) {
        ctx.repMap.delete(nextKey);
      } else {
        ctx.repMap.set(nextKey, nextRep - 1);
      }
      if (ctx.timedOut) {
        return false;
      }
      score = -childResult.score;
    }

    outScores[i] = score;
    if (score > bestSoFar) {
      bestSoFar = score;
    }
  }

  return true;
}

function findMaxRootScore(scores: Int32Array, count: number): number {
  let maxScore = -INF;
  for (let i = 0; i < count; i++) {
    if (scores[i] > maxScore) {
      maxScore = scores[i];
    }
  }
  return maxScore;
}

function buildBitboardStats(
  depth: number,
  nodes: number,
  moverScore: number,
  turnIsX: boolean,
): EngineStats {
  const normalizedScore = turnIsX ? moverScore : -moverScore;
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

export interface BitboardSearchResult {
  move: Move;
  depthCompleted: number;
  nodes: number;
  score: number;
  mateIn?: number;
}

export function getBitboard4x4MoveWithMeta(
  state: GameState,
  timeBudgetMs = 800,
  maxDepth = 10,
  randomizeTies = false,
  onProgress?: SearchProgressCallback,
): BitboardSearchResult {
  if (state.gridSize !== 4 || state.movementMode !== 'free') {
    throw new Error('Bitboard search only supports 4x4 Free mode.');
  }

  const { xMask, oMask } = boardToBitmasks(state);
  const turnIsX = state.currentTurn === 'X';
  const myMask = turnIsX ? xMask : oMask;
  const oppMask = turnIsX ? oMask : xMask;
  const isPlacement = getPhase(state) === 'placement';
  const myHasSwap = state.swapMode && (turnIsX ? state.xHasSwap : state.oHasSwap);

  const ctx: SearchContext = {
    tt: new Map<number, TTEntry>(),
    repMap: buildNumericRepMap(state),
    moveBuf: new Int32Array(MAX_PLY * MAX_MOVES_PER_PLY),
    scoreBuf: new Int32Array(MAX_PLY * MAX_MOVES_PER_PLY),
    killers0: new Int32Array(MAX_PLY).fill(NO_MOVE),
    killers1: new Int32Array(MAX_PLY).fill(NO_MOVE),
    nodes: 0,
    deadline: Infinity,
    timedOut: false,
  };

  const rootCount = generateOrderedMoves(ctx, 0, myMask, oppMask, myHasSwap, isPlacement, NO_MOVE);
  if (rootCount === 0) {
    throw new Error('No legal moves available.');
  }

  const rootMoves = new Int32Array(rootCount);
  for (let i = 0; i < rootCount; i++) {
    rootMoves[i] = pickNextBestMove(ctx, 0, i, rootCount);
  }

  const bestScores = new Int32Array(rootCount);
  const nextScores = new Int32Array(rootCount);

  // Depth 1 always completes without timeout so a valid move is guaranteed.
  scoreBitboardRoot(
    ctx,
    xMask,
    oMask,
    turnIsX,
    state.xHasSwap,
    state.oHasSwap,
    state.swapMode,
    rootMoves,
    rootCount,
    1,
    bestScores,
    0,
  );
  let depthCompleted = 1;
  let currentBest = findMaxRootScore(bestScores, rootCount);
  onProgress?.(buildBitboardStats(depthCompleted, ctx.nodes, currentBest, turnIsX));

  const deadline = performance.now() + timeBudgetMs;
  ctx.deadline = deadline;
  const tieWindowMargin = !randomizeTies ? 1 : state.moveCount <= 1 ? 0 : 3;

  for (let depth = 2; depth <= maxDepth; depth++) {
    if (performance.now() >= deadline) {
      break;
    }

    if (currentBest >= FORCED_THRESHOLD) {
      break;
    }

    // Sort root moves descending by previous iteration's scores for PV ordering.
    for (let i = 0; i < rootCount - 1; i++) {
      let maxIdx = i;
      let maxScore = bestScores[i];
      for (let j = i + 1; j < rootCount; j++) {
        if (bestScores[j] > maxScore) {
          maxScore = bestScores[j];
          maxIdx = j;
        }
      }
      if (maxIdx !== i) {
        const tmpM = rootMoves[i];
        rootMoves[i] = rootMoves[maxIdx];
        rootMoves[maxIdx] = tmpM;

        const tmpS = bestScores[i];
        bestScores[i] = bestScores[maxIdx];
        bestScores[maxIdx] = tmpS;
      }
    }

    ctx.timedOut = false;
    const completed = scoreBitboardRoot(
      ctx,
      xMask,
      oMask,
      turnIsX,
      state.xHasSwap,
      state.oHasSwap,
      state.swapMode,
      rootMoves,
      rootCount,
      depth,
      nextScores,
      tieWindowMargin,
    );

    if (!completed) {
      break;
    }

    for (let i = 0; i < rootCount; i++) {
      bestScores[i] = nextScores[i];
    }
    depthCompleted = depth;
    currentBest = findMaxRootScore(bestScores, rootCount);
    onProgress?.(buildBitboardStats(depthCompleted, ctx.nodes, currentBest, turnIsX));
  }

  const topScore = currentBest;

  let chosenCode = rootMoves[0];

  if (!randomizeTies || topScore >= FORCED_THRESHOLD) {
    let tiedCount = 0;
    for (let i = 0; i < rootCount; i++) {
      if (bestScores[i] === topScore) tiedCount++;
    }
    let pickIdx = Math.floor(Math.random() * tiedCount);
    for (let i = 0; i < rootCount; i++) {
      if (bestScores[i] === topScore) {
        if (pickIdx === 0) {
          chosenCode = rootMoves[i];
          break;
        }
        pickIdx--;
      }
    }
  } else if (state.moveCount <= 1) {
    // Opening jitter (plies 0-1): pick randomly among the top 3 safe legal moves.
    const candidates: Array<{ code: number; score: number }> = [];
    for (let i = 0; i < rootCount; i++) {
      if (topScore <= -FORCED_THRESHOLD || bestScores[i] > -FORCED_THRESHOLD) {
        candidates.push({ code: rootMoves[i], score: bestScores[i] });
      }
    }
    // Shuffle before sorting so equal-scored top moves vary fairly.
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    candidates.sort((a, b) => b.score - a.score);
    const limit = Math.min(3, candidates.length);
    chosenCode = candidates[Math.floor(Math.random() * limit)].code;
  } else {
    // Midgame tie-breaking: randomly pick among safe moves within +-2 points of topScore.
    const candidates: number[] = [];
    for (let i = 0; i < rootCount; i++) {
      const s = bestScores[i];
      if (
        (topScore <= -FORCED_THRESHOLD || s > -FORCED_THRESHOLD) &&
        topScore - s <= 2
      ) {
        candidates.push(rootMoves[i]);
      }
    }
    chosenCode = candidates[Math.floor(Math.random() * candidates.length)];
  }

  const move = decodeMove(chosenCode);
  // Sanity fallback: if a winning line exists directly for opponent on a swap, guard cleanly.
  if (move.type === 'swap') {
    const testBoard = state.board.slice();
    const opp = getOpponent(state.currentTurn);
    testBoard[move.from] = opp;
    testBoard[move.to] = state.currentTurn;
    if (
      findWinningLine(testBoard, state.currentTurn, 4) !== null ||
      findWinningLine(testBoard, opp, 4) !== null
    ) {
      throw new Error('Bitboard generated an illegal winning swap.');
    }
  }

  const finalStats = buildBitboardStats(depthCompleted, ctx.nodes, topScore, turnIsX);
  return {
    move,
    depthCompleted,
    nodes: ctx.nodes,
    score: finalStats.score,
    mateIn: finalStats.mateIn,
  };
}

export function getBitboard4x4Move(state: GameState, randomizeTies = false): Move {
  return getBitboard4x4MoveWithMeta(state, 800, 10, randomizeTies).move;
}
