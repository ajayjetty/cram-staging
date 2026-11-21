import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * Slides the value up when it changes, for stat numbers that update in place (the
 * analytics card as the 7d/30d/All range flips). Reinforces "this number just
 * changed" instead of a silent swap. Honors prefers-reduced-motion.
 */
export function SlidingNumber({ value, className }: { value: string | number; className?: string }) {
  const reduce = useReducedMotion();
  const v = String(value);
  if (reduce) return <span className={className}>{v}</span>;

  return (
    <span className={cn("relative inline-flex overflow-hidden leading-none", className)}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={v}
          initial={{ y: "110%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-110%", opacity: 0 }}
          transition={{ type: "spring", bounce: 0.15, duration: 0.4 }}
          className="inline-block"
        >
          {v}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
