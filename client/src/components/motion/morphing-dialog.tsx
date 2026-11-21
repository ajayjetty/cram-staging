import {
  createContext, useContext, useState, useId, useRef, useEffect, useCallback,
  type ReactNode, type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, MotionConfig, useReducedMotion, type Transition } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

// A morphing dialog: a trigger element that grows into a centered panel via a shared
// `layoutId` (framer-motion animates the box from the trigger's bounds to the panel's).
// Ported from motion-primitives to our installed `framer-motion` + `cn`, with the
// external hooks inlined. Reduced-motion falls back to a plain fade (no morph).

type Ctx = {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  uniqueId: string;
  reduce: boolean;
};
const DialogCtx = createContext<Ctx | null>(null);
function useDialog() {
  const c = useContext(DialogCtx);
  if (!c) throw new Error("MorphingDialog parts must be used inside <MorphingDialog>");
  return c;
}

const DEFAULT_TRANSITION: Transition = { type: "spring", bounce: 0.05, duration: 0.3 };

export function MorphingDialog({ children, transition = DEFAULT_TRANSITION, defaultOpen = false }: { children: ReactNode; transition?: Transition; defaultOpen?: boolean }) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const uniqueId = useId();
  const reduce = !!useReducedMotion();
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  return (
    <DialogCtx.Provider value={{ isOpen, open, close, uniqueId, reduce }}>
      <MotionConfig transition={transition}>{children}</MotionConfig>
    </DialogCtx.Provider>
  );
}

export function MorphingDialogTrigger({ children, className, style, onClick }: { children: ReactNode; className?: string; style?: CSSProperties; onClick?: () => void }) {
  const { open, uniqueId, isOpen, reduce } = useDialog();
  const activate = () => { onClick?.(); open(); };
  return (
    <motion.div
      layoutId={reduce ? undefined : `morph-dialog-${uniqueId}`}
      className={cn("cursor-pointer", className)}
      style={style}
      onClick={activate}
      role="button"
      tabIndex={0}
      aria-haspopup="dialog"
      aria-expanded={isOpen}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(); } }}
    >
      {children}
    </motion.div>
  );
}

export function MorphingDialogContainer({ children }: { children: ReactNode }) {
  const { isOpen, close } = useDialog();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    // Lock body scroll while open.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [isOpen, close]);

  if (!mounted) return null;
  return createPortal(
    <AnimatePresence initial={false}>
      {isOpen && (
        <>
          <motion.div
            className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={close}
          />
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 pointer-events-none">
            {children}
          </div>
        </>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function MorphingDialogContent({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  const { uniqueId, reduce } = useDialog();
  return (
    <motion.div
      layoutId={reduce ? undefined : `morph-dialog-${uniqueId}`}
      initial={reduce ? { opacity: 0, scale: 0.96 } : undefined}
      animate={reduce ? { opacity: 1, scale: 1 } : undefined}
      exit={reduce ? { opacity: 0, scale: 0.96 } : undefined}
      className={cn("pointer-events-auto overflow-hidden", className)}
      style={style}
      role="dialog"
      aria-modal="true"
    >
      {children}
    </motion.div>
  );
}

export function MorphingDialogClose({ className }: { className?: string }) {
  const { close } = useDialog();
  return (
    <button
      onClick={close}
      aria-label="Close"
      className={cn("absolute right-3 top-3 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-black/20 text-white/90 backdrop-blur hover:bg-black/40 transition-colors", className)}
    >
      <X className="h-4 w-4" />
    </button>
  );
}
