import { Link } from "react-router-dom";

type LogoSize = "sm" | "md" | "lg";

interface AppLogoProps {
  size?: LogoSize;
  showText?: boolean;
  label?: string;
  textClassName?: string;
  to?: string;
  className?: string;
}

const sizeMap: Record<LogoSize, { mark: string; text: string }> = {
  sm: { mark: "h-7 w-auto", text: "text-lg" },
  md: { mark: "h-9 w-auto", text: "text-xl" },
  lg: { mark: "h-12 w-auto", text: "text-2xl" },
};

/** Shiproxx brand mark — flame-trailed delivery truck with a white "Z". */
export function TruckMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 132 76" className={className} fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="sz-cab-admin" x1="0.15" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#ffab5e" />
          <stop offset="38%" stopColor="#ff7d3a" />
          <stop offset="70%" stopColor="#f5333f" />
          <stop offset="100%" stopColor="#d6309a" />
        </linearGradient>
      </defs>
      <g fill="url(#sz-cab-admin)">
        <rect x="14" y="20" width="42" height="9" rx="4.5" opacity="0.55" />
        <rect x="2" y="31" width="54" height="9" rx="4.5" opacity="0.8" />
        <rect x="18" y="42" width="38" height="8" rx="4" opacity="0.5" />
      </g>
      <rect x="48" y="16" width="48" height="38" rx="9" fill="url(#sz-cab-admin)" />
      <path d="M88 28 H100 Q106 28 109 33 L116 46 Q119 48 119 53 L119 56 H88 Z" fill="#1f4ce0" />
      <path d="M101 32 L110 45 L101 45 Z" fill="#1b3398" />
      <rect x="46" y="49" width="74" height="9" rx="4.5" fill="#1f4ce0" />
      <circle cx="63" cy="61" r="10" fill="#1f4ce0" />
      <circle cx="63" cy="61" r="4" fill="#1a2d78" />
      <circle cx="105" cy="61" r="10" fill="#1f4ce0" />
      <circle cx="105" cy="61" r="4" fill="#1a2d78" />
      <path d="M61 24 H83 L64 44 H84" fill="none" stroke="#fff" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AppLogo({
  size = "md",
  showText = true,
  label = "Admin Panel",
  textClassName = "text-foreground",
  to = "/",
  className = "",
}: AppLogoProps) {
  const { mark, text } = sizeMap[size];

  const content = (
    <>
      <TruckMark className={`${mark} shrink-0`} />
      {showText && (
        <span className="flex flex-col leading-none">
          <span
            className={`${text} font-extrabold tracking-tight whitespace-nowrap ${textClassName}`}
            style={{ fontFamily: "'Sora', 'Inter', system-ui, sans-serif" }}
          >
            Shiproxx
          </span>
          <span className="text-[0.6rem] font-semibold uppercase tracking-[0.18em] text-primary">
            {label}
          </span>
        </span>
      )}
    </>
  );

  if (to) {
    return (
      <Link to={to} className={`flex items-center gap-2.5 no-underline ${className}`}>
        {content}
      </Link>
    );
  }

  return <div className={`flex items-center gap-2.5 ${className}`}>{content}</div>;
}
