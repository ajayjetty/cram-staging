import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";

/**
 * A slim indeterminate "working" line, a soft accent segment gliding along a hairline
 * at the bottom edge of its parent, shown while the crew is generating. Minimalist (a
 * sweep, not a spinner). Parent must be `relative` (usually `overflow-hidden` with a
 * matching radius). Renders a static hairline under prefers-reduced-motion.
 */
export function WorkingBar({ className, color, style }: { className?: string; color?: string; style?: CSSProperties }) {
  const reduce = useReducedMotion();
  const seg = `linear-gradient(90deg, transparent, ${color ?? "currentColor"}, transparent)`;

  return (
    <div className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-b-[inherit]", className)} style={style}>
      {reduce ? (
        <div className="absolute inset-0 opacity-30" style={{ background: color ?? "currentColor" }} />
      ) : (
        <motion.div
          className="absolute inset-y-0 w-2/5"
          style={{ background: seg }}
          initial={{ x: "-120%" }}
          animate={{ x: "360%" }}
          transition={{ repeat: Infinity, duration: 1.15, ease: "easeInOut" }}
        />
      )}
    </div>
  );
}
