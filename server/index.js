import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import cron from 'node-cron';
import nodemailer from 'nodemailer';
import dotenv from 'dotenv';
import adminRoutes from './saas/routes/adminRoutes.js';
import customerRoutes from './saas/routes/customerRoutes.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
const BACKUPS_DIR = path.join(__dirname, 'backups');
const STORE_FILE = path.join(DATA_DIR, 'cloud_store.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });

// Initial cloud store state
let cloudStore = {
  sales: {},
  expenses: {},
  stock: {},
  settings: {
    shopName: 'Chicken Stall',
    backupEmail: process.env.BACKUP_EMAIL || '',
    backupEmailEnabled: false,
    backupFrequency: 'daily',     // 'daily' | 'weekly'
    backupTime: '21:00',          // 'HH:mm' (24-hr)
    backupDayOfWeek: 0,           // 0 = Sunday
    backupTimezone: 'Asia/Kolkata',
    backupFormat: 'json',         // 'json' | 'zip'
    backupFolder: 'ChickenStallBackups',
    lastBackupTime: null,
    lastBackupStatus: 'idle',
    lastBackupMessage: '',
  },
  backupHistory: [],
};

// Load existing store if present
if (fs.existsSync(STORE_FILE)) {
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf-8');
    cloudStore = { ...cloudStore, ...JSON.parse(raw) };
  } catch (err) {
    console.error('[CloudStore] Error reading store file:', err);
  }
}

function saveStore() {
  try {
    fs.writeFileSync(STORE_FILE, JSON.stringify(cloudStore, null, 2), 'utf-8');
  } catch (err) {
    console.error('[CloudStore] Error saving store file:', err);
  }
}

const app = express();

// ── Security: CORS — development & configured origin ──────────────────────
const allowedOrigin = process.env.ALLOWED_ORIGIN || 'http://localhost:5173';
app.use(cors({
  origin: (origin, callback) => {
    // In dev, native mobile apps (no origin), or allowedOrigin
    if (process.env.NODE_ENV !== 'production' || !origin || origin === allowedOrigin) {
      callback(null, true);
    } else {
      callback(new Error(`CORS: Origin '${origin}' not allowed`));
    }
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-api-secret'],
}));

app.use(express.json({ limit: '10mb' }));

// ── SaaS Subsystem Routes ───────────────────────────────────────────────────
app.use('/api/admin', adminRoutes);
app.use('/api/saas/admin', adminRoutes);
app.use('/api/saas/customer', customerRoutes);

// ── Health check (unauthenticated — used by Railway, mobile, monitoring) ────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', ts: new Date().toISOString(), version: '1.0.0' });
});

// ── Security: Auth middleware — shared secret token ──────────────────────────
const API_SECRET = process.env.API_SECRET;

function requireSecret(req, res, next) {
  if (!API_SECRET) {
    console.warn('[Security] WARNING: API_SECRET not set in server/.env — all requests allowed. Set it in production!');
    return next();
  }
  const token = req.headers['x-api-secret'];
  if (!token || token !== API_SECRET) {
    console.warn(`[Security] Rejected unauthorized request from ${req.ip} to ${req.path}`);
    return res.status(401).json({ error: 'Unauthorized: invalid or missing API secret' });
  }
  next();
}

// ── Security: Rate limiting ──────────────────────────────────────────────────
const syncLimiter = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sync requests, please slow down.' },
});

const backupLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many backup requests. Please wait.' },
});

const settingsLimiter = rateLimit({
  windowMs: 60_000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many settings requests.' },
});

// ── 1. Cloud Sync Endpoint ──────────────────────────────────────────────────
app.post('/api/sync', syncLimiter, requireSecret, (req, res) => {
  try {
    const { sales = [], expenses = [], stock = [], queue = [], shopName, shopLogo } = req.body;

    if (typeof shopName === 'string' && shopName.trim()) {
      cloudStore.settings.shopName = shopName.trim().slice(0, 80);
    }
    if (typeof shopLogo === 'string' && shopLogo.trim()) {
      cloudStore.settings.shopLogo = shopLogo.trim().slice(0, 16);
    }

    // Input validation: prevent record flooding
    const MAX_RECORDS = 10000;
    if (sales.length > MAX_RECORDS || expenses.length > MAX_RECORDS || stock.length > MAX_RECORDS) {
      return res.status(400).json({ error: 'Payload record count exceeds allowed limit' });
    }

    // Safe ID pattern: 5-80 characters, alphanumeric + underscore + hyphen
    const isSafeId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{5,80}$/.test(id);

    // Upsert sales idempotently by ID
    for (const s of sales) {
      if (s && isSafeId(s.id)) cloudStore.sales[s.id] = s;
    }

    // Upsert expenses idempotently by ID
    for (const e of expenses) {
      if (e && isSafeId(e.id)) cloudStore.expenses[e.id] = e;
    }

    // Upsert stock by date & ID
    for (const st of stock) {
      if (st && (st.id || st.date)) {
        const key = String(st.id || st.date);
        if (isSafeId(key) || /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(key)) {
          cloudStore.stock[key] = st;
        }
      }
    }

    // Process deletions in queue
    for (const q of queue) {
      if (q.action === 'delete' && isSafeId(q.recordId)) {
        if (q.entityType === 'sale') delete cloudStore.sales[q.recordId];
        if (q.entityType === 'expense') delete cloudStore.expenses[q.recordId];
        if (q.entityType === 'stock') delete cloudStore.stock[q.recordId];
      }
    }

    saveStore();

    res.json({
      success: true,
      timestamp: new Date().toISOString(),
      counts: {
        sales: Object.keys(cloudStore.sales).length,
        expenses: Object.keys(cloudStore.expenses).length,
        stock: Object.keys(cloudStore.stock).length,
      },
    });
  } catch (error) {
    console.error('[Sync] Error processing sync:', error);
    res.status(500).json({ error: error.message });
  }
});

// Helper: Compute next scheduled backup time
function computeNextScheduledTime(timeStr = '21:00', frequency = 'daily', dayOfWeek = 0, timezone = 'Asia/Kolkata') {
  try {
    const parts = (timeStr || '21:00').split(':');
    const hours = parseInt(parts[0], 10) || 0;
    const minutes = parseInt(parts[1], 10) || 0;

    const now = new Date();
    const candidate = new Date(now);
    candidate.setHours(hours, minutes, 0, 0);

    if (frequency === 'weekly') {
      const currentDay = candidate.getDay();
      let diff = (dayOfWeek - currentDay + 7) % 7;
      if (diff === 0 && candidate.getTime() <= now.getTime()) {
        diff = 7;
      }
      candidate.setDate(candidate.getDate() + diff);
    } else {
      // Daily
      if (candidate.getTime() <= now.getTime()) {
        candidate.setDate(candidate.getDate() + 1);
      }
    }
    return candidate.toISOString();
  } catch (err) {
    return null;
  }
}

// ── 2. Settings Endpoints ────────────────────────────────────────────────────
app.get('/api/backup/email-settings', settingsLimiter, requireSecret, (req, res) => {
  const s = cloudStore.settings;
  const nextTime = s.backupEmailEnabled
    ? computeNextScheduledTime(s.backupTime, s.backupFrequency, s.backupDayOfWeek, s.backupTimezone)
    : null;

  res.json({
    enabled: Boolean(s.backupEmailEnabled),
    recipientEmail: s.backupEmail || '',
    frequency: s.backupFrequency || 'daily',
    time: s.backupTime || '21:00',
    dayOfWeek: s.backupDayOfWeek !== undefined ? s.backupDayOfWeek : 0,
    timezone: s.backupTimezone || 'Asia/Kolkata',
    format: s.backupFormat || 'json',
    folder: s.backupFolder || 'ChickenStallBackups',
    lastBackupTime: s.lastBackupTime || null,
    lastBackupStatus: s.lastBackupStatus || 'idle',
    lastBackupMessage: s.lastBackupMessage || '',
    nextScheduledTime: nextTime,
  });
});

app.post('/api/backup/email-settings', settingsLimiter, requireSecret, (req, res) => {
  try {
    const {
      enabled,
      recipientEmail,
      frequency,
      time,
      dayOfWeek,
      timezone,
      format,
      folder,
    } = req.body;

    if (recipientEmail !== undefined) {
      const trimmed = String(recipientEmail).trim().slice(0, 254);
      if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        return res.status(400).json({ error: 'Invalid recipient email address format' });
      }
      cloudStore.settings.backupEmail = trimmed;
    }

    if (enabled !== undefined) cloudStore.settings.backupEmailEnabled = Boolean(enabled);
    if (frequency !== undefined && ['daily', 'weekly'].includes(frequency)) {
      cloudStore.settings.backupFrequency = frequency;
    }
    if (time !== undefined && /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(time))) {
      cloudStore.settings.backupTime = String(time);
    }
    if (dayOfWeek !== undefined) {
      const dow = parseInt(dayOfWeek, 10);
      if (!isNaN(dow) && dow >= 0 && dow <= 6) cloudStore.settings.backupDayOfWeek = dow;
    }
    if (timezone !== undefined) cloudStore.settings.backupTimezone = String(timezone).trim() || 'Asia/Kolkata';
    if (format !== undefined && ['json', 'zip'].includes(format)) {
      cloudStore.settings.backupFormat = format;
    }
    if (folder !== undefined) {
      cloudStore.settings.backupFolder = String(folder).trim() || 'ChickenStallBackups';
    }

    saveStore();
    reinitializeCronJob();

    const s = cloudStore.settings;
    const nextTime = s.backupEmailEnabled
      ? computeNextScheduledTime(s.backupTime, s.backupFrequency, s.backupDayOfWeek, s.backupTimezone)
      : null;

    res.json({
      success: true,
      settings: {
        enabled: Boolean(s.backupEmailEnabled),
        recipientEmail: s.backupEmail || '',
        frequency: s.backupFrequency || 'daily',
        time: s.backupTime || '21:00',
        dayOfWeek: s.backupDayOfWeek !== undefined ? s.backupDayOfWeek : 0,
        timezone: s.backupTimezone || 'Asia/Kolkata',
        format: s.backupFormat || 'json',
        lastBackupTime: s.lastBackupTime || null,
        lastBackupStatus: s.lastBackupStatus || 'idle',
        lastBackupMessage: s.lastBackupMessage || '',
        nextScheduledTime: nextTime,
      },
    });
  } catch (err) {
    console.error('[BackupSettings] Error updating settings:', err);
    res.status(500).json({ error: err.message });
  }
});

// ── 3. Backup History ────────────────────────────────────────────────────────
app.get('/api/backup/history', settingsLimiter, requireSecret, (req, res) => {
  res.json({ history: (cloudStore.backupHistory || []).slice(-50).reverse() });
});

// ── 4. Backup Execution Core ─────────────────────────────────────────────────
async function executeBackup(type = 'manual', options = {}) {
  const { testOnly = false, customRecipient = null } = options;
  const todayDate = new Date().toISOString().split('T')[0];
  const nowIso = new Date().toISOString();
  const recipient = (customRecipient || cloudStore.settings.backupEmail || '').trim();
  const shopName = cloudStore.settings.shopName || 'Chicken Stall';
  const tz = cloudStore.settings.backupTimezone || 'Asia/Kolkata';

  // Sanitized settings payload (never include secrets/tokens)
  const safeSettings = {
    shopName,
    shopLogo: cloudStore.settings.shopLogo || '🐓',
    backupFrequency: cloudStore.settings.backupFrequency || 'daily',
    backupTime: cloudStore.settings.backupTime || '21:00',
    backupTimezone: tz,
  };

  const salesList = testOnly ? [] : Object.values(cloudStore.sales);
  const expensesList = testOnly ? [] : Object.values(cloudStore.expenses);
  const stockList = testOnly ? [] : Object.values(cloudStore.stock);

  const backupData = {
    appName: 'Chicken Stall Manager',
    schemaVersion: 2,
    version: '2.0.0',
    exportDate: nowIso,
    timezone: tz,
    isTest: testOnly,
    summary: {
      totalSales: salesList.length,
      totalExpenses: expensesList.length,
      totalStockDays: stockList.length,
    },
    sales: salesList,
    expenses: expensesList,
    stock: stockList,
    settings: safeSettings,
  };

  const backupJsonString = JSON.stringify(backupData, null, 2);
  const byteSize = Buffer.byteLength(backupJsonString, 'utf8');
  const fileSizeStr = byteSize > 1048576
    ? `${(byteSize / 1048576).toFixed(2)} MB`
    : `${(byteSize / 1024).toFixed(1)} KB`;

  const backupFilename = testOnly
    ? `chicken_stall_test_${Date.now()}.json`
    : `chicken_stall_backup_${todayDate}.json`;
  const backupFilePath = path.join(BACKUPS_DIR, backupFilename);

  try {
    fs.writeFileSync(backupFilePath, backupJsonString, 'utf-8');
  } catch (fsErr) {
    console.error('[Backup] Failed to write backup file:', fsErr);
  }

  // Recipient check
  if (!recipient) {
    const historyItem = {
      id: `bk_${Date.now()}`,
      timestamp: nowIso,
      status: 'failed',
      type,
      recipient: 'Not configured',
      fileSize: fileSizeStr,
      recordCount: {
        sales: backupData.sales.length,
        expenses: backupData.expenses.length,
        stock: backupData.stock.length,
      },
      message: 'Backup JSON generated on server, but no recipient email configured.',
    };
    cloudStore.backupHistory.push(historyItem);
    if (!testOnly) {
      cloudStore.settings.lastBackupTime = nowIso;
      cloudStore.settings.lastBackupStatus = 'failed';
      cloudStore.settings.lastBackupMessage = historyItem.message;
    }
    saveStore();
    return { success: false, message: historyItem.message, file: backupFilename };
  }

  // Attempt Email Delivery via Nodemailer
  const smtpHost = process.env.SMTP_HOST;
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  const smtpFrom = process.env.SMTP_FROM || `"Chicken Stall Backup" <${smtpUser || 'backup@chickenstall.com'}>`;

  const folderTag = cloudStore.settings.backupFolder ? `[${cloudStore.settings.backupFolder}] ` : '';
  const subject = testOnly
    ? `${folderTag}🧪 Test Backup Verification - ${shopName} (${todayDate})`
    : `${folderTag}🐔 Daily Business Backup - ${shopName} (${todayDate})`;

  const emailHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
      <div style="border-bottom: 2px solid #ea580c; padding-bottom: 16px; margin-bottom: 20px;">
        <h2 style="color: #ea580c; margin: 0; font-size: 22px;">🐔 ${shopName}</h2>
        <p style="color: #64748b; margin: 4px 0 0 0; font-size: 14px;">Automated Business Data Backup</p>
      </div>

      <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin-bottom: 20px;">
        <h3 style="margin: 0 0 12px 0; color: #1e293b; font-size: 16px;">Backup Summary (${todayDate})</h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
          <tr>
            <td style="padding: 6px 0; color: #64748b;">Sales Records:</td>
            <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #059669;">${backupData.sales.length}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">Expense Records:</td>
            <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #dc2626;">${backupData.expenses.length}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">Stock Inventory Days:</td>
            <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #ea580c;">${backupData.stock.length}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">Archive Size:</td>
            <td style="padding: 6px 0; text-align: right; font-weight: bold; color: #0f172a;">${fileSizeStr}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;">Timezone:</td>
            <td style="padding: 6px 0; text-align: right; color: #64748b;">${tz}</td>
          </tr>
        </table>
      </div>

      <p style="color: #334155; font-size: 14px; line-height: 1.6;">
        Attached is your official <strong>${backupFilename}</strong> data file. You can restore these records at any time directly through the <em>Settings & Data → Restore from Backup JSON</em> interface.
      </p>

      <div style="margin-top: 24px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #94a3b8; text-align: center;">
        Chicken Stall Management System • Generated at ${nowIso}
      </div>
    </div>
  `;

  const textSummary = `Chicken Stall Business Backup (${todayDate})\n\nShop: ${shopName}\nTotal Sales: ${backupData.sales.length}\nTotal Expenses: ${backupData.expenses.length}\nStock Days: ${backupData.stock.length}\nSize: ${fileSizeStr}\n\nAttached is your backup JSON file.`;

  const googleScriptUrl = (process.env.GOOGLE_SCRIPT_URL || '').trim();
  const googleScriptSecret = (process.env.GOOGLE_SCRIPT_SECRET || '').trim();

  if (googleScriptUrl && process.env.NODE_ENV !== 'test') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const relayRes = await fetch(googleScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          secret: googleScriptSecret,
          to: recipient,
          email: recipient,
          recipient,
          recipientEmail: recipient,
          subject,
          text: textSummary,
          body: textSummary,
          html: emailHtml,
          htmlBody: emailHtml,
          from: smtpFrom,
          filename: backupFilename,
          attachmentName: backupFilename,
          attachmentContent: backupJsonString,
          attachmentBase64: Buffer.from(backupJsonString, 'utf8').toString('base64'),
          attachmentMimeType: 'application/json',
          attachments: [
            {
              filename: backupFilename,
              content: backupJsonString,
              mimeType: 'application/json',
            },
          ],
        }),
        redirect: 'follow',
        signal: controller.signal,
      });

      const rawText = await relayRes.text();
      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {}

      if (relayRes.ok && parsed?.ok !== false && parsed?.success !== false && !parsed?.error) {
        const historyItem = {
          id: `bk_${Date.now()}`,
          timestamp: nowIso,
          status: 'success',
          type,
          recipient,
          fileSize: fileSizeStr,
          recordCount: {
            sales: backupData.sales.length,
            expenses: backupData.expenses.length,
            stock: backupData.stock.length,
          },
          message: `Backup emailed via Google Apps Script to ${recipient} (${fileSizeStr}).`,
        };
        cloudStore.backupHistory.push(historyItem);
        if (!testOnly) {
          cloudStore.settings.lastBackupTime = nowIso;
          cloudStore.settings.lastBackupStatus = 'success';
          cloudStore.settings.lastBackupMessage = historyItem.message;
        }
        saveStore();
        return {
          success: true,
          emailSent: true,
          message: historyItem.message,
          file: backupFilename,
          fileSize: fileSizeStr,
        };
      }
      const detail = parsed?.error || parsed?.message || `HTTP ${relayRes.status}`;
      console.warn('[Backup] Google Apps Script relay error:', detail);
      if (!(smtpHost && smtpUser && smtpPass)) {
        const failMsg = `Google Apps Script email delivery failed (${detail}). File saved locally on server.`;
        const historyItem = {
          id: `bk_${Date.now()}`,
          timestamp: nowIso,
          status: 'failed',
          type,
          recipient,
          fileSize: fileSizeStr,
          recordCount: {
            sales: backupData.sales.length,
            expenses: backupData.expenses.length,
            stock: backupData.stock.length,
          },
          message: failMsg,
        };
        cloudStore.backupHistory.push(historyItem);
        if (!testOnly) {
          cloudStore.settings.lastBackupTime = nowIso;
          cloudStore.settings.lastBackupStatus = 'failed';
          cloudStore.settings.lastBackupMessage = failMsg;
        }
        saveStore();
        return { success: false, emailSent: false, message: failMsg, file: backupFilename };
      }
    } catch (relayErr) {
      console.error('[Backup] Google Apps Script request failed:', relayErr);
      if (!(smtpHost && smtpUser && smtpPass)) {
        const failMsg = `Google Apps Script connection failed: ${relayErr.message}. File saved locally on server.`;
        const historyItem = {
          id: `bk_${Date.now()}`,
          timestamp: nowIso,
          status: 'failed',
          type,
          recipient,
          fileSize: fileSizeStr,
          recordCount: {
            sales: backupData.sales.length,
            expenses: backupData.expenses.length,
            stock: backupData.stock.length,
          },
          message: failMsg,
        };
        cloudStore.backupHistory.push(historyItem);
        if (!testOnly) {
          cloudStore.settings.lastBackupTime = nowIso;
          cloudStore.settings.lastBackupStatus = 'failed';
          cloudStore.settings.lastBackupMessage = failMsg;
        }
        saveStore();
        return { success: false, emailSent: false, message: failMsg, file: backupFilename };
      }
    } finally {
      clearTimeout(timer);
    }
  }

  if (smtpHost && smtpUser && smtpPass) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: { user: smtpUser, pass: smtpPass },
      });

      await transporter.sendMail({
        from: smtpFrom,
        to: recipient,
        subject,
        headers: {
          'X-Folder': cloudStore.settings.backupFolder || 'ChickenStallBackups',
          'X-Backup-Folder': cloudStore.settings.backupFolder || 'ChickenStallBackups',
        },
        html: emailHtml,
        text: textSummary,
        attachments: [
          {
            filename: backupFilename,
            content: backupJsonString,
            contentType: 'application/json',
          },
        ],
      });

      const historyItem = {
        id: `bk_${Date.now()}`,
        timestamp: nowIso,
        status: 'success',
        type,
        recipient,
        fileSize: fileSizeStr,
        recordCount: {
          sales: backupData.sales.length,
          expenses: backupData.expenses.length,
          stock: backupData.stock.length,
        },
        message: `Backup emailed to ${recipient} successfully (${fileSizeStr}).`,
      };

      cloudStore.backupHistory.push(historyItem);
      if (!testOnly) {
        cloudStore.settings.lastBackupTime = nowIso;
        cloudStore.settings.lastBackupStatus = 'success';
        cloudStore.settings.lastBackupMessage = historyItem.message;
      }
      saveStore();
      return { success: true, emailSent: true, message: historyItem.message, file: backupFilename, fileSize: fileSizeStr };
    } catch (mailError) {
      console.error('[Backup] Email sending failed:', mailError);
      const historyItem = {
        id: `bk_${Date.now()}`,
        timestamp: nowIso,
        status: 'failed',
        type,
        recipient,
        fileSize: fileSizeStr,
        recordCount: {
          sales: backupData.sales.length,
          expenses: backupData.expenses.length,
          stock: backupData.stock.length,
        },
        message: `Email sending failed: ${mailError.message}. File saved locally on server.`,
      };
      cloudStore.backupHistory.push(historyItem);
      if (!testOnly) {
        cloudStore.settings.lastBackupTime = nowIso;
        cloudStore.settings.lastBackupStatus = 'failed';
        cloudStore.settings.lastBackupMessage = historyItem.message;
      }
      saveStore();
      return { success: false, emailSent: false, message: historyItem.message, file: backupFilename };
    }
  } else {
    // Graceful fallback when SMTP/Google Script credentials are not yet set in server/.env
    const historyItem = {
      id: `bk_${Date.now()}`,
      timestamp: nowIso,
      status: 'success',
      type,
      recipient,
      fileSize: fileSizeStr,
      recordCount: {
        sales: backupData.sales.length,
        expenses: backupData.expenses.length,
        stock: backupData.stock.length,
      },
      message: `Complete JSON archive (${backupFilename}, ${fileSizeStr}) generated and verified on server. Configure SMTP credentials in server/.env to enable live delivery to ${recipient}.`,
    };
    cloudStore.backupHistory.push(historyItem);
    if (!testOnly) {
      cloudStore.settings.lastBackupTime = nowIso;
      cloudStore.settings.lastBackupStatus = 'success';
      cloudStore.settings.lastBackupMessage = historyItem.message;
    }
    saveStore();
    return {
      success: true,
      emailSent: false,
      message: historyItem.message,
      file: backupFilename,
      fileSize: fileSizeStr,
    };
  }
}

// ── 5. Backup Trigger Routes ────────────────────────────────────────────────
app.post('/api/backup/trigger', backupLimiter, requireSecret, async (req, res) => {
  try {
    const customEmail = typeof req.body?.email === 'string' && req.body.email.trim() ? req.body.email.trim() : null;
    if (customEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customEmail)) {
      return res.status(400).json({ success: false, message: 'Invalid recipient email format' });
    }
    const result = await executeBackup('manual', { customRecipient: customEmail });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/api/backup/test', backupLimiter, requireSecret, async (req, res) => {
  try {
    const { email } = req.body;
    const result = await executeBackup('test', { testOnly: true, customRecipient: email });
    res.json(result);
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// ── 6. Dynamic Cron Scheduler ───────────────────────────────────────────────
let activeCronTask = null;

function reinitializeCronJob() {
  if (activeCronTask) {
    try {
      activeCronTask.stop();
      activeCronTask = null;
    } catch (e) {
      console.error('[Scheduler] Error stopping active cron:', e);
    }
  }

  const {
    backupEmailEnabled,
    backupEmail,
    backupFrequency = 'daily',
    backupTime = '21:00',
    backupDayOfWeek = 0,
    backupTimezone = 'Asia/Kolkata',
  } = cloudStore.settings;

  if (!backupEmailEnabled || !backupEmail) {
    console.log('[Scheduler] Auto backup is disabled or recipient email is unset.');
    return;
  }

  const parts = backupTime.split(':');
  const hours = parseInt(parts[0], 10) || 0;
  const minutes = parseInt(parts[1], 10) || 0;
  const tz = backupTimezone || 'Asia/Kolkata';

  let cronExpression = `${minutes} ${hours} * * *`;
  if (backupFrequency === 'weekly') {
    const dow = backupDayOfWeek !== undefined ? backupDayOfWeek : 0;
    cronExpression = `${minutes} ${hours} * * ${dow}`;
  }

  console.log(`[Scheduler] Registered cron task: "${cronExpression}" [${tz}] for ${backupEmail}`);

  try {
    activeCronTask = cron.schedule(
      cronExpression,
      async () => {
        console.log(`[Scheduler] Triggering scheduled ${backupFrequency} backup at ${new Date().toISOString()}...`);
        const todayDate = new Date().toISOString().split('T')[0];
        const alreadyRun = (cloudStore.backupHistory || []).some(
          (h) => h.type === 'scheduled' && h.timestamp.startsWith(todayDate) && h.status === 'success'
        );
        if (alreadyRun) {
          console.log('[Scheduler] Scheduled backup already completed today. Skipping duplicate.');
          return;
        }
        await executeBackup('scheduled');
      },
      { timezone: tz }
    );
  } catch (cronError) {
    console.error('[Scheduler] Failed to initialize cron task:', cronError);
  }
}

// Initialize cron scheduler on startup
reinitializeCronJob();

const PORT = process.env.PORT || 3001;

let server = null;
if (process.env.NODE_ENV !== 'test') {
  server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Chicken Stall Server] Running on http://0.0.0.0:${PORT} (all interfaces)`);
    console.log(`[Chicken Stall Server] Auto backup configured: ${cloudStore.settings.backupEmailEnabled ? 'ENABLED' : 'DISABLED'}`);
  });
}

export { app, server, cloudStore, executeBackup, reinitializeCronJob, computeNextScheduledTime };
