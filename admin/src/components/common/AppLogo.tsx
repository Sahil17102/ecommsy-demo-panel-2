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
  sm: { mark: "h-8 w-8", text: "text-lg" },
  md: { mark: "h-10 w-10", text: "text-xl" },
  lg: { mark: "h-12 w-12", text: "text-2xl" },
};

export function TruckMark({ className = "" }: { className?: string }) {
  return <img src="/searchcraft-logo.jpg" alt="Searchcraft" className={`rounded-lg object-contain ${className}`} />;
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
            Searchcraft
          </span>
          <span className="text-[0.6rem] font-semibold uppercase tracking-[0.18em] text-primary">{label}</span>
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
