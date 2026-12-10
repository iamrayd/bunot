export const MAX_ITEM_LINK = 300;

/**
 * Validates and normalizes an optional external product URL.
 * Allows only explicit http/https URLs (or bare domains normalized to https://)
 * and rejects dangerous schemes (javascript:, data:, vbscript:) and embedded credentials.
 */
export function sanitizeHttpUrl(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { ok: true, value: '' };
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) {
    return { ok: false, error: 'Links cannot contain spaces or invalid characters.' };
  }
  if (trimmed.length > MAX_ITEM_LINK) {
    return { ok: false, error: `Link is too long (max ${MAX_ITEM_LINK} characters).` };
  }

  // Only auto-prepend https:// when there is no explicit scheme (avoid turning "javascript:alert(1)" into "https://javascript:alert(1)")
  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasScheme ? trimmed : (trimmed.startsWith('//') ? '' : `https://${trimmed}`);
  if (!candidate) {
    return { ok: false, error: 'Please enter a valid http:// or https:// link.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Please enter a valid http:// or https:// link.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// links are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Links cannot include usernames or passwords.' };
  }
  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return { ok: false, error: 'Please enter a valid website link (e.g. https://example.com).' };
  }
  if (parsed.toString().length > MAX_ITEM_LINK) {
    return { ok: false, error: `Link is too long (max ${MAX_ITEM_LINK} characters).` };
  }

  return { ok: true, value: parsed.toString() };
}
