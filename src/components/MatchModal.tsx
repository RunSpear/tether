import { useEffect } from 'react';
import { getAccuracyPercent, getExactAccuracyPercent, resolveTiebreaker } from '../engine/rules';
import type { Difficulty, GameMode, GameState, Player, PlayerStats } from '../engine/types';

interface MatchModalProps {
  isOpen: boolean;
  gameState: GameState;
  mode: GameMode;
  difficulty: Difficulty;
  humanPlayer: Player;
  stats: Record<Player, PlayerStats>;
  onPlayAgain: () => void;
  onInspectBoard: () => void;
}

export function MatchModal({
  isOpen,
  gameState,
  mode,
  difficulty,
  humanPlayer,
  stats,
  onPlayAgain,
  onInspectBoard,
}: MatchModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onInspectBoard();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onInspectBoard]);

  if (!isOpen || gameState.status.state === 'playing') return null;

  const xLabel =
    mode === 'bot'
      ? humanPlayer === 'X'
        ? 'You (X)'
        : `Bot · ${difficulty} (X)`
      : mode === 'bot-vs-bot'
        ? `Bot · ${difficulty} (X)`
        : 'Player X';
  const oLabel =
    mode === 'bot'
      ? humanPlayer === 'O'
        ? 'You (O)'
        : `Bot · ${difficulty} (O)`
      : mode === 'bot-vs-bot'
        ? `Bot · ${difficulty} (O)`
        : 'Player O';

  let headline = '';
  let subline = '';
  let showExactAccuracy = false;

  if (gameState.status.state === 'won') {
    const winnerName = gameState.status.winner === 'X' ? xLabel : oLabel;
    headline = `${winnerName} Wins`;
    subline =
      gameState.status.reason === 'three-in-a-row'
        ? `Completed ${gameState.gridSize}-in-a-row.`
        : 'Opponent has zero legal moves remaining.';
  } else {
    const tiebreak = resolveTiebreaker(stats);
    if (tiebreak.reason === 'tiebreaker' && tiebreak.winner !== null) {
      const winnerName = tiebreak.winner === 'X' ? xLabel : oLabel;
      headline = `${winnerName} Wins Tiebreaker`;
      subline = 'Threefold Repetition Draw — resolved by higher Accuracy.';
      showExactAccuracy = getAccuracyPercent(stats.X) === getAccuracyPercent(stats.O);
    } else {
      headline = 'True Draw';
      subline = 'Threefold Repetition Draw with equal Accuracy.';
    }
  }

  const players: Array<{ player: Player; name: string }> = [
    { player: 'X', name: xLabel },
    { player: 'O', name: oLabel },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1B18]/35 dark:bg-black/60 p-4"
      onClick={onInspectBoard}
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#F7F6F2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] p-5 text-[#1C1B18] dark:text-[#F2F0EA]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-center pb-4 border-b border-[#D6D3C9] dark:border-[#36342F]">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096]">
            Match Complete · {gameState.moveCount} Moves
          </p>
          <h2 id="match-modal-title" className="font-editorial text-2xl font-semibold mt-1">
            {headline}
          </h2>
          <p className="text-xs sm:text-sm text-[#5C5A54] dark:text-[#A3A096] mt-1">{subline}</p>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {players.map(({ player, name }) => {
            const playerStats = stats[player];
            const accentBg =
              player === 'X'
                ? 'bg-[#B8432E] dark:bg-[#E67663]'
                : 'bg-[#1F5E6B] dark:bg-[#5AB2C2]';
            const accuracy = getAccuracyPercent(playerStats);
            const accuracyLabel = showExactAccuracy
              ? `${getExactAccuracyPercent(playerStats).toFixed(2)}%`
              : `${accuracy}%`;

            return (
              <div
                key={player}
                className="rounded-xl bg-[#ECEAE2] dark:bg-[#161614] border border-[#D6D3C9] dark:border-[#36342F] p-3 flex flex-col gap-2"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold text-[#F7F6F2] dark:text-[#161614] ${accentBg}`}
                  >
                    {player}
                  </span>
                  <span className="text-xs font-semibold truncate">{name}</span>
                </div>

                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-[#5C5A54] dark:text-[#A3A096]">Accuracy</span>
                  <span className="text-lg font-semibold tabular-nums">
                    {playerStats.movesEvaluated > 0 ? accuracyLabel : '—'}
                  </span>
                </div>
                <div className="flex items-baseline justify-between text-xs text-[#5C5A54] dark:text-[#A3A096] tabular-nums">
                  <span>Tactical Score</span>
                  <span className="font-medium text-[#1C1B18] dark:text-[#F2F0EA]">
                    {playerStats.points} / {playerStats.maxPoints} pts
                  </span>
                </div>
                <div className="pt-1.5 border-t border-[#D6D3C9] dark:border-[#36342F] grid grid-cols-2 gap-x-2 gap-y-1 text-[11px] text-[#5C5A54] dark:text-[#A3A096] tabular-nums">
                  <span>Tuff (+3): {playerStats.grades.Tuff}</span>
                  <span>Solid (+2): {playerStats.grades.Solid}</span>
                  <span>Sloppy (+1): {playerStats.grades.Sloppy}</span>
                  <span>Blunder (0): {playerStats.grades.Blunder}</span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={onPlayAgain}
            className="flex-1 min-h-[48px] rounded-xl bg-[#1C1B18] dark:bg-[#F2F0EA] text-[#F7F6F2] dark:text-[#161614] text-sm font-medium hover:opacity-90 active:scale-[0.99] transition-all duration-150 ease-out cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onInspectBoard}
            className="min-h-[48px] px-4 rounded-xl border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E]/70 text-sm font-medium text-[#1C1B18] dark:text-[#F2F0EA] transition-colors duration-150 ease-out cursor-pointer"
          >
            Inspect Board
          </button>
        </div>
      </div>
    </div>
  );
}
