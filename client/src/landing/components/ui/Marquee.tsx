import type { ReactNode } from "react";
import { cn } from "@/landing/lib/utils";

/**
 * Infinite horizontal scroll. Renders the children twice so the loop is
 * seamless (the keyframe shifts by exactly -50%). `reverse` flips direction.
 */
export function Marquee({
  children,
  reverse = false,
  className,
}: {
  children: ReactNode;
  reverse?: boolean;
  className?: string;
}) {
  const track = cn(
    "flex shrink-0 animate-marquee items-center gap-4 pr-4 group-hover:[animation-play-state:paused]",
    reverse && "[animation-direction:reverse]",
  );
  return (
    <div className={cn("group relative flex overflow-hidden", className)}>
      <div className={track}>{children}</div>
      <div className={track} aria-hidden="true">
        {children}
      </div>
    </div>
  );
}
