/**
 * Build a logo.dev image URL for a brand domain.
 * Uses the publishable token from env (safe for client-side use).
 */
const TOKEN = import.meta.env.VITE_LOGO_DEV_TOKEN ?? "";
const BASE_URL = import.meta.env.VITE_LOGO_DEV_BASE_URL ?? "https://img.logo.dev";

export function logoUrl(domain: string, size = 128) {
  return `${BASE_URL}/${domain}?token=${TOKEN}&size=${size}&format=png`;
}
