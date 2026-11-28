import { getAccuracyPercent } from '../engine/rules';
import type { Phase, Player, PlayerStats } from '../engine/types';

interface PieceTrayProps {
  player: Player;
  label: string;
  unplacedCount: number;
  isActive: boolean;
  isBot: boolean;
  swapMode: boolean;
  phase: Phase;
  hasSwap: boolean;
  isSwapArmed: boolean;
  canArmSwap: boolean;
  onToggleSwap: () => void;
  stats: PlayerStats;
}

export function PieceTray({
  player,
  label,
  unplacedCount,
  isActive,
  isBot,
  swapMode,
  phase,
  hasSwap,
  isSwapArmed,
  canArmSwap,
  onToggleSwap,
  stats,
}: PieceTrayProps) {
  const isX = player === 'X';
  const accentText = isX ? 'text-[#B8432E]' : 'text-[#1F5E6B]';
  const accentBg = isX ? 'bg-[#B8432E]' : 'bg-[#1F5E6B]';
  const activeBorder = isActive
    ? isX
      ? 'border-[#B8432E]/70 bg-[#ECEAE2]'
      : 'border-[#1F5E6B]/70 bg-[#ECEAE2]'
    : 'border-[#D6D3C9] bg-[#ECEAE2]/55';

  const accuracy = stats.movesEvaluated > 0 ? getAccuracyPercent(stats) : null;

  return (
    <div
      className={`w-full max-w-[420px] shrink-0 rounded-xl border px-3 py-2 transition-colors duration-150 ease-out flex items-center justify-between gap-2 ${activeBorder}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          aria-hidden="true"
          className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold text-[#F7F6F2] ${accentBg}`}
        >
          {player}
        </span>

        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs sm:text-sm font-semibold text-[#1C1B18] truncate">
              {label}
            </span>
            {isActive && (
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accentBg}`} aria-label="Active turn" />
            )}
          </div>
          {!isBot && accuracy !== null && (
            <span className="text-[11px] text-[#5C5A54] tabular-nums leading-tight">
              Accuracy {accuracy}%
            </span>
          )}
          {isBot && (
            <span className="text-[11px] text-[#5C5A54] leading-tight">
              {isActive ? 'Thinking...' : 'Automated'}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="flex items-center gap-1.5"
          aria-label={`${unplacedCount} unplaced pieces`}
        >
          {[0, 1, 2].map((slot) => {
            const filled = slot < unplacedCount;
            return (
              <span
                key={slot}
                className={`w-4 h-4 sm:w-4.5 sm:h-4.5 rounded-full transition-all duration-150 ease-out ${
                  filled
                    ? `${accentBg} scale-100`
                    : 'border border-dashed border-[#D6D3C9] bg-[#F7F6F2]/60 scale-90'
                }`}
              />
            );
          })}
        </div>

        {swapMode && (
          <button
            type="button"
            disabled={!canArmSwap || isBot}
            onClick={onToggleSwap}
            aria-pressed={isSwapArmed}
            className={`min-h-[34px] px-2.5 rounded-full text-[11px] font-medium border transition-all duration-150 ease-out flex items-center gap-1 ${
              !hasSwap
                ? 'border-[#D6D3C9] bg-[#F7F6F2]/60 text-[#5C5A54]/60 cursor-not-allowed line-through'
                : phase === 'placement'
                  ? 'border-[#D6D3C9] bg-[#F7F6F2]/70 text-[#5C5A54] cursor-not-allowed'
                  : isSwapArmed
                    ? `${accentBg} border-transparent text-[#F7F6F2] cursor-pointer`
                    : canArmSwap && !isBot
                      ? `border-[#D6D3C9] bg-[#F7F6F2] ${accentText} hover:bg-[#ECEAE2] cursor-pointer`
                      : 'border-[#D6D3C9] bg-[#F7F6F2]/70 text-[#5C5A54] cursor-not-allowed'
            }`}
            title={
              !hasSwap
                ? 'Swap token already used'
                : phase === 'placement'
                  ? 'Swap unlocks in Phase 2'
                  : 'Trade positions with an adjacent opponent piece'
            }
          >
            <svg
              className="w-3 h-3 shrink-0"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 5.5h10M10.5 3 13 5.5 10.5 8" />
              <path d="M13 10.5H3M5.5 8 3 10.5 5.5 13" />
            </svg>
            <span>
              {!hasSwap ? 'Used' : isSwapArmed ? 'Swap On' : phase === 'placement' ? 'Swap · P2' : 'Swap'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
