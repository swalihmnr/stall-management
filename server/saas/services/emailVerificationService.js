import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { EmailVerificationModel, CustomerModel } from '../db.js';

const OTP_EXPIRY_MINUTES = 15;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

function generateOtp() {
  return String(crypto.randomInt(100000, 999999));
}

/**
 * Sends OTP verification email via configured SMTP (e.g. Gmail).
 */
async function sendOtpEmail(toEmail, otp) {
  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpFrom = process.env.SMTP_FROM || (smtpUser ? `Chicken Stall <${smtpUser}>` : 'Chicken Stall <no-reply@chickenstall.com>');

  if (!smtpUser || !smtpPass) {
    console.warn(`[EMAIL VERIFICATION] SMTP credentials not set in server/.env. Simulated email with OTP for ${toEmail}: ${otp}`);
    return { sent: false, reason: 'smtp_not_configured' };
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
  });

  const mailOptions = {
    from: smtpFrom,
    to: toEmail,
    subject: `Your Verification Code: ${otp} — Chicken Stall Management`,
    text: `Your Chicken Stall verification code is: ${otp}\n\nThis code will expire in 15 minutes.\nIf you did not request this code, please ignore this email.`,
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="color: #ea580c; margin: 0; font-size: 22px;">🍗 Chicken Stall SaaS</h2>
          <p style="color: #64748b; font-size: 13px; margin: 4px 0 0;">Stall Account Email Verification</p>
        </div>
        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 20px;">
          <p style="color: #475569; font-size: 14px; margin: 0 0 12px;">Your 6-digit email verification code is:</p>
          <div style="font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #0f172a; font-family: monospace; padding: 10px 0;">
            ${otp}
          </div>
          <p style="color: #94a3b8; font-size: 12px; margin: 12px 0 0;">This code is valid for <strong>15 minutes</strong>. Do not share it with anyone.</p>
        </div>
        <p style="color: #64748b; font-size: 12px; line-height: 1.5; margin: 0;">
          Once verified, you will be able to activate your paid subscription (Starter / Pro / Enterprise) with automated cloud backups.
        </p>
        <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #f1f5f9; text-align: center; font-size: 11px; color: #94a3b8;">
          Chicken Stall Management System • Automated Security Service
        </div>
      </div>
    `,
  };

  try {
    const info = await transporter.sendMail(mailOptions);
    console.log(`[EMAIL VERIFICATION] Sent OTP email to ${toEmail}: ${info.messageId}`);
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    console.error(`[EMAIL VERIFICATION] Failed to send email via SMTP to ${toEmail}:`, err.message);
    return { sent: false, error: err.message };
  }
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

  // Send email via nodemailer SMTP (Gmail)
  const emailResult = await sendOtpEmail(email, otp);

  console.log(`[EMAIL VERIFICATION] OTP for ${email}: ${otp} (expires in ${OTP_EXPIRY_MINUTES} min) - Email status: ${emailResult.sent ? 'SENT' : 'NOT_SENT'}`);

  return {
    success: true,
    message: emailResult.sent
      ? `Verification code sent to ${email}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`
      : `OTP generated for ${email}. Note: Configure SMTP_USER and SMTP_PASS in server/.env to deliver to your live Gmail inbox.`,
    expiresAt,
    resendAfter: resendCooldownUntil,
    emailSent: emailResult.sent,
    // Return OTP in dev / if SMTP is not configured so testing is never blocked
    ...((process.env.NODE_ENV !== 'production' || !emailResult.sent) && { devOtp: otp }),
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
