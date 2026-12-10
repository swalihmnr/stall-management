import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env } from './env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface SigningKeyPair {
  keyId: string;
  privateKeyPem: string;
  publicKeyPem: string;
}

let cachedKeys: SigningKeyPair | null = null;

/**
 * Loads asymmetric RSA-2048 signing keys from environment variables (or a local
 * dev-only keyfile in non-production so restarts keep verifiable entitlements).
 * Private keys NEVER leave the backend.
 */
export function getSigningKeys(): SigningKeyPair {
  if (cachedKeys) return cachedKeys;

  if (env.licensePrivateKeyPem && env.licensePublicKeyPem) {
    cachedKeys = {
      keyId: env.licenseKeyId,
      privateKeyPem: env.licensePrivateKeyPem,
      publicKeyPem: env.licensePublicKeyPem,
    };
    return cachedKeys;
  }

  if (env.isProduction) {
    throw new Error(
      '[Crypto] LICENSE_PRIVATE_KEY_PEM and LICENSE_PUBLIC_KEY_PEM are required in production.'
    );
  }

  // Development / Test persistent keypair so local tokens remain valid across server restarts
  const devKeyDir = path.resolve(__dirname, '../../.dev-keys');
  const privPath = path.join(devKeyDir, 'license_private.pem');
  const pubPath = path.join(devKeyDir, 'license_public.pem');

  if (!env.isTest && fs.existsSync(privPath) && fs.existsSync(pubPath)) {
    cachedKeys = {
      keyId: env.licenseKeyId,
      privateKeyPem: fs.readFileSync(privPath, 'utf8'),
      publicKeyPem: fs.readFileSync(pubPath, 'utf8'),
    };
    return cachedKeys;
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  if (!env.isTest) {
    fs.mkdirSync(devKeyDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(privPath, privateKey, { mode: 0o600 });
    fs.writeFileSync(pubPath, publicKey, { mode: 0o644 });
  }

  cachedKeys = {
    keyId: env.licenseKeyId,
    privateKeyPem: privateKey,
    publicKeyPem: publicKey,
  };
  return cachedKeys;
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function signCanonicalPayload(canonicalString: string): { signature: string; keyId: string } {
  const keys = getSigningKeys();
  const signature = crypto
    .sign('sha256', Buffer.from(canonicalString, 'utf8'), keys.privateKeyPem)
    .toString('base64url');
  return { signature, keyId: keys.keyId };
}

export function verifyCanonicalSignature(
  canonicalString: string,
  signatureBase64Url: string,
  publicKeyPemOverride?: string
): boolean {
  try {
    const publicKey = publicKeyPemOverride || getSigningKeys().publicKeyPem;
    const sigBuf = Buffer.from(signatureBase64Url, 'base64url');
    return crypto.verify('sha256', Buffer.from(canonicalString, 'utf8'), publicKey, sigBuf);
  } catch {
    return false;
  }
}

