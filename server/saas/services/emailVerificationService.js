import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { EmailVerificationModel, CustomerModel } from '../db.js';

const OTP_EXPIRY_MINUTES = 15;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

function generateOtp() {
  return String(crypto.randomInt(100000, 999999));
}

/**
 * Request an OTP for email verification.
 * Rate-limited: 60s resend cooldown.
 */
export async function requestEmailOtp(customerId, email) {
  const now = new Date();

  // Check for existing active OTP in cooldown
  const existing = await EmailVerificationModel.findOne({ customerId, isUsed: false });
  if (existing) {
    const cooldownUntil = new Date(existing.resendCooldownUntil);
    if (now < cooldownUntil) {
      const secondsLeft = Math.ceil((cooldownUntil - now) / 1000);
      throw new Error(`Please wait ${secondsLeft}s before requesting another OTP`);
    }
    // Mark old record as used so only one active OTP exists
    await EmailVerificationModel.updateById(existing.id, { isUsed: true });
  }

  const otp = generateOtp();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();
  const resendCooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_SECONDS * 1000).toISOString();

  await EmailVerificationModel.insertOne({
    customerId,
    email,
    otpHash,
    expiresAt,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    resendCooldownUntil,
    isUsed: false,
    createdAt: now.toISOString(),
  });

  // In production: send OTP via email (nodemailer/sendgrid etc.)
  // For now: log it (admin can see it in server console)
  console.log(`[EMAIL VERIFICATION] OTP for ${email}: ${otp}  (expires in ${OTP_EXPIRY_MINUTES} min)`);

  return {
    success: true,
    message: `OTP sent to ${email}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
    expiresAt,
    resendAfter: resendCooldownUntil,
    // ONLY return OTP in development mode to allow testing
    ...(process.env.NODE_ENV !== 'production' && { devOtp: otp }),
  };
}

/**
 * Verify an OTP and mark the customer's email as verified.
 */
export async function verifyEmailOtp(customerId, otp) {
  const record = await EmailVerificationModel.findOne({ customerId, isUsed: false });

  if (!record) {
    throw new Error('No active OTP found. Please request a new one.');
  }

  const now = new Date();

  // Check expiry
  if (now > new Date(record.expiresAt)) {
    await EmailVerificationModel.updateById(record.id, { isUsed: true });
    throw new Error('OTP has expired. Please request a new one.');
  }

  // Check attempts
  if (record.attempts >= record.maxAttempts) {
    await EmailVerificationModel.updateById(record.id, { isUsed: true });
    throw new Error('Too many failed attempts. Please request a new OTP.');
  }

  // Verify OTP hash
  const isMatch = await bcrypt.compare(String(otp).trim(), record.otpHash);
  if (!isMatch) {
    await EmailVerificationModel.updateById(record.id, { attempts: record.attempts + 1 });
    const remaining = record.maxAttempts - record.attempts - 1;
    throw new Error(`Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`);
  }

  // Mark OTP as used
  await EmailVerificationModel.updateById(record.id, { isUsed: true });

  // Mark customer email as verified
  const verifiedAt = now.toISOString();
  await CustomerModel.updateById(customerId, {
    isEmailVerified: true,
    emailVerifiedAt: verifiedAt,
  });

  return {
    success: true,
    isEmailVerified: true,
    emailVerifiedAt: verifiedAt,
    message: 'Email verified successfully.',
  };
}
