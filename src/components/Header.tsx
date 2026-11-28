import type { Difficulty, GameMode, Phase } from '../engine/types';

interface HeaderProps {
  mode: GameMode;
  difficulty: Difficulty;
  swapMode: boolean;
  phase: Phase;
  onModeChange: (mode: GameMode) => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
  onToggleSwapMode: (enabled: boolean) => void;
  onReset: () => void;
  onOpenRules: () => void;
}

const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Medium', 'Tuff'];

export function Header({
  mode,
  difficulty,
  swapMode,
  phase,
  onModeChange,
  onDifficultyChange,
  onToggleSwapMode,
  onReset,
  onOpenRules,
}: HeaderProps) {
  return (
    <header className="w-full max-w-[420px] shrink-0 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-editorial text-2xl sm:text-[26px] font-semibold tracking-tight text-[#1C1B18] leading-none">
            Tether
          </h1>
          <span className="text-[11px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#ECEAE2] border border-[#D6D3C9] text-[#5C5A54]">
            {phase === 'placement' ? 'Place' : 'Slide'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[38px] px-3 rounded-lg border border-[#D6D3C9] bg-[#F7F6F2] hover:bg-[#ECEAE2] active:scale-[0.98] text-xs font-medium text-[#1C1B18] transition-all duration-150 ease-out cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onOpenRules}
            aria-label="How to play"
            title="Rules"
            className="min-w-[38px] min-h-[38px] rounded-lg border border-[#D6D3C9] bg-[#F7F6F2] hover:bg-[#ECEAE2] active:scale-[0.98] text-sm font-semibold text-[#1C1B18] flex items-center justify-center transition-all duration-150 ease-out cursor-pointer"
          >
            ?
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div
          role="group"
          aria-label="Game mode"
          className="inline-flex rounded-lg bg-[#ECEAE2] p-0.5 border border-[#D6D3C9]"
        >
          <button
            type="button"
            onClick={() => onModeChange('bot')}
            className={`px-2.5 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              mode === 'bot'
                ? 'bg-[#F7F6F2] text-[#1C1B18] border border-[#D6D3C9]'
                : 'text-[#5C5A54] hover:text-[#1C1B18] border border-transparent'
            }`}
          >
            vs Bot
          </button>
          <button
            type="button"
            onClick={() => onModeChange('human')}
            className={`px-2.5 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              mode === 'human'
                ? 'bg-[#F7F6F2] text-[#1C1B18] border border-[#D6D3C9]'
                : 'text-[#5C5A54] hover:text-[#1C1B18] border border-transparent'
            }`}
          >
            vs Human
          </button>
        </div>

        {mode === 'bot' && (
          <div
            role="group"
            aria-label="Bot difficulty"
            className="inline-flex rounded-lg bg-[#ECEAE2] p-0.5 border border-[#D6D3C9]"
          >
            {DIFFICULTIES.map((level) => (
              <button
                key={level}
                type="button"
                onClick={() => onDifficultyChange(level)}
                className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
                  difficulty === level
                    ? 'bg-[#F7F6F2] text-[#1C1B18] border border-[#D6D3C9]'
                    : 'text-[#5C5A54] hover:text-[#1C1B18] border border-transparent'
                }`}
              >
                {level}
              </button>
            ))}
          </div>
        )}

        <div
          role="group"
          aria-label="Game variant"
          className="inline-flex rounded-lg bg-[#ECEAE2] p-0.5 border border-[#D6D3C9]"
        >
          <button
            type="button"
            onClick={() => onToggleSwapMode(false)}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              !swapMode
                ? 'bg-[#F7F6F2] text-[#1C1B18] border border-[#D6D3C9]'
                : 'text-[#5C5A54] hover:text-[#1C1B18] border border-transparent'
            }`}
          >
            Classic
          </button>
          <button
            type="button"
            onClick={() => onToggleSwapMode(true)}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              swapMode
                ? 'bg-[#F7F6F2] text-[#1C1B18] border border-[#D6D3C9]'
                : 'text-[#5C5A54] hover:text-[#1C1B18] border border-transparent'
            }`}
          >
            Swap
          </button>
        </div>
      </div>
    </header>
  );
}
