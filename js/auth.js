import { AUTH_KEY } from './storage.js';

const ACCESS_HASH = 'd8489eb349d20611c56b964ec574a34cd6fb79ea1f127ad6f519767f3d0e0049';

export async function verifyCode(code, subtle = globalThis.crypto?.subtle, expected = ACCESS_HASH) {
  if (!subtle?.digest) throw new Error('Web Crypto unavailable');
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(code));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex === expected;
}

export function isUnlocked(storage) {
  return storage.getItem(AUTH_KEY) === 'unlocked';
}

export function rememberUnlock(storage) {
  storage.setItem(AUTH_KEY, 'unlocked');
}

export function lockApp(storage) {
  storage.removeItem(AUTH_KEY);
}
