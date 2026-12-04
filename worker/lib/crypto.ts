// All keys are derived from the single APP_SECRET with HKDF, so self-hosters only
// manage one secret. Uses Web Crypto only — no Node.js dependencies.

const enc = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function deriveKey(secret: string, purpose: 'encrypt' | 'hmac'): Promise<CryptoKey> {
  const cacheKey = `${purpose}:${secret}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = (async () => {
      if (!secret || secret.length < 16) throw new Error('APP_SECRET is missing or shorter than 16 characters');
      const material = await crypto.subtle.importKey('raw', enc.encode(secret), 'HKDF', false, ['deriveKey']);
      const params = { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('guestle'), info: enc.encode(`guestle:${purpose}`) };
      return purpose === 'encrypt'
        ? crypto.subtle.deriveKey(params, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
        : crypto.subtle.deriveKey(params, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);
    })();
    keyCache.set(cacheKey, key);
  }
  return key;
}

/** AES-256-GCM. Output: "v1.<iv b64url>.<ciphertext+tag b64url>". */
export async function encrypt(secret: string, plaintext: string): Promise<string> {
  const key = await deriveKey(secret, 'encrypt');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(plaintext)));
  return `v1.${b64url(iv)}.${b64url(ct)}`;
}

export async function decrypt(secret: string, stored: string): Promise<string> {
  const [version, ivPart, ctPart] = stored.split('.');
  if (version !== 'v1' || !ivPart || !ctPart) throw new Error('Unknown ciphertext format');
  const key = await deriveKey(secret, 'encrypt');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(ivPart) }, key, fromB64url(ctPart));
  return new TextDecoder().decode(pt);
}

export function isEncrypted(value: string): boolean {
  return value.startsWith('v1.');
}

export async function hmac(secret: string, data: string): Promise<string> {
  const key = await deriveKey(secret, 'hmac');
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

export async function hmacVerify(secret: string, data: string, signature: string): Promise<boolean> {
  const key = await deriveKey(secret, 'hmac');
  try {
    return await crypto.subtle.verify('HMAC', key, fromB64url(signature), enc.encode(data));
  } catch {
    return false;
  }
}

export async function sha256(data: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(data))));
}

/** URL-safe random token with `bytes` bytes of entropy. */
export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

// Crockford-style alphabet: no I, L, O, U, so codes survive being read aloud.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 20-character ticket / certificate code (100 bits), e.g. "7KQ2-…" without dashes. */
export function randomCode(length = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b & 31];
  return out;
}

export function isCode(value: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(value);
}

/** Constant-time string comparison for bearer tokens. */
export function timingSafeEqual(a: string, b: string): boolean {
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < Math.max(ab.length, bb.length); i++) diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  return diff === 0;
}

export function b64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
