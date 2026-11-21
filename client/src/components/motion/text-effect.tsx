import { motion, useReducedMotion, type Variants } from "framer-motion";
import { cn } from "@/lib/utils";

/**
 * A staggered blur/fade-up reveal for text, used for the crew's reply so it appears
 * to "type in" rather than pop. Note: our chat isn't streamed, so this animates
 * already-arrived text (a reveal, not fake streaming). Per-word by default (per-char
 * on a paragraph crawls). Honors prefers-reduced-motion.
 */
export function TextEffect({
  children,
  per = "word",
  className,
  delay = 0,
  stagger,
}: {
  children: string;
  per?: "word" | "char";
  className?: string;
  delay?: number;
  stagger?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <span className={className}>{children}</span>;

  const units = per === "char" ? children.split("") : children.split(/(\s+)/);
  const st = stagger ?? (per === "char" ? 0.015 : 0.028);

  const container: Variants = {
    hidden: {},
    visible: { transition: { staggerChildren: st, delayChildren: delay } },
  };
  const item: Variants = {
    hidden: { opacity: 0, y: 6, filter: "blur(6px)" },
    visible: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.28 } },
  };

  return (
    <motion.span variants={container} initial="hidden" animate="visible" className={cn("inline", className)}>
      {units.map((u, i) =>
        u.trim() === "" ? (
          <span key={i}>{u}</span>
        ) : (
          <motion.span key={i} variants={item} className="inline-block">
            {u}
          </motion.span>
        )
      )}
    </motion.span>
  );
}
