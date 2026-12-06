import type { ReactNode } from "react";
import { cn } from "@/landing/lib/utils";

type Tone = "default" | "muted" | "ink";

const toneClass: Record<Tone, string> = {
  default: "bg-canvas text-ink",
  muted: "bg-surface text-ink",
  ink: "bg-ink-900 text-white",
};

/** Vertical rhythm wrapper. Tone switches the section's surface palette. */
export function Section({
  id,
  tone = "default",
  className,
  children,
}: {
  id?: string;
  tone?: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={cn(
        "relative scroll-mt-24 overflow-hidden py-20 sm:py-28",
        toneClass[tone],
        className,
      )}
    >
      {/* ambient backdrop for tinted sections — crisp, no blur */}
      {tone === "muted" && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-0">
          <div className="absolute inset-0 bg-gradient-to-br from-brand-50/70 via-transparent to-lilac-300/25" />
          <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(var(--color-brand-200)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(80%_65%_at_50%_25%,black,transparent)]" />
        </div>
      )}
      {children}
    </section>
  );
}
