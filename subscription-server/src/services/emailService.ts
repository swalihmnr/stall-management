import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import { Types } from 'mongoose';
import { env } from '../config/env.js';
import { EmailVerificationModel, PaymentModel, UserModel } from '../models/index.js';
import type { VerificationPurpose } from '../models/EmailVerification.js';
import { HttpError } from '../middleware/errorHandler.js';
import { EmailTemplates, RenderedEmailTemplate } from './emailTemplates.js';

const CUSTOMER_OTP_EXPIRY_MINUTES = 15;
const ADMIN_OTP_EXPIRY_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_ATTEMPTS = 5;

export interface EmailAttachment {
  filename: string;
  content: string;
  contentType?: string;
}

export interface EmailSendOptions {
  otp?: string;
  folder?: string;
  saveToDrive?: boolean;
  attachments?: EmailAttachment[];
}

async function sendViaGoogleAppsScript(
  toEmail: string,
  template: RenderedEmailTemplate,
  options?: EmailSendOptions
): Promise<{ sent: boolean; reason?: string }> {
  if (!env.googleScriptUrl) {
    return { sent: false, reason: 'google_script_not_configured' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(env.googleScriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: env.googleScriptSecret,
        to: toEmail,
        email: toEmail,
        recipient: toEmail,
        recipientEmail: toEmail,
        ...(options?.otp ? { otp: options.otp } : {}),
        subject: template.subject,
        text: template.text,
        body: template.text,
        html: template.html,
        htmlBody: template.html,
        from: env.smtpFrom,
        ...(options?.folder ? { folder: options.folder, gmailLabel: options.folder } : {}),
        ...(options?.saveToDrive !== undefined ? { saveToDrive: options.saveToDrive } : {}),
        ...(options?.attachments && options.attachments.length > 0
          ? {
              attachments: options.attachments.map((att) => ({
                filename: att.filename,
                content: att.content,
                contentType: att.contentType || 'application/json',
              })),
            }
          : {}),
      }),
      redirect: 'follow',
      signal: controller.signal,
    });

    const raw = await res.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(raw);
    } catch {}

    if (!res.ok || parsed?.ok === false || parsed?.success === false || parsed?.error) {
      const detail = parsed?.error || parsed?.message || `HTTP ${res.status}`;
      console.error('[EmailService] Google Apps Script relay error:', detail);
      return { sent: false, reason: `google_script_failed:${detail}` };
    }
    return { sent: true };
  } catch (err) {
    console.error('[EmailService] Google Apps Script request failed:', (err as Error).message);
    return { sent: false, reason: 'google_script_network_error' };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTemplatedEmail(
  toEmail: string,
  template: RenderedEmailTemplate,
  options?: EmailSendOptions
): Promise<{ sent: boolean; reason?: string }> {
  if (env.googleScriptUrl && (!env.isTest || process.env.FORCE_GOOGLE_SCRIPT_TEST === '1')) {
    const relayRes = await sendViaGoogleAppsScript(toEmail, template, options);
    if (relayRes.sent) return relayRes;
    if (!env.smtpUser || !env.smtpPass) {
      return relayRes;
    }
  }

  if (!env.smtpUser || !env.smtpPass) {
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
      subject: template.subject,
      text: template.text,
      html: template.html,
      ...(options?.folder
        ? {
            headers: {
              'X-Folder': options.folder,
              'X-Backup-Folder': options.folder,
            },
          }
        : {}),
      ...(options?.attachments && options.attachments.length > 0
        ? {
            attachments: options.attachments.map((att) => ({
              filename: att.filename,
              content: att.content,
              contentType: att.contentType || 'application/json',
            })),
          }
        : {}),
    });
    return { sent: true };
  } catch (err) {
    console.error('[EmailService] Failed SMTP delivery:', (err as Error).message);
    return { sent: false, reason: 'smtp_delivery_failed' };
  }
}

/**
 * Ensures notification emails triggered by payment webhooks or retries are sent at most once
 * per payment event key.
 */
export async function sendPaymentNotificationOnce(
  paymentId: string | Types.ObjectId,
  eventKey: string,
  toEmail: string,
  template: RenderedEmailTemplate
): Promise<{ sent: boolean; skipped?: boolean }> {
  const claimed = await PaymentModel.findOneAndUpdate(
    { _id: paymentId, notifiedEvents: { $ne: eventKey } },
    { $addToSet: { notifiedEvents: eventKey } },
    { new: true }
  );
  if (!claimed) {
    return { sent: false, skipped: true };
  }
  const res = await sendTemplatedEmail(toEmail, template);
  return { sent: res.sent };
}

export async function createOtpChallenge(params: {
  userId: Types.ObjectId | string;
  email: string;
  purpose: VerificationPurpose;
  recipientName?: string;
  bypassCooldown?: boolean;
}): Promise<{
  expiresAt: string;
  resendAfter: string;
  emailSent: boolean;
  devOtp?: string;
}> {
  const now = new Date();
  const uid = new Types.ObjectId(String(params.userId));
  const normalizedEmail = params.email.toLowerCase().trim();

  const existing = await EmailVerificationModel.findOne({
    userId: uid,
    purpose: params.purpose,
    isUsed: false,
  }).sort({ createdAt: -1 });

  if (
    !params.bypassCooldown &&
    existing &&
    now < existing.resendCooldownUntil &&
    now < existing.expiresAt
  ) {
    const secondsLeft = Math.ceil((existing.resendCooldownUntil.getTime() - now.getTime()) / 1000);
    throw new HttpError(429, `Please wait ${secondsLeft}s before requesting another OTP`, 'OTP_COOLDOWN');
  }

  if (existing) {
    existing.isUsed = true;
    existing.consumedAt = now;
    await existing.save();
  }

  const expiryMinutes =
    params.purpose === 'admin_login' ? ADMIN_OTP_EXPIRY_MINUTES : CUSTOMER_OTP_EXPIRY_MINUTES;

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(now.getTime() + expiryMinutes * 60 * 1000);
  const resendCooldownUntil = new Date(now.getTime() + RESEND_COOLDOWN_SECONDS * 1000);

  await EmailVerificationModel.create({
    userId: uid,
    email: normalizedEmail,
    otpHash,
    purpose: params.purpose,
    expiresAt,
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS,
    resendCooldownUntil,
    isUsed: false,
    consumedAt: null,
  });

  const template =
    params.purpose === 'admin_login'
      ? EmailTemplates.adminLoginVerification({
          name: params.recipientName || 'Administrator',
          otp,
          expiryMinutes,
        })
      : EmailTemplates.customerEmailVerification({ otp, expiryMinutes });

  const delivery = await sendTemplatedEmail(normalizedEmail, template, { otp });

  return {
    expiresAt: expiresAt.toISOString(),
    resendAfter: resendCooldownUntil.toISOString(),
    emailSent: delivery.sent,
    ...(env.isTest && { devOtp: otp }),
  };
}

export async function verifyOtpChallenge(params: {
  userId?: Types.ObjectId | string;
  email?: string;
  purpose: VerificationPurpose;
  otp: string;
}): Promise<{ userId: Types.ObjectId; email: string; verifiedAt: Date }> {
  const query: Record<string, unknown> = {
    purpose: params.purpose,
    isUsed: false,
  };
  if (params.userId) {
    query.userId = new Types.ObjectId(String(params.userId));
  }
  if (params.email) {
    query.email = params.email.toLowerCase().trim();
  }

  const record = await EmailVerificationModel.findOne(query).sort({ createdAt: -1 });
  if (!record) {
    throw new HttpError(400, 'No active verification code found. Please request a new one.', 'OTP_MISSING');
  }

  const now = new Date();
  if (now > record.expiresAt) {
    record.isUsed = true;
    record.consumedAt = now;
    await record.save();
    throw new HttpError(400, 'Verification code has expired. Please request a new one.', 'OTP_EXPIRED');
  }

  if (record.attempts >= record.maxAttempts) {
    record.isUsed = true;
    record.consumedAt = now;
    await record.save();
    throw new HttpError(429, 'Too many invalid attempts. Please request a new code.', 'OTP_LOCKED');
  }

  const isMatch = await bcrypt.compare(params.otp.trim(), record.otpHash);
  if (!isMatch) {
    record.attempts += 1;
    if (record.attempts >= record.maxAttempts) {
      record.isUsed = true;
      record.consumedAt = now;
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
  record.consumedAt = now;
  await record.save();

  return {
    userId: record.userId,
    email: record.email,
    verifiedAt: now,
  };
}

// Preserve existing customer OTP exports for /api/v1/auth/verify-email compatibility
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
  const result = await createOtpChallenge({
    userId,
    email,
    purpose: 'customer_email_verification',
  });

  return {
    success: true,
    message: result.emailSent
      ? `Verification code sent to ${email}.`
      : `Verification email could not be delivered to ${email} right now. Please try again shortly.`,
    expiresAt: result.expiresAt,
    resendAfter: result.resendAfter,
    emailSent: result.emailSent,
    ...(result.devOtp && { devOtp: result.devOtp }),
  };
}

export async function confirmEmailOtp(
  userId: Types.ObjectId | string,
  otp: string
): Promise<{ success: boolean; verificationStatus: 'verified'; verifiedAt: string }> {
  const uid = new Types.ObjectId(String(userId));
  // Fallback lookup if legacy record lacks explicit purpose or uses customer_email_verification
  const record = await EmailVerificationModel.findOne({
    userId: uid,
    isUsed: false,
    purpose: { $in: ['customer_email_verification', null] },
  }).sort({ createdAt: -1 });

  if (!record) {
    throw new HttpError(400, 'No active verification code found. Please request a new one.', 'OTP_MISSING');
  }

  const now = new Date();
  if (now > record.expiresAt) {
    record.isUsed = true;
    record.consumedAt = now;
    await record.save();
    throw new HttpError(400, 'Verification code has expired. Please request a new one.', 'OTP_EXPIRED');
  }

  if (record.attempts >= record.maxAttempts) {
    record.isUsed = true;
    record.consumedAt = now;
    await record.save();
    throw new HttpError(429, 'Too many invalid attempts. Please request a new code.', 'OTP_LOCKED');
  }

  const isMatch = await bcrypt.compare(otp.trim(), record.otpHash);
  if (!isMatch) {
    record.attempts += 1;
    if (record.attempts >= record.maxAttempts) {
      record.isUsed = true;
      record.consumedAt = now;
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
  record.consumedAt = now;
  await record.save();

  await UserModel.findByIdAndUpdate(uid, {
    verificationStatus: 'verified',
    verifiedAt: now,
  });

  return {
    success: true,
    verificationStatus: 'verified',
    verifiedAt: now.toISOString(),
  };
}
