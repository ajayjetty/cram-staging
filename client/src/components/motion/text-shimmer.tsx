import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * A moving-gradient shimmer over text, for live "working" states (crew thinking,
 * GEO analysis running, image generating). Meaningful motion (= something is
 * happening), not decoration. Honors prefers-reduced-motion.
 * Override colors with the `[--base-color]` / `[--shine-color]` CSS vars via className.
 */
export function TextShimmer({
  children,
  className,
  duration = 1.4,
}: {
  children: string;
  className?: string;
  duration?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <span className={cn("text-muted-foreground", className)}>{children}</span>;

  return (
    <motion.span
      className={cn("inline-block bg-clip-text text-transparent", className)}
      style={{
        backgroundImage:
          "linear-gradient(90deg, var(--base-color,#71717a) 0%, var(--base-color,#71717a) 42%, var(--shine-color,#e4e4e7) 50%, var(--base-color,#71717a) 58%, var(--base-color,#71717a) 100%)",
        backgroundSize: "250% 100%",
      }}
      initial={{ backgroundPosition: "150% center" }}
      animate={{ backgroundPosition: "-50% center" }}
      transition={{ repeat: Infinity, duration, ease: "linear" }}
    >
      {children}
    </motion.span>
  );
}
