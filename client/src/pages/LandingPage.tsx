import type { CSSProperties } from "react";
import { Landing } from "@/landing/Landing";
import { cssVars } from "@/theme";

/**
 * Public marketing site (the Searchcraft landing). It is always rendered in the
 * light brand theme, independent of the dashboard's light/dark preference, by
 * scoping the light CSS variables to its subtree.
 */
export function LandingPage() {
  return (
    <div style={cssVars as unknown as CSSProperties} data-theme="light">
      <Landing />
    </div>
  );
}
