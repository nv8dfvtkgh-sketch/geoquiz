// En-têtes de sécurité, communs au Worker Cloudflare, au serveur Node et à public/_headers
// (un test vérifie que public/_headers reprend exactement ces valeurs).

/** Ce que la page a le droit de charger : tout vient du site, sauf les photos Wikimedia. */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob: https://upload.wikimedia.org",
  "media-src 'self' data: blob: https://upload.wikimedia.org",
  "connect-src 'self' wss: ws:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Ajoute les en-têtes de sécurité à une réponse (sauf WebSocket et redirections OAuth inchangées). */
export function withSecurity(res: Response): Response {
  if (res.status === 101 || (res as any).webSocket) return res;
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) if (!out.headers.has(k)) out.headers.set(k, v);
  return out;
}
