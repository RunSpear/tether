import { getAccuracyPercent } from '../engine/rules';
import type { EngineStats, Phase, Player, PlayerStats } from '../engine/types';

interface PieceTrayProps {
  player: Player;
  label: string;
  unplacedCount: number;
  totalPieces?: number;
  isActive: boolean;
  isBot: boolean;
  isPaused?: boolean;
  swapMode: boolean;
  phase: Phase;
  hasSwap: boolean;
  isSwapArmed: boolean;
  canArmSwap: boolean;
  onToggleSwap: () => void;
  stats: PlayerStats;
  engineStats?: EngineStats | null;
}

function formatNodes(nodes: number): string {
  if (nodes < 1000) return `${nodes}`;
  if (nodes < 100_000) return `${(nodes / 1000).toFixed(1)}k`;
  if (nodes < 1_000_000) return `${Math.round(nodes / 1000)}k`;
  return `${(nodes / 1_000_000).toFixed(2)}M`;
}

function formatTelemetry(stats: EngineStats, player: Player): string {
  let evalLabel: string;
  if (stats.mateIn !== undefined) {
    const isAdvantage = player === 'X' ? stats.score > 0 : stats.score < 0;
    evalLabel = isAdvantage ? `Forced win in ${stats.mateIn}` : `Mate in ${stats.mateIn}`;
  } else {
    const scaled = stats.score / 50;
    const absStr = Math.abs(scaled).toFixed(1);
    evalLabel = absStr === '0.0' ? '0.0' : scaled > 0 ? `+${absStr}` : `-${absStr}`;
  }
  return `Depth ${stats.depth} · ${formatNodes(stats.nodes)} nodes · ${evalLabel}`;
}

export function PieceTray({
  player,
  label,
  unplacedCount,
  totalPieces = 3,
  isActive,
  isBot,
  isPaused = false,
  swapMode,
  phase,
  hasSwap,
  isSwapArmed,
  canArmSwap,
  onToggleSwap,
  stats,
  engineStats = null,
}: PieceTrayProps) {
  const isX = player === 'X';
  const accentText = isX
    ? 'text-[#B8432E] dark:text-[#E67663]'
    : 'text-[#1F5E6B] dark:text-[#5AB2C2]';
  const accentBg = isX
    ? 'bg-[#B8432E] dark:bg-[#E67663]'
    : 'bg-[#1F5E6B] dark:bg-[#5AB2C2]';
  const activeBorder = isActive
    ? isX
      ? 'border-[#B8432E]/70 dark:border-[#E67663]/75 bg-[#ECEAE2] dark:bg-[#22211E]'
      : 'border-[#1F5E6B]/70 dark:border-[#5AB2C2]/75 bg-[#ECEAE2] dark:bg-[#22211E]'
    : 'border-[#D6D3C9] dark:border-[#36342F] bg-[#ECEAE2]/55 dark:bg-[#22211E]/60';

  const accuracy = stats.movesEvaluated > 0 ? getAccuracyPercent(stats) : null;

  return (
    <div
      className={`w-full max-w-[420px] shrink-0 rounded-xl border px-3 py-2 transition-colors duration-150 ease-out flex items-center justify-between gap-2 ${activeBorder}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span
          aria-hidden="true"
          className={`w-5 h-5 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold text-[#F7F6F2] dark:text-[#161614] ${accentBg}`}
        >
          {player}
        </span>

        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs sm:text-sm font-semibold text-[#1C1B18] dark:text-[#F2F0EA] truncate">
              {label}
            </span>
            {isActive && (
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accentBg}`} aria-label="Active turn" />
            )}
          </div>
          {!isBot && accuracy !== null && (
            <span className="text-[11px] text-[#5C5A54] dark:text-[#A3A096] tabular-nums leading-tight">
              Accuracy {accuracy}%
            </span>
          )}
          {isBot && (
            <span
              className={`text-[10px] sm:text-[11px] text-[#5C5A54] dark:text-[#A3A096] leading-tight truncate ${
                engineStats && !(isActive && isPaused) ? 'font-mono tabular-nums' : ''
              }`}
            >
              {isActive && isPaused
                ? 'Paused'
                : engineStats
                  ? formatTelemetry(engineStats, player)
                  : isActive
                    ? 'Thinking...'
                    : 'Automated'}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <div
          className={`flex items-center ${totalPieces > 3 ? 'gap-1' : 'gap-1.5'}`}
          aria-label={`${unplacedCount} unplaced pieces`}
        >
          {Array.from({ length: totalPieces }, (_, slot) => {
            const filled = slot < unplacedCount;
            const sizeClass =
              totalPieces > 3 ? 'w-3.5 h-3.5 sm:w-4 sm:h-4' : 'w-4 h-4 sm:w-4.5 sm:h-4.5';
            return (
              <span
                key={slot}
                className={`${sizeClass} rounded-full transition-all duration-150 ease-out ${
                  filled
                    ? `${accentBg} scale-100`
                    : 'border border-dashed border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2]/60 dark:bg-[#161614]/60 scale-90'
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
                ? 'border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2]/60 dark:bg-[#161614]/60 text-[#5C5A54]/60 dark:text-[#A3A096]/55 cursor-not-allowed line-through'
                : phase === 'placement'
                  ? 'border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2]/70 dark:bg-[#161614]/70 text-[#5C5A54] dark:text-[#A3A096] cursor-not-allowed'
                  : isSwapArmed
                    ? `${accentBg} border-transparent text-[#F7F6F2] dark:text-[#161614] cursor-pointer`
                    : canArmSwap && !isBot
                      ? `border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] ${accentText} hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] cursor-pointer`
                      : 'border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2]/70 dark:bg-[#161614]/70 text-[#5C5A54] dark:text-[#A3A096] cursor-not-allowed'
            }`}
            title={
              !hasSwap
                ? 'Swap token already used'
                : phase === 'placement'
                  ? 'Swap unlocks in Phase 2'
                  : 'Trade positions with any opponent piece'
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
