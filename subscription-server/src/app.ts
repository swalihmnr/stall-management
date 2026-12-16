import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { env } from './config/env.js';
import { getDatabaseHealth } from './config/database.js';
import { apiLimiter } from './middleware/rateLimiter.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import v1Router from './routes/v1/index.js';
import adminRouter from './routes/admin/index.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(helmet());

  app.use(
    cors({
      origin: (origin, callback) => {
        // Native mobile apps & curl requests carry no Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        if (!env.isProduction || env.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`CORS policy denied origin: ${origin}`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Idempotency-Key',
        'X-Razorpay-Signature',
        'X-Razorpay-Event-Id',
        'X-CSRF-Token',
      ],
    })
  );

  // Raw body required strictly on webhook endpoint for exact HMAC verification
  app.use('/api/v1/payments/webhook', express.raw({ type: 'application/json', limit: '1mb' }));

  app.use('/api/v1/users/email-backup', express.json({ limit: '10mb' }));
  app.use(express.json({ limit: '2mb' }));

  app.get(['/health', '/api/v1/health'], (_req, res) => {
    res.json({
      status: 'ok',
      service: 'chicken-stall-subscription-server',
      timestamp: new Date().toISOString(),
      database: getDatabaseHealth(),
    });
  });

  app.use('/api/v1', apiLimiter, v1Router);
  app.use('/api/admin', apiLimiter, adminRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

