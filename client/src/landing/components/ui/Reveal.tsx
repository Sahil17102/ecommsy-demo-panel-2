import type { ReactNode } from "react";
import { motion, type Variants } from "framer-motion";
import { fadeUp, viewportOnce } from "@/landing/lib/motion";

/** Scroll-triggered entrance wrapper. Defaults to a subtle fade-up. */
export function Reveal({
  children,
  variants = fadeUp,
  delay = 0,
  className,
}: {
  children: ReactNode;
  variants?: Variants;
  delay?: number;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      variants={variants}
      initial="hidden"
      whileInView="show"
      viewport={viewportOnce}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}
