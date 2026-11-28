import type { Difficulty, EngineStats, GameState, Move, MoveEvaluation } from '../engine/types';
import { getBitboard4x4MoveWithMeta } from './bitboard4x4';
import { evaluateMoveQuality, getBotMoveWithMeta } from './minimax';

export type WorkerRequest =
  | {
      type: 'bot-move';
      requestId: number;
      state: GameState;
      difficulty: Difficulty;
      randomizeTies?: boolean;
    }
  | {
      type: 'evaluate-move';
      requestId: number;
      stateBeforeMove: GameState;
      chosenMove: Move;
    };

export type WorkerResponse =
  | {
      type: 'progress';
      requestId: number;
      depth: number;
      nodes: number;
      score: number;
      mateIn?: number;
    }
  | {
      type: 'result';
      requestId: number;
      move: Move;
      depth: number;
      nodes: number;
      score: number;
      mateIn?: number;
    }
  | {
      type: 'evaluate-move-result';
      requestId: number;
      evaluation: MoveEvaluation;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const payload = event.data;

  try {
    if (payload.type === 'bot-move') {
      const { requestId, state, difficulty, randomizeTies } = payload;
      const jitter = Boolean(randomizeTies);
      const onProgress = (stats: EngineStats) => {
        const progressMsg: WorkerResponse = {
          type: 'progress',
          requestId,
          depth: stats.depth,
          nodes: stats.nodes,
          score: stats.score,
          mateIn: stats.mateIn,
        };
        self.postMessage(progressMsg);
      };

      if (difficulty === 'Tuff' && state.gridSize === 4 && state.movementMode === 'free') {
        const result = getBitboard4x4MoveWithMeta(state, 800, 10, jitter, onProgress);
        const response: WorkerResponse = {
          type: 'result',
          requestId,
          move: result.move,
          depth: result.depthCompleted,
          nodes: result.nodes,
          score: result.score,
          mateIn: result.mateIn,
        };
        self.postMessage(response);
        return;
      }

      const result = getBotMoveWithMeta(state, difficulty, jitter, onProgress);
      const response: WorkerResponse = {
        type: 'result',
        requestId,
        move: result.move,
        depth: result.stats.depth,
        nodes: result.stats.nodes,
        score: result.stats.score,
        mateIn: result.stats.mateIn,
      };
      self.postMessage(response);
      return;
    }

    if (payload.type === 'evaluate-move') {
      const { requestId, stateBeforeMove, chosenMove } = payload;
      const evaluation = evaluateMoveQuality(stateBeforeMove, chosenMove);
      const response: WorkerResponse = {
        type: 'evaluate-move-result',
        requestId,
        evaluation,
      };
      self.postMessage(response);
    }
  } catch (err) {
    const response: WorkerResponse = {
      type: 'error',
      requestId: payload.requestId,
      message: err instanceof Error ? err.message : 'Worker execution failed.',
    };
    self.postMessage(response);
  }
};
