import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { cn } from "@/landing/lib/utils";

type Variant = "primary" | "outline" | "ghost" | "light";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-pill font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 disabled:opacity-60";

const variants: Record<Variant, string> = {
  primary:
    "bg-brand-blue text-white shadow-glow hover:-translate-y-0.5 hover:shadow-float",
  outline:
    "border border-brand-200 bg-white text-brand-700 hover:border-brand-400 hover:bg-brand-50",
  ghost: "text-ink hover:bg-surface-2",
  light:
    "bg-white text-brand-700 shadow-card hover:-translate-y-0.5 hover:shadow-float",
};

const sizes: Record<Size, string> = {
  sm: "px-4 py-2 text-sm",
  md: "px-5 py-2.5 text-sm sm:text-base",
  lg: "px-7 py-3.5 text-base",
};

type ButtonProps = {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
  className?: string;
} & ComponentPropsWithoutRef<"a">;

/** Anchor-based CTA so it composes with in-page hash navigation. */
export function Button({
  variant = "primary",
  size = "md",
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <a className={cn(base, variants[variant], sizes[size], className)} {...props}>
      {children}
    </a>
  );
}
