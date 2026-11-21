import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import StrategyPanel from "./StrategyPanel";

/**
 * The full Game Plan, opened on demand as a focused window from the Next Best Action
 * island, so the plan follows the owner across every page instead of sitting as a big
 * always-open block on the cockpit. Controlled by `open`; Esc / backdrop / ✕ closes it.
 */
export function GamePlanDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const reduce = useReducedMotion();
  const [location] = useLocation();
  const openLoc = useRef<string | null>(null);
  const wasOpen = useRef(false);

  // Actions inside the plan (Start a play, Redo setup) navigate to other pages. Since
  // this overlay is owned by the top-bar island, it would otherwise stay open on top of
  // the new page, so close it whenever the route changes after it was opened.
  useEffect(() => {
    if (open && !wasOpen.current) openLoc.current = location;
    wasOpen.current = open;
  }, [open, location]);
  useEffect(() => {
    if (open && openLoc.current !== null && location !== openLoc.current) onClose();
  }, [location, open, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-sm"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <div className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-4 pointer-events-none">
            <motion.div
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 14 }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 14 }}
              transition={{ type: "spring", bounce: 0.08, duration: 0.32 }}
              className="pointer-events-auto relative my-6 w-full max-w-3xl rounded-2xl border border-border bg-card shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Game plan"
            >
              <div className="flex items-center gap-2 px-4 pt-4 pb-1">
                <span className="text-sm font-semibold text-muted-foreground">Game plan</span>
                <button
                  onClick={onClose}
                  aria-label="Close"
                  className="ml-auto flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-[82vh] overflow-y-auto px-2 pb-4">
                <StrategyPanel bare />
              </div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}
