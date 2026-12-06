import { cn } from "@/landing/lib/utils";
import { site } from "@/landing/config/site";

/**
 * Shiproxx lockup — a faithful vector rebuild of the brand mark: a flame-trailed
 * delivery truck with the warm amber→orange→red→magenta cab carrying a white
 * "Z", and a royal-blue body. Pure SVG (transparent + crisp at any size).
 */
export function Logo({
  tone = "dark",
  showWordmark = true,
  className,
}: {
  tone?: "dark" | "light";
  showWordmark?: boolean;
  className?: string;
}) {
  return (
    <a href="#home" className={cn("inline-flex items-center gap-2.5", className)} aria-label={site.name}>
      <TruckMark className="h-9 w-auto" />
      {showWordmark && (
        <span className="flex flex-col leading-none">
          <span
            className={cn(
              "font-display text-xl font-extrabold tracking-tight",
              tone === "dark" ? "text-ink" : "text-white",
            )}
          >
            {site.name}
          </span>
          <span
            className={cn(
              "text-[0.58rem] font-semibold uppercase tracking-[0.2em]",
              tone === "dark" ? "text-flame-500" : "text-flame-300",
            )}
          >
            {site.tagline}
          </span>
        </span>
      )}
    </a>
  );
}

export function TruckMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 76" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sz-cab" x1="0.15" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="var(--color-flame-300)" />
          <stop offset="38%" stopColor="var(--color-flame-400)" />
          <stop offset="70%" stopColor="var(--color-flame-600)" />
          <stop offset="100%" stopColor="var(--color-glow-500)" />
        </linearGradient>
      </defs>

      {/* flame trail */}
      <g fill="url(#sz-cab)">
        <rect x="14" y="20" width="42" height="9" rx="4.5" opacity="0.55" />
        <rect x="2" y="31" width="54" height="9" rx="4.5" opacity="0.8" />
        <rect x="18" y="42" width="38" height="8" rx="4" opacity="0.5" />
      </g>

      {/* warm cargo box */}
      <rect x="48" y="16" width="48" height="38" rx="9" fill="url(#sz-cab)" />

      {/* blue truck front (hood + cab) */}
      <path
        d="M88 28 H100 Q106 28 109 33 L116 46 Q119 48 119 53 L119 56 H88 Z"
        fill="var(--color-brand-600)"
      />
      {/* windshield */}
      <path d="M101 32 L110 45 L101 45 Z" fill="var(--color-brand-800)" />

      {/* chassis bar */}
      <rect x="46" y="49" width="74" height="9" rx="4.5" fill="var(--color-brand-600)" />

      {/* wheels */}
      <g>
        <circle cx="63" cy="61" r="10" fill="var(--color-brand-600)" />
        <circle cx="63" cy="61" r="4" fill="var(--color-brand-900)" />
        <circle cx="105" cy="61" r="10" fill="var(--color-brand-600)" />
        <circle cx="105" cy="61" r="4" fill="var(--color-brand-900)" />
      </g>

      {/* white Z */}
      <path
        d="M61 24 H83 L64 44 H84"
        fill="none"
        stroke="#fff"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
