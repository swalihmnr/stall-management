import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

const noopLimiter = (_req: any, _res: any, next: any) => next();

export const authLimiter = env.isTest
  ? noopLimiter
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 30,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many authentication attempts. Please try again later.', code: 'RATE_LIMITED' },
    });

export const otpLimiter = env.isTest
  ? noopLimiter
  : rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 10,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many OTP requests. Please wait before trying again.', code: 'RATE_LIMITED' },
    });

export const paymentLimiter = env.isTest
  ? noopLimiter
  : rateLimit({
      windowMs: 5 * 60 * 1000,
      max: 25,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many payment requests. Please slow down.', code: 'RATE_LIMITED' },
    });

export const apiLimiter = env.isTest
  ? noopLimiter
  : rateLimit({
      windowMs: 60 * 1000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Rate limit exceeded.', code: 'RATE_LIMITED' },
    });

