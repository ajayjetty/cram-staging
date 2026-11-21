import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

/**
 * A one-time fade-up entrance. Pass `index` to stagger items in a list (capped so a
 * long list doesn't crawl). Meant for lists/sections settling in on load or tab-switch,
 * not for constant motion. No-op under prefers-reduced-motion.
 */
export function Reveal({ children, index = 0, className }: { children: ReactNode; index?: number; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: "easeOut", delay: Math.min(index * 0.04, 0.32) }}
    >
      {children}
    </motion.div>
  );
}
