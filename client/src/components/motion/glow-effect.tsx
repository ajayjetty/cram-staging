import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";

// A soft, single-hue glow that sits behind a button and gently breathes. The color is
// `currentColor`, so set a text-<accent> class on it and the glow matches the button -
// cohesive, not a rainbow. Use `intensity="soft"` as a pre-click nudge (there's text to
// send) and "strong" while a request is actually in flight. Parent must be `relative`
// and must NOT clip overflow (so the glow can spill past the button edges).

const BLUR_PX: Record<string, number> = { soft: 10, medium: 16, strong: 24 };

export function GlowEffect({
  blur = "medium",
  duration = 2.8,
  scale = 1.12,
  intensity = "strong",
  className,
}: {
  blur?: "soft" | "medium" | "strong";
  duration?: number;
  scale?: number;
  intensity?: "soft" | "strong";
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [lo, hi] = intensity === "soft" ? [0.18, 0.4] : [0.4, 0.72];
  const style = {
    background: "currentColor",
    filter: `blur(${BLUR_PX[blur] ?? 14}px)`,
    transform: `scale(${scale})`,
  } as const;

  if (reduce) {
    return <div aria-hidden className={cn("pointer-events-none absolute inset-0 rounded-[inherit]", className)} style={{ ...style, opacity: hi }} />;
  }
  return (
    <motion.div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 rounded-[inherit]", className)}
      style={style}
      initial={{ opacity: lo }}
      animate={{ opacity: [lo, hi, lo] }}
      transition={{ repeat: Infinity, duration, ease: "easeInOut" }}
    />
  );
}
