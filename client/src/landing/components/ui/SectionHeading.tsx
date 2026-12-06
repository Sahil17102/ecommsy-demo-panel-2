import { motion } from "framer-motion";
import { cn } from "@/landing/lib/utils";
import { fadeUp, staggerContainer, viewportOnce } from "@/landing/lib/motion";
import { Eyebrow } from "./Eyebrow";

/** Composed eyebrow + title + subtitle block with a coordinated reveal. */
export function SectionHeading({
  eyebrow,
  title,
  accent,
  subtitle,
  align = "center",
  tone = "light",
  className,
}: {
  eyebrow?: string;
  title: string;
  accent?: string;
  subtitle?: string;
  align?: "center" | "left";
  tone?: "light" | "dark";
  className?: string;
}) {
  return (
    <motion.div
      variants={staggerContainer(0.12)}
      initial="hidden"
      whileInView="show"
      viewport={viewportOnce}
      className={cn(
        "flex max-w-2xl flex-col gap-5",
        align === "center" ? "mx-auto items-center text-center" : "items-start text-left",
        className,
      )}
    >
      {eyebrow && (
        <motion.div variants={fadeUp}>
          <Eyebrow tone={tone === "dark" ? "dark" : "light"}>{eyebrow}</Eyebrow>
        </motion.div>
      )}
      <motion.h2
        variants={fadeUp}
        className={cn(
          "font-display text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl md:text-5xl",
          tone === "dark" ? "text-white" : "text-ink",
        )}
      >
        {title} {accent && <span className="text-gradient">{accent}</span>}
      </motion.h2>
      {subtitle && (
        <motion.p
          variants={fadeUp}
          className={cn(
            "text-base leading-relaxed sm:text-lg",
            tone === "dark" ? "text-brand-100/80" : "text-muted",
          )}
        >
          {subtitle}
        </motion.p>
      )}
    </motion.div>
  );
}
