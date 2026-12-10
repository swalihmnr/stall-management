/**
 * Pure TypeScript RSA PKCS#1 v1.5 SHA-256 (RS256) offline signature verifier.
 * Works identically in Web browsers (HTTP & HTTPS), React Native Hermes, and Node.js
 * without requiring WebCrypto or native Node crypto bindings.
 */

// ── UTF-8 Encoding (no dependency on Node Buffer or TextEncoder availability) ─
function utf8Encode(str: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let code = str.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(++i);
      const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

// ── Base64 / Base64URL Decoder ────────────────────────────────────────────────
const B64_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64(input: string): Uint8Array {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padLen = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const padded = padLen ? clean : clean + '==='.slice(0, (4 - (clean.length % 4)) % 4);
  const effectivePad = padded.endsWith('==') ? 2 : padded.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((padded.length * 3) / 4 - effectivePad);

  let outIdx = 0;
  for (let i = 0; i < padded.length; i += 4) {
    const a = B64_ALPHA.indexOf(padded[i]);
    const b = B64_ALPHA.indexOf(padded[i + 1]);
    const c = padded[i + 2] === '=' ? 0 : B64_ALPHA.indexOf(padded[i + 2]);
    const d = padded[i + 3] === '=' ? 0 : B64_ALPHA.indexOf(padded[i + 3]);
    if (a < 0 || b < 0 || c < 0 || d < 0) {
      throw new Error('Invalid base64 character');
    }
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (outIdx < out.length) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < out.length) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < out.length) out[outIdx++] = triple & 0xff;
  }
  return out;
}

// ── Pure-TS SHA-256 ───────────────────────────────────────────────────────────
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Bytes(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const dv = new DataView(digest.buffer);
  dv.setUint32(0, h0, false);
  dv.setUint32(4, h1, false);
  dv.setUint32(8, h2, false);
  dv.setUint32(12, h3, false);
  dv.setUint32(16, h4, false);
  dv.setUint32(20, h5, false);
  dv.setUint32(24, h6, false);
  dv.setUint32(28, h7, false);
  return digest;
}

// ── ASN.1 DER SPKI Public Key Parser ──────────────────────────────────────────
function readDerLength(buf: Uint8Array, pos: number): { length: number; next: number } {
  const first = buf[pos++];
  if ((first & 0x80) === 0) return { length: first, next: pos };
  const numBytes = first & 0x7f;
  let length = 0;
  for (let i = 0; i < numBytes; i++) {
    length = (length << 8) | buf[pos++];
  }
  return { length, next: pos };
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let res = 0n;
  for (let i = 0; i < bytes.length; i++) {
    res = (res << 8n) | BigInt(bytes[i]);
  }
  return res;
}

function bigIntToFixedBytes(val: bigint, byteLen: number): Uint8Array {
  const out = new Uint8Array(byteLen);
  let cur = val;
  for (let i = byteLen - 1; i >= 0; i--) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

function parseSpkiRsaPublicKey(pem: string): { n: bigint; e: bigint; k: number } {
  const b64 = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const der = decodeBase64(b64);

  let pos = 0;
  if (der[pos++] !== 0x30) throw new Error('Expected SPKI SEQUENCE');
  pos = readDerLength(der, pos).next;

  // Skip AlgorithmIdentifier SEQUENCE
  if (der[pos++] !== 0x30) throw new Error('Expected AlgId SEQUENCE');
  const algLen = readDerLength(der, pos);
  pos = algLen.next + algLen.length;

  // BIT STRING
  if (der[pos++] !== 0x03) throw new Error('Expected BIT STRING');
  pos = readDerLength(der, pos).next;
  if (der[pos++] !== 0x00) throw new Error('Expected 0 unused bits in BIT STRING');

  // Inner RSAPublicKey SEQUENCE
  if (der[pos++] !== 0x30) throw new Error('Expected RSAPublicKey SEQUENCE');
  pos = readDerLength(der, pos).next;

  // INTEGER n
  if (der[pos++] !== 0x02) throw new Error('Expected modulus INTEGER');
  const nLen = readDerLength(der, pos);
  const nBytes = der.slice(nLen.next, nLen.next + nLen.length);
  const nClean = nBytes[0] === 0x00 ? nBytes.slice(1) : nBytes;
  const n = bytesToBigInt(nClean);
  pos = nLen.next + nLen.length;

  // INTEGER e
  if (der[pos++] !== 0x02) throw new Error('Expected exponent INTEGER');
  const eLen = readDerLength(der, pos);
  const eBytes = der.slice(eLen.next, eLen.next + eLen.length);
  const e = bytesToBigInt(eBytes);

  return { n, e, k: nClean.length };
}

function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if ((e & 1n) === 1n) {
      result = (result * b) % mod;
    }
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

// ASN.1 DigestInfo prefix for SHA-256 (PKCS#1 v1.5)
const SHA256_DIGEST_INFO_PREFIX = new Uint8Array([
  0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05,
  0x00, 0x04, 0x20,
]);

/**
 * Verifies an RSA PKCS#1 v1.5 SHA-256 signature using an SPKI PEM public key.
 */
export function verifyRsaSha256Signature(
  message: string,
  signatureBase64Url: string,
  publicKeyPem: string
): boolean {
  try {
    if (!message || !signatureBase64Url || !publicKeyPem) return false;
    const { n, e, k } = parseSpkiRsaPublicKey(publicKeyPem);
    const sigBytes = decodeBase64(signatureBase64Url);
    if (sigBytes.length !== k) return false;

    const s = bytesToBigInt(sigBytes);
    if (s >= n) return false;

    const m = modPow(s, e, n);
    const em = bigIntToFixedBytes(m, k);

    const hash = sha256Bytes(utf8Encode(message));
    const tLen = SHA256_DIGEST_INFO_PREFIX.length + hash.length;
    const psLen = k - tLen - 3;
    if (psLen < 8) return false;

    // EM must match: 0x00 || 0x01 || PS (0xff * psLen) || 0x00 || DigestInfo || hash
    let diff = em[0] ^ 0x00;
    diff |= em[1] ^ 0x01;
    for (let i = 0; i < psLen; i++) {
      diff |= em[2 + i] ^ 0xff;
    }
    diff |= em[2 + psLen] ^ 0x00;
    const tStart = 3 + psLen;
    for (let i = 0; i < SHA256_DIGEST_INFO_PREFIX.length; i++) {
      diff |= em[tStart + i] ^ SHA256_DIGEST_INFO_PREFIX[i];
    }
    const hStart = tStart + SHA256_DIGEST_INFO_PREFIX.length;
    for (let i = 0; i < hash.length; i++) {
      diff |= em[hStart + i] ^ hash[i];
    }

    return diff === 0;
  } catch {
    return false;
  }
}

