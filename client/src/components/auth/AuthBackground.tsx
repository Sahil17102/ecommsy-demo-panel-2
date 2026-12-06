import { TruckMark } from "@/components/common/AppLogo";

/**
 * Immersive Searchcraft "speed" backdrop for the auth screens — deep-navy canvas
 * with aurora glow, a dotted grid, and a delivery route along which a flame dot
 * travels. Purely decorative; sits behind the auth card at any viewport size.
 */
export function AuthBackground() {
  return (
    <div aria-hidden className="absolute inset-0 overflow-hidden bg-gradient-to-b from-[#1d1140] via-[#160c2e] to-[#100820]">
      {/* Aurora glow */}
      <div
        className="absolute -left-32 -top-40 h-[34rem] w-[34rem] rounded-full opacity-45 blur-3xl"
        style={{ background: "radial-gradient(closest-side, var(--color-glow-500), transparent)" }}
      />
      <div
        className="absolute -bottom-44 -right-28 h-[34rem] w-[34rem] rounded-full opacity-30 blur-3xl"
        style={{ background: "radial-gradient(closest-side, var(--color-flame-500), transparent)" }}
      />
      <div
        className="absolute right-1/4 top-1/3 h-80 w-80 rounded-full opacity-30 blur-3xl"
        style={{ background: "radial-gradient(closest-side, var(--color-glow-500), transparent)" }}
      />

      {/* Dotted grid */}
      <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(rgba(255,255,255,0.10)_1px,transparent_1px)] [background-size:26px_26px] [mask-image:radial-gradient(95%_75%_at_50%_30%,black,transparent)]" />

      {/* Animated delivery route */}
      <svg
        className="absolute inset-x-0 bottom-0 h-2/3 w-full"
        viewBox="0 0 1200 460"
        preserveAspectRatio="xMidYMax slice"
        fill="none"
      >
        <defs>
          <linearGradient id="auth-route" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-brand-500)" />
            <stop offset="55%" stopColor="var(--color-glow-500)" />
            <stop offset="100%" stopColor="var(--color-flame-500)" />
          </linearGradient>
        </defs>
        <path
          id="auth-path"
          d="M-60 360 C 250 250, 440 430, 700 300 S 1040 200, 1280 340"
          stroke="url(#auth-route)"
          strokeWidth="2.5"
          strokeDasharray="2 13"
          strokeLinecap="round"
          opacity="0.45"
        />
        {/* outer flame halo */}
        <circle r="15" fill="var(--color-flame-500)" opacity="0.22">
          <animateMotion dur="8s" repeatCount="indefinite" calcMode="linear">
            <mpath href="#auth-path" />
          </animateMotion>
        </circle>
        {/* travelling dot */}
        <circle r="6" fill="var(--color-flame-300)">
          <animateMotion dur="8s" repeatCount="indefinite" calcMode="linear">
            <mpath href="#auth-path" />
          </animateMotion>
        </circle>
      </svg>

      {/* Faint truck watermarks */}
      <TruckMark className="absolute -left-6 top-12 h-36 w-auto -rotate-6 opacity-[0.06]" />
      <TruckMark className="absolute right-8 top-1/2 hidden h-28 w-auto opacity-[0.05] sm:block" />
    </div>
  );
}
