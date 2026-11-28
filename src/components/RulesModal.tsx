import { useEffect } from 'react';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RulesModal({ isOpen, onClose }: RulesModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1B18]/35 dark:bg-black/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rules-modal-title"
    >
      <div
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto rounded-2xl bg-[#F7F6F2] dark:bg-[#22211E] border border-[#D6D3C9] dark:border-[#36342F] p-5 text-[#1C1B18] dark:text-[#F2F0EA]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#D6D3C9] dark:border-[#36342F]">
          <h2 id="rules-modal-title" className="font-editorial text-xl font-semibold">
            How to Play Tether
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rules"
            className="min-w-[40px] min-h-[40px] rounded-lg border border-[#D6D3C9] dark:border-[#36342F] hover:bg-[#ECEAE2] dark:hover:bg-[#161614] text-sm font-semibold flex items-center justify-center cursor-pointer transition-colors duration-150 ease-out"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-3.5 text-sm leading-relaxed text-[#1C1B18] dark:text-[#F2F0EA]">
          <section>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096] mb-1">
              1. Placement (Phase 1)
            </h3>
            <p>
              Each player has 3 pieces and takes turns placing one on any empty node.{' '}
              <strong>Round 1 Restriction:</strong> Neither player may place on the center square on
              their first turn. Forming 3-in-a-row wins immediately.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096] mb-1">
              2. Movement: Free vs. FIFO (Phase 2)
            </h3>
            <p>
              Once all 6 pieces are placed, move to <strong>any empty square</strong> on the board
              to form 3-in-a-row:
            </p>
            <ul className="mt-1.5 list-disc pl-4 space-y-1">
              <li>
                <strong>Free:</strong> Move any of your 3 pieces to any empty square.
              </li>
              <li>
                <strong>FIFO:</strong> You may only move your <strong>oldest piece</strong>{' '}
                (marked with a dashed ring), which then becomes your newest piece.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096] mb-1">
              3. Swap Mode (Optional)
            </h3>
            <p>
              When Swap Mode is active, each player receives <strong>1 Swap Token</strong> usable
              only in Phase 2. Toggle Swap on, select any of your pieces, and tap any opponent
              piece to trade places (preserving piece age in FIFO). <strong>Illegal Swap:</strong>{' '}
              Swaps cannot directly win the game for either player.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096] mb-1">
              4. Board Sizes (3×3 vs. 4×4)
            </h3>
            <p>
              <strong>3×3 (Default):</strong> 3 pieces each, 3-in-a-row to win, center square
              locked on Round 1. <strong>4×4:</strong> 5 pieces each, 4-in-a-row to win, and all 4
              inner center squares locked during Round 1.
            </p>
          </section>

          <section>
            <h3 className="font-semibold text-xs uppercase tracking-wider text-[#5C5A54] dark:text-[#A3A096] mb-1">
              5. 3× Repetition &amp; Tactical Tiebreaker
            </h3>
            <p>
              Repeating the exact same board state, turn, and swap tokens three times triggers a{' '}
              <strong>Threefold Repetition Draw</strong>. Every human move is quietly graded against
              optimal play (<strong>Tuff +3</strong>, <strong>Solid +2</strong>,{' '}
              <strong>Sloppy +1</strong>, <strong>Blunder 0</strong>). On a repetition draw, the
              higher Tactical Score wins the tiebreaker.
            </p>
          </section>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full min-h-[48px] rounded-xl bg-[#1C1B18] dark:bg-[#F2F0EA] text-[#F7F6F2] dark:text-[#161614] text-sm font-medium hover:opacity-90 transition-opacity duration-150 ease-out cursor-pointer"
        >
          Back to Board
        </button>
      </div>
    </div>
  );
}
