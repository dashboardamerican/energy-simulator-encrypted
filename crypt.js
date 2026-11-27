const utf8 = new TextEncoder()

export async function decrypt(key, bytes, name) {
  return crypto.subtle.decrypt({
    name: 'AES-GCM',
    iv: bytes.subarray(0, 12),
    additionalData: utf8.encode(name),
  }, key, bytes.subarray(12))
}

export async function unlockKey(password, { salt, iterations }) {
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({
    name: 'PBKDF2',
    hash: 'SHA-256',
    salt: Uint8Array.from(atob(salt), character => character.charCodeAt(0)),
    iterations,
  }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt'])
}
