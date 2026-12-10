import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load subscription-server/.env if present
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export interface EnvConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  isTest: boolean;
  mongodbUri: string;
  allowedOrigins: string[];
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessExpiresIn: string;
  jwtRefreshExpiresDays: number;
  licenseKeyId: string;
  licensePrivateKeyPem: string;
  licensePublicKeyPem: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  razorpayKeyId: string;
  razorpayKeySecret: string;
  razorpayWebhookSecret: string;
  bootstrapSuperAdminEmail: string;
  bootstrapSuperAdminPassword: string;
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function requireInProd(name: string, fallback: string): string {
  const val = process.env[name]?.trim();
  if (val) return val;
  if (isProduction) {
    throw new Error(`[Env] Missing required production environment variable: ${name}`);
  }
  return fallback;
}

export const env: EnvConfig = {
  port: parseInt(process.env.PORT || '4001', 10),
  nodeEnv,
  isProduction,
  isTest,
  mongodbUri: process.env.MONGODB_URI?.trim() || '',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  jwtAccessSecret: requireInProd('JWT_ACCESS_SECRET', 'dev_only_access_secret_chicken_stall_2026_replace_in_prod'),
  jwtRefreshSecret: requireInProd('JWT_REFRESH_SECRET', 'dev_only_refresh_secret_chicken_stall_2026_replace_in_prod'),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresDays: parseInt(process.env.JWT_REFRESH_EXPIRES_DAYS || '30', 10),
  licenseKeyId: process.env.LICENSE_KEY_ID || 'cs-rsa2048-v1',
  licensePrivateKeyPem: (process.env.LICENSE_PRIVATE_KEY_PEM || '').replace(/\\n/g, '\n'),
  licensePublicKeyPem: (process.env.LICENSE_PUBLIC_KEY_PEM || '').replace(/\\n/g, '\n'),
  smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
  smtpPort: parseInt(process.env.SMTP_PORT || '587', 10),
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFrom: process.env.SMTP_FROM || 'Chicken Stall Licensing <no-reply@chickenstall.com>',
  get razorpayKeyId() {
    return process.env.RAZORPAY_KEY_ID || '';
  },
  get razorpayKeySecret() {
    return process.env.RAZORPAY_KEY_SECRET || '';
  },
  get razorpayWebhookSecret() {
    return process.env.RAZORPAY_WEBHOOK_SECRET || '';
  },
  bootstrapSuperAdminEmail: process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL || 'admin@chickenstall.com',
  bootstrapSuperAdminPassword: process.env.BOOTSTRAP_SUPER_ADMIN_PASSWORD || 'Admin@ChickenStall2026!',
};

