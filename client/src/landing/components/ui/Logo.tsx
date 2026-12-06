import { cn } from "@/landing/lib/utils";
import { site } from "@/landing/config/site";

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
      <TruckMark className="h-11 w-11" />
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
  return <img src="/searchcraft-logo.jpg" alt="Searchcraft" className={cn("rounded-lg object-contain", className)} />;
}
