const utf8 = new TextEncoder()

export const toBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n))
export const importKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

export async function encrypt(key, bytes) {
  const iv = randomBytes(12)
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes))
  return toBase64([...iv, ...locked])
}

export async function decrypt(key, text) {
  const bytes = fromBase64(text)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)))
}

export const encryptText = (key, text) => encrypt(key, utf8.encode(text))
export const decryptText = async (key, text) => new TextDecoder().decode(await decrypt(key, text))

// Only `login` may go to the server. `key` opens the diary, and `login` reveals nothing about it.
export async function fromPassword(email, password) {
  // NFC: macOS and Windows can send different bytes for the same Korean password.
  const base = await crypto.subtle.importKey('raw', utf8.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits'])
  const salt = utf8.encode('diary:' + email.trim().toLowerCase())
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt, iterations: 210_000 }, base, 512)
  return { login: toBase64(new Uint8Array(bits, 0, 32)), key: await importKey(new Uint8Array(bits, 32)) }
}

export const newRecoveryCode = () =>
  Array.from(randomBytes(16), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase().match(/.{4}/g).join('-')

export async function fromRecoveryCode(code) {
  const clean = code.replace(/[^0-9a-f]/gi, '').toUpperCase()
  return importKey(await crypto.subtle.digest('SHA-256', utf8.encode(clean)))
}
