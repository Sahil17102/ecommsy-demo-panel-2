/**
 * Single source of truth for app theme.
 * No hardcoded colors elsewhere — use these tokens or CSS vars derived from them.
 *
 * Palette sampled directly from the Searchcraft brand (the speeding truck):
 *   primary = Cobalt Blue   (#2F63EF)  — trust + tech ("brand")
 *   accent  = Flame Orange  (#FB5A1F)  — the speed trail ("flame")
 * Font: Inter (body) + Sora (display)
 */

/* ── Color palette shape (shared by light & dark) ── */

export interface ColorPalette {
  primary: string;
  primaryHover: string;
  primaryBg: string;
  primaryLight: string;

  accent: string;
  accentHover: string;
  accentBg: string;

  /** Magenta/pink — the landing's third brand color, used for SELECTED states
      (active nav/submenu, selected tabs, table headers, active pagination). */
  secondary: string;
  secondaryHover: string;
  secondaryBg: string;
  secondaryBgSolid: string;

  text: string;
  textSecondary: string;
  textTertiary: string;

  border: string;
  borderLight: string;

  bg: string;
  bgElevated: string;

  heroDark: string;
  heroGradientEnd: string;

  loadingOverlay: string;

  /** Skeleton shimmer stops */
  skeletonFrom: string;
  skeletonVia: string;

  /** Hero-light gradient endpoints */
  heroLightStart: string;
  heroLightEnd: string;

  /** Dot-grid overlay colors (full rgba value) */
  heroDotColor: string;
  heroLightDotColor: string;

  /** Muted surface for icon/logo backgrounds (replaces bg-gray-50) */
  surfaceMuted: string;

  /** Opaque equivalent of primaryBg — used for fixed table cells to prevent bleed-through */
  primaryBgSolid: string;

  /** Semantic status colors */
  success: string;
  successBg: string;
  danger: string;
  dangerBg: string;
}

/* ── Light palette ── */

export const lightColors: ColorPalette = {
  primary: "#2F63EF",
  primaryHover: "#1F4CE0",
  primaryBg: "rgba(47, 99, 239, 0.08)",
  primaryLight: "#D9E6FF",

  accent: "#FB5A1F",
  accentHover: "#E2480F",
  accentBg: "rgba(251, 90, 31, 0.08)",

  secondary: "#D6309A",
  secondaryHover: "#B81F82",
  secondaryBg: "rgba(214, 48, 154, 0.10)",
  secondaryBgSolid: "#FBEAF4",

  text: "#15224A",
  textSecondary: "#5F6B8A",
  textTertiary: "#8C96B3",

  border: "#E6EBF7",
  borderLight: "rgba(230, 235, 247, 0.6)",

  bg: "#F6F8FF",
  bgElevated: "#FFFFFF",

  heroDark: "#0A1230",
  heroGradientEnd: "#0F1A45",

  loadingOverlay: "rgba(246, 248, 255, 0.92)",

  skeletonFrom: "#EEF2FC",
  skeletonVia: "#E6EBF7",

  heroLightStart: "#F6F8FF",
  heroLightEnd: "#FFFFFF",

  heroDotColor: "rgba(47, 99, 239, 0.15)",
  heroLightDotColor: "rgba(47, 99, 239, 0.04)",

  surfaceMuted: "#F6F8FF",

  primaryBgSolid: "#EEF4FF",

  success: "#16A34A",
  successBg: "#DCFCE7",
  danger: "#DC2626",
  dangerBg: "#FEE2E2",
};

/* ── Dark palette ("brand night" — indigo-violet, the bridge between the
   landing's cobalt blue and magenta, warmed by the flame-orange accent) ── */

export const darkColors: ColorPalette = {
  primary: "#6C8CF9",
  primaryHover: "#9BB6FF",
  primaryBg: "rgba(108, 140, 249, 0.16)",
  primaryLight: "#1C1B4E",

  accent: "#FF7D3A",
  accentHover: "#FFAB5E",
  accentBg: "rgba(255, 125, 58, 0.16)",

  secondary: "#F35CB8",
  secondaryHover: "#FF8FD0",
  secondaryBg: "rgba(243, 92, 184, 0.18)",
  secondaryBgSolid: "#2A1030",

  text: "#ECF0FF",
  textSecondary: "#A7AECF",
  textTertiary: "#6F769C",

  border: "#2B2A58",
  borderLight: "rgba(43, 42, 88, 0.7)",

  bg: "#0B0A26",
  bgElevated: "#15133E",

  heroDark: "#08061A",
  heroGradientEnd: "#15133E",

  loadingOverlay: "rgba(11, 10, 38, 0.92)",

  skeletonFrom: "#15133E",
  skeletonVia: "#201E52",

  heroLightStart: "#0B0A26",
  heroLightEnd: "#15133E",

  heroDotColor: "rgba(108, 140, 249, 0.2)",
  heroLightDotColor: "rgba(108, 140, 249, 0.06)",

  surfaceMuted: "#1C1A4A",

  primaryBgSolid: "#1C1B4E",

  success: "#4ADE80",
  successBg: "rgba(74, 222, 128, 0.14)",
  danger: "#F87171",
  dangerBg: "rgba(248, 113, 113, 0.14)",
};

/* ── Non-color tokens (shared across modes) ── */

export const theme = {
  color: lightColors,
  fontFamily: {
    sans: "'Inter', system-ui, sans-serif",
  },
  radius: {
    sm: 6,
    md: 8,
    lg: 12,
    xl: 16,
  },
  spacing: {
    containerPadding: "1rem",
    containerPaddingSm: "1.5rem",
    sectionGap: "2.5rem",
    contentGap: "1.5rem",
    contentY: "1.5rem",
    contentYSm: "2rem",
    emptyStatePadding: "3rem",
    pageHeaderGap: "1rem",
    pageHeaderMargin: "2rem",
    loadingMinHeight: "200px",
  },
  containerMaxWidth: {
    sm: "48rem",
    md: "56rem",
    lg: "64rem",
    xl: "72rem",
    "2xl": "80rem",
  },
} as const;

export type Theme = typeof theme;

/* ── Theme mode ── */

export type ThemeMode = "light" | "dark";

/* ── CSS variable builders ── */

function buildColorVars(colors: ColorPalette): Record<string, string> {
  return {
    "--color-primary": colors.primary,
    "--color-primary-hover": colors.primaryHover,
    "--color-primary-bg": colors.primaryBg,
    "--color-primary-light": colors.primaryLight,
    "--color-accent": colors.accent,
    "--color-accent-hover": colors.accentHover,
    "--color-accent-bg": colors.accentBg,
    "--color-secondary": colors.secondary,
    "--color-secondary-hover": colors.secondaryHover,
    "--color-secondary-bg": colors.secondaryBg,
    "--color-secondary-bg-solid": colors.secondaryBgSolid,
    "--color-text": colors.text,
    "--color-text-secondary": colors.textSecondary,
    "--color-text-tertiary": colors.textTertiary,
    "--color-border": colors.border,
    "--color-border-light": colors.borderLight,
    "--color-bg": colors.bg,
    "--color-bg-elevated": colors.bgElevated,
    "--color-hero-dark": colors.heroDark,
    "--color-hero-gradient-end": colors.heroGradientEnd,
    "--color-loading-overlay": colors.loadingOverlay,
    "--color-skeleton-from": colors.skeletonFrom,
    "--color-skeleton-via": colors.skeletonVia,
    "--color-hero-light-start": colors.heroLightStart,
    "--color-hero-light-end": colors.heroLightEnd,
    "--color-hero-dot": colors.heroDotColor,
    "--color-hero-light-dot": colors.heroLightDotColor,
    "--color-surface-muted": colors.surfaceMuted,
    "--color-primary-bg-solid": colors.primaryBgSolid,
    "--color-success": colors.success,
    "--color-success-bg": colors.successBg,
    "--color-danger": colors.danger,
    "--color-danger-bg": colors.dangerBg,
  };
}

const sharedVars: Record<string, string> = {
  "--font-sans": theme.fontFamily.sans,
  "--radius-sm": `${theme.radius.sm}px`,
  "--radius-md": `${theme.radius.md}px`,
  "--radius-lg": `${theme.radius.lg}px`,
  "--radius-xl": `${theme.radius.xl}px`,
  "--spacing-container": theme.spacing.containerPadding,
  "--spacing-container-sm": theme.spacing.containerPaddingSm,
  "--spacing-section-gap": theme.spacing.sectionGap,
  "--spacing-content-gap": theme.spacing.contentGap,
  "--spacing-content-y": theme.spacing.contentY,
  "--spacing-content-y-sm": theme.spacing.contentYSm,
  "--spacing-empty-state": theme.spacing.emptyStatePadding,
  "--spacing-page-header-gap": theme.spacing.pageHeaderGap,
  "--spacing-page-header-margin": theme.spacing.pageHeaderMargin,
  "--loading-min-height": theme.spacing.loadingMinHeight,
  "--container-max-w-sm": theme.containerMaxWidth.sm,
  "--container-max-w-md": theme.containerMaxWidth.md,
  "--container-max-w-lg": theme.containerMaxWidth.lg,
  "--container-max-w-xl": theme.containerMaxWidth.xl,
  "--container-max-w-2xl": theme.containerMaxWidth["2xl"],
};

export const cssVars = {
  ...buildColorVars(lightColors),
  ...sharedVars,
} as const;

/**
 * Inject theme CSS variables onto :root.
 * Call with a mode to switch palettes; portaled elements (modals, drawers)
 * inherit from :root so this keeps them in sync.
 */
export function injectThemeVars(mode: ThemeMode = "light"): void {
  const root = document.documentElement;
  const colors = mode === "dark" ? darkColors : lightColors;
  const allVars = { ...sharedVars, ...buildColorVars(colors) };

  Object.entries(allVars).forEach(([key, value]) => {
    root.style.setProperty(key, value);
  });

  // Mirror data-theme onto <html> so Tailwind `dark:` utilities also match
  // inside portaled content (Modals, Drawers, Popovers) that mounts on body.
  root.setAttribute("data-theme", mode);
}

/**
 * Returns dark-mode CSS variable overrides as a React CSSProperties object.
 * Apply as `style` on a wrapper element to scope dark mode to its subtree.
 * Returns empty object for light mode (inherits :root light vars).
 */
export function getThemeVarsStyle(
  mode: ThemeMode,
): React.CSSProperties {
  if (mode === "light") return {};
  return buildColorVars(darkColors) as unknown as React.CSSProperties;
}

/**
 * Force a specific palette's CSS variables onto a subtree, regardless of the
 * ambient :root theme. Unlike getThemeVarsStyle (which returns {} for light,
 * assuming :root is already light), this always emits the full var set — so it
 * can pin an always-light surface (e.g. the white auth card that floats over a
 * dark aurora) even when :root is flipped to dark.
 */
export function getForcedThemeVarsStyle(mode: ThemeMode): React.CSSProperties {
  const colors = mode === "dark" ? darkColors : lightColors;
  return buildColorVars(colors) as unknown as React.CSSProperties;
}
