import type { ReactNode } from "react";
import { cn } from "@/landing/lib/utils";

/** Small uppercase pill label that sits above section titles. */
export function Eyebrow({
  children,
  tone = "light",
  className,
}: {
  children: ReactNode;
  tone?: "light" | "dark";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 rounded-pill border px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em]",
        tone === "light"
          ? "border-brand-100 bg-brand-50 text-brand-700"
          : "border-white/15 bg-white/10 text-brand-100 backdrop-blur",
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-flame-500" />
      {children}
    </span>
  );
}
