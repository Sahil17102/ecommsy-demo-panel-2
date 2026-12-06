import type { ReactNode } from "react";
import { cn } from "@/landing/lib/utils";

/** Centered, width-constrained content wrapper used by every section. */
export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-7xl px-5 sm:px-8", className)}>
      {children}
    </div>
  );
}
