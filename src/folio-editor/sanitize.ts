/**
 * URL allowlisting utilities for the standalone Folio editor core.
 * Strictly blocks javascript:, vbscript:, data:text/html, and SVG data URLs.
 */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

export function sanitizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Strip ASCII control characters and zero-width whitespace that can disguise protocols
  const cleaned = trimmed.replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '');
  if (!cleaned) return null;

  // Allow fragment anchors and safe relative paths
  if (cleaned.startsWith('#') || cleaned.startsWith('/') || cleaned.startsWith('./') || cleaned.startsWith('../')) {
    return cleaned.startsWith('//') ? null : cleaned;
  }

  // If the user typed a bare domain like "example.com", upgrade safely to https://
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleaned);
  const candidate = hasScheme ? cleaned : `https://${cleaned}`;

  try {
    const parsed = new URL(candidate);
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function isSafeUrl(raw: string): boolean {
  return sanitizeUrl(raw) !== null;
}
