import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { EmailVerificationModel, UserModel } from '../models/index.js';
import { HttpError } from '../middleware/errorHandler.js';

const OTP_EXPIRY_MINUTES = 15;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

async function deliverOtpEmail(toEmail: string, otp: string): Promise<{ sent: boolean; reason?: string }> {
  if (!env.smtpUser || !env.smtpPass) {
    if (!env.isTest) {
      console.log(`[EmailOTP] SMTP not configured. Dev OTP for ${toEmail}: ${otp}`);
    }
    return { sent: false, reason: 'smtp_not_configured' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpPort === 465,
      auth: { user: env.smtpUser, pass: env.smtpPass },
    });

    await transporter.sendMail({
      from: env.smtpFrom,
      to: toEmail,
      subject: `Verification Code ${otp} — Chicken Stall Licensing`,
      text: `Your 6-digit verification code is ${otp}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`,
    });
    return { sent: true };
  } catch (err) {
    console.error('[EmailOTP] Failed SMTP delivery:', err);
    return { sent: false, reason: 'smtp_delivery_failed' };
  }
}

export async function requestEmailOtp(
  userId: Types.ObjectId | string,
  email: string
): Promise<{
  success: boolean;
  message: string;
  expiresAt: string;
  resendAfter: string;
  emailSent: boolean;
  devOtp?: string;
}> {
  const now = new Date();
  const uid = new Types.ObjectId(String(userId));

  const existing = await EmailVerificationModel.findOne({ userId: uid, isUsed: false }).sort({
    createdAt: -1,
  });

  if (existing && now < existing.resendCooldownUntil && now < existing.expiresAt) {
    const secondsLeft = Math.ceil((existing.resendCooldownUntil.getTime() - now.getTime()) / 1000);
    throw new HttpError(429, `Please wait ${secondsLeft}s before requesting another OTP`, 'OTP_COOLDOWN');
  }

  if (existing) {
    existing.isUsed = true;
    await existing.save();
  }

  const otp = String(crypto.randomInt(100000, 999999));
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);
  const resendCooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_SECONDS * 1000);

  await EmailVerificationModel.create({
    userId: uid,
    email: email.toLowerCase().trim(),
    otpHash,
    expiresAt,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    resendCooldownUntil,
    isUsed: false,
  });

  const delivery = await deliverOtpEmail(email, otp);

  return {
    success: true,
    message: delivery.sent
      ? `Verification code sent to ${email}.`
      : `Verification code generated for ${email}. Configure SMTP in subscription-server/.env for live email delivery.`,
    expiresAt: expiresAt.toISOString(),
    resendAfter: resendCooldownUntil.toISOString(),
    emailSent: delivery.sent,
    ...((!env.isProduction || !delivery.sent) && { devOtp: otp }),
  };
}

export async function confirmEmailOtp(
  userId: Types.ObjectId | string,
  otp: string
): Promise<{ success: boolean; verificationStatus: 'verified'; verifiedAt: string }> {
  const uid = new Types.ObjectId(String(userId));
  const record = await EmailVerificationModel.findOne({ userId: uid, isUsed: false }).sort({
    createdAt: -1,
  });

  if (!record) {
    throw new HttpError(400, 'No active verification code found. Please request a new one.', 'OTP_MISSING');
  }

  const now = new Date();
  if (now > record.expiresAt) {
    record.isUsed = true;
    await record.save();
    throw new HttpError(400, 'Verification code has expired. Please request a new one.', 'OTP_EXPIRED');
  }

  if (record.attempts >= record.maxAttempts) {
    record.isUsed = true;
    await record.save();
    throw new HttpError(429, 'Too many invalid attempts. Please request a new code.', 'OTP_LOCKED');
  }

  const isMatch = await bcrypt.compare(otp.trim(), record.otpHash);
  if (!isMatch) {
    record.attempts += 1;
    if (record.attempts >= record.maxAttempts) {
      record.isUsed = true;
    }
    await record.save();
    const remaining = Math.max(0, record.maxAttempts - record.attempts);
    throw new HttpError(
      400,
      `Incorrect verification code. ${remaining} attempt(s) remaining.`,
      'OTP_INVALID'
    );
  }

  record.isUsed = true;
  await record.save();

  const verifiedAt = now;
  await UserModel.findByIdAndUpdate(uid, {
    verificationStatus: 'verified',
    verifiedAt,
  });

  return {
    success: true,
    verificationStatus: 'verified',
    verifiedAt: verifiedAt.toISOString(),
  };
}

