import type { Difficulty, GameMode, GridSize, MovementMode, Phase, Player } from '../engine/types';

export type Theme = 'light' | 'dark';

interface HeaderProps {
  mode: GameMode;
  difficulty: Difficulty;
  gridSize: GridSize;
  movementMode: MovementMode;
  swapMode: boolean;
  humanPlayer: Player;
  phase: Phase;
  theme: Theme;
  isMuted: boolean;
  onModeChange: (mode: GameMode) => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
  onGridSizeChange: (gridSize: GridSize) => void;
  onMovementModeChange: (movementMode: MovementMode) => void;
  onToggleSwapMode: (enabled: boolean) => void;
  onHumanPlayerChange: (player: Player) => void;
  onReset: () => void;
  onOpenRules: () => void;
  onToggleTheme: () => void;
  onToggleMute: () => void;
}

const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Medium', 'Tuff'];

export function Header({
  mode,
  difficulty,
  gridSize,
  movementMode,
  swapMode,
  humanPlayer,
  phase,
  theme,
  isMuted,
  onModeChange,
  onDifficultyChange,
  onGridSizeChange,
  onMovementModeChange,
  onToggleSwapMode,
  onHumanPlayerChange,
  onReset,
  onOpenRules,
  onToggleTheme,
  onToggleMute,
}: HeaderProps) {
  return (
    <header className="w-full max-w-[420px] shrink-0 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-editorial text-2xl sm:text-[26px] font-semibold tracking-tight text-[#1C1B18] dark:text-[#F2F0EA] leading-none">
            Tether
          </h1>
          <span className="text-[11px] font-medium uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#ECEAE2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] text-[#5C5A54] dark:text-[#A3A096]">
            {phase === 'placement' ? 'Place' : 'Move'}
          </span>
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[36px] px-2.5 rounded-lg border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] active:scale-[0.98] text-xs font-medium text-[#1C1B18] dark:text-[#F2F0EA] transition-all duration-150 ease-out cursor-pointer"
          >
            Reset
          </button>
          <button
            type="button"
            data-audio-toggle="true"
            onClick={onToggleMute}
            aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={isMuted}
            title={isMuted ? 'Unmute audio' : 'Mute audio'}
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] active:scale-[0.98] text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] flex items-center justify-center transition-all duration-150 ease-out cursor-pointer"
          >
            {isMuted ? (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
              </svg>
            ) : (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] active:scale-[0.98] text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] flex items-center justify-center transition-all duration-150 ease-out cursor-pointer"
          >
            {theme === 'dark' ? (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
          <a
            href="https://github.com/RunSpear/tether"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View source on GitHub"
            title="GitHub"
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] active:scale-[0.98] text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] flex items-center justify-center transition-all duration-150 ease-out"
          >
            <svg
              className="w-4 h-4"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
              />
            </svg>
          </a>
          <button
            type="button"
            onClick={onOpenRules}
            aria-label="How to play"
            title="Rules"
            className="min-w-[36px] min-h-[36px] rounded-lg border border-[#D6D3C9] dark:border-[#36342F] bg-[#F7F6F2] dark:bg-[#161614] hover:bg-[#ECEAE2] dark:hover:bg-[#22211E] active:scale-[0.98] text-sm font-semibold text-[#1C1B18] dark:text-[#F2F0EA] flex items-center justify-center transition-all duration-150 ease-out cursor-pointer"
          >
            ?
          </button>
        </div>
      </div>

      {/* Control Row 1: Mode, Difficulty, Play as X/O */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div
          role="group"
          aria-label="Game mode"
          className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
        >
          <button
            type="button"
            onClick={() => onModeChange('bot')}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              mode === 'bot'
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            vs Bot
          </button>
          <button
            type="button"
            onClick={() => onModeChange('human')}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              mode === 'human'
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            vs Human
          </button>
          <button
            type="button"
            onClick={() => onModeChange('bot-vs-bot')}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              mode === 'bot-vs-bot'
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            Bot vs Bot
          </button>
        </div>

        {(mode === 'bot' || mode === 'bot-vs-bot') && (
          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Bot difficulty"
              className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
            >
              {DIFFICULTIES.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => onDifficultyChange(level)}
                  className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
                    difficulty === level
                      ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                      : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>

            {mode === 'bot' && (
              <div
                role="group"
                aria-label="Play as X or O"
                className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
              >
                {(['X', 'O'] as const).map((side) => {
                  const selected = humanPlayer === side;
                  const sideColor =
                    side === 'X'
                      ? 'text-[#B8432E] dark:text-[#E67663]'
                      : 'text-[#1F5E6B] dark:text-[#5AB2C2]';
                  return (
                    <button
                      key={side}
                      type="button"
                      onClick={() => onHumanPlayerChange(side)}
                      aria-label={side === 'X' ? 'Play as X (go first)' : 'Play as O (bot goes first)'}
                      title={side === 'X' ? 'Play as X (first)' : 'Play as O (second)'}
                      className={`px-2 py-1 rounded-md font-semibold transition-all duration-150 ease-out cursor-pointer ${
                        selected
                          ? `bg-[#F7F6F2] dark:bg-[#161614] ${sideColor} border border-[#D6D3C9] dark:border-[#36342F]`
                          : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
                      }`}
                    >
                      {side}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Control Row 2: Board Size (3x3 / 4x4), Movement Mode (Free / FIFO), Swap */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
        <div
          role="group"
          aria-label="Board size"
          className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
        >
          {([3, 4] as const).map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => onGridSizeChange(size)}
              className={`px-2 py-1 rounded-md font-medium tabular-nums transition-all duration-150 ease-out cursor-pointer ${
                gridSize === size
                  ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                  : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
              }`}
            >
              {size}×{size}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Movement mode"
          className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
        >
          <button
            type="button"
            onClick={() => onMovementModeChange('free')}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              movementMode === 'free'
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            Free
          </button>
          <button
            type="button"
            onClick={() => onMovementModeChange('fifo')}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              movementMode === 'fifo'
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            FIFO
          </button>
        </div>

        <div
          role="group"
          aria-label="Swap option"
          className="inline-flex rounded-lg bg-[#ECEAE2] dark:bg-[#22211E] p-0.5 border border-[#D6D3C9] dark:border-[#36342F]"
        >
          <button
            type="button"
            onClick={() => onToggleSwapMode(false)}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              !swapMode
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            Classic
          </button>
          <button
            type="button"
            onClick={() => onToggleSwapMode(true)}
            className={`px-2 py-1 rounded-md font-medium transition-all duration-150 ease-out cursor-pointer ${
              swapMode
                ? 'bg-[#F7F6F2] dark:bg-[#161614] text-[#1C1B18] dark:text-[#F2F0EA] border border-[#D6D3C9] dark:border-[#36342F]'
                : 'text-[#5C5A54] dark:text-[#A3A096] hover:text-[#1C1B18] dark:hover:text-[#F2F0EA] border border-transparent'
            }`}
          >
            Swap
          </button>
        </div>
      </div>
    </header>
  );
}
