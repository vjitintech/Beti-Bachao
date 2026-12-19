import crypto from 'node:crypto';

export const uuid = () => crypto.randomUUID();
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Passwords: scrypt with per-user salt.
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `scrypt$${salt}$${h}`;
}
export function verifyPassword(pw, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, salt, h] = stored.split('$');
  const got = crypto.scryptSync(String(pw), salt, 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(h, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
// PINs: keyed hash with per-user salt (short secrets — rate limited at the API).
export const hashSecret = (secret, salt) => crypto.scryptSync(String(secret), 'pin:' + salt, 32, { N: 4096, r: 8, p: 1 }).toString('hex');

// ---- TOTP (RFC 6238) for operator/admin MFA ----
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = '', out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
function b32decode(s) {
  let bits = '';
  for (const c of s.replace(/=+$/, '').toUpperCase()) { const v = B32.indexOf(c); if (v < 0) continue; bits += v.toString(2).padStart(5, '0'); }
  const out = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
export function totp(secret, t = Date.now(), step = 30) {
  const counter = Math.floor(t / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1e6).toString().padStart(6, '0');
  return code;
}
// The time step (30-second window) that a valid code belongs to, or null. Used to refuse replays.
export function totpStep(secret, code, t = Date.now()) {
  if (!secret || !/^\d{6}$/.test(String(code || ''))) return null;
  for (const w of [-1, 0, 1]) if (totp(secret, t + w * 30000) === String(code)) return Math.floor((t + w * 30000) / 30000);
  return null;
}
export function verifyTotp(secret, code, t = Date.now()) {
  if (!secret || !/^\d{6}$/.test(String(code || ''))) return false;
  return [-1, 0, 1].some((w) => totp(secret, t + w * 30000) === String(code));
}

// ---- rate limiting (fixed window per key) ----
export class RateLimiter {
  constructor() { this.hits = new Map(); }
  check(key, limit, windowMs) {
    const now = Date.now();
    const e = this.hits.get(key);
    if (!e || now > e.reset) { this.hits.set(key, { n: 1, reset: now + windowMs }); return true; }
    e.n += 1;
    if (this.hits.size > 50000) this.hits.clear();
    return e.n <= limit;
  }
}

// The Blink SOS camera page runs Google's face model, whose WebAssembly loader generates
// code at runtime. Only that isolated page gets 'unsafe-eval'; it can be framed by the app
// itself and nothing else, and it has no access to the API (connect-src 'self' for files only).
export function blinkFrameHeaders(secure) {
  const h = securityHeaders(secure);
  h['Content-Security-Policy'] = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";
  h['X-Frame-Options'] = 'SAMEORIGIN';
  h['Permissions-Policy'] = 'camera=(self)';
  return h;
}

// Live-map tiles are images from the tile server (OpenStreetMap unless MAP_TILE_URL says otherwise).
const TILE_HOSTS = (() => {
  const hosts = ['https://tile.openstreetmap.org'];
  try { if (process.env.MAP_TILE_URL) hosts.push(new URL(process.env.MAP_TILE_URL.replace(/\{[a-z]\}/g, 'a')).origin.replace('://a.', '://*.')); } catch {}
  return hosts.join(' ');
})();
// Google Analytics 4: loaded only after the visitor taps "Allow" (public/js/analytics.js).
const GA_HOSTS = 'https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com';
export function securityHeaders(secure) {
  const h = {
    'Content-Security-Policy': `default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self'; img-src 'self' data: blob: ${TILE_HOSTS} ${GA_HOSTS}; media-src 'self' blob:; frame-src 'self' https://maps.google.com https://www.google.com; connect-src 'self' ${GA_HOSTS}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'geolocation=(self), microphone=(self), camera=(self), accelerometer=(self)',
  };
  if (secure) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}
