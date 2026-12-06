import { useState } from "react";
import { logoUrl } from "@/landing/lib/logo";
import { cn } from "@/landing/lib/utils";
import type { Brand } from "@/landing/config/brands";

/**
 * Renders a brand logo from logo.dev. Falls back to a coloured initial
 * badge if the image fails to load, so the marquee never shows broken images.
 */
export function BrandLogo({
  brand,
  size = 28,
  className,
}: {
  brand: Brand;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        className={cn("flex shrink-0 items-center justify-center rounded-md font-bold text-white", className)}
        style={{ backgroundColor: brand.color, width: size, height: size, fontSize: size * 0.45 }}
        aria-label={brand.name}
      >
        {brand.name.charAt(0)}
      </span>
    );
  }

  return (
    <img
      src={logoUrl(brand.domain, size * 2)}
      alt={`${brand.name} logo`}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-md object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}
