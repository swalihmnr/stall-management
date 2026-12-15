import { NativeModules, Platform } from 'react-native';
import { getSetting } from '../database/settingsRepo';

/**
 * Automatically resolves the host IP of the machine running Metro/Expo.
 * When running in development, Metro loads the JS bundle from
 * http://<your-pc-ip>:8081/..., which reveals the local IP of your PC.
 */
export function getAutoDetectedHost(): string | null {
  try {
    const scriptURL: string | undefined = NativeModules.SourceCode?.scriptURL;
    if (scriptURL) {
      // Supports http://, https://, and exp:// bundle URLs
      const matches = scriptURL.match(/(?:https?|exp):\/\/([^/:]+)(?::\d+)?/i);
      if (matches && matches[1]) {
        const host = matches[1];
        if (
          host !== 'localhost' &&
          host !== '127.0.0.1' &&
          !host.endsWith('.exp.direct') &&
          !host.includes('ngrok') &&
          !host.includes('loca.lt')
        ) {
          return host;
        }
      }
    }
  } catch {}
  return null;
}

/**
 * Returns a sane default backend server URL based on the environment.
 */
export function getDefaultApiUrl(): string {
  // 1. Environment variable if explicitly baked in build (Production / Custom)
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }

  // 2. Auto-detect from Metro packager IP if running LAN dev bundle
  const autoHost = getAutoDetectedHost();
  if (autoHost) {
    return `http://${autoHost}:3001`;
  }

  return '';
}

/**
 * Resolves the active API URL from stored user settings or auto-detection.
 */
export async function getResolvedApiUrl(): Promise<string> {
  const storedUrl = (await getSetting('apiUrl', '')).trim().replace(/\/$/, '');
  const autoHost = getAutoDetectedHost();

  // If an old emulator default was saved previously, override with live Metro LAN IP on physical devices
  if (storedUrl && storedUrl !== 'http://10.0.2.2:3001') {
    return storedUrl;
  }

  if (autoHost) {
    return `http://${autoHost}:3001`;
  }

  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }

  return storedUrl || '';
}

/**
 * API Secret is optional and fetched from user settings or environment,
 * never hardcoded in production source code.
 */
export function getDefaultApiSecret(): string {
  return process.env.EXPO_PUBLIC_API_SECRET || '';
}

export async function getResolvedApiSecret(): Promise<string> {
  const stored = (await getSetting('apiSecret', '')).trim();
  return stored || getDefaultApiSecret();
}

export const DEFAULT_PRODUCTION_SUBSCRIPTION_URL =
  'https://chicken-stall-license-server.onrender.com';

/**
 * Resolves the centralized Subscription & Licensing backend URL.
 * Priority: user override in Settings -> EXPO_PUBLIC_SUBSCRIPTION_API_URL -> live Render HTTPS URL.
 */
export async function getSubscriptionApiUrl(): Promise<string> {
  const explicit = (await getSetting('subscriptionApiUrl', '')).trim();
  if (explicit) {
    return explicit.replace(/\/$/, '');
  }

  if (process.env.EXPO_PUBLIC_SUBSCRIPTION_API_URL) {
    return process.env.EXPO_PUBLIC_SUBSCRIPTION_API_URL.replace(/\/$/, '');
  }

  return DEFAULT_PRODUCTION_SUBSCRIPTION_URL;
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  url: string;
  latencyMs?: number;
  serverVersion?: string;
}

/**
 * Actively pings the backend server /api/health endpoint with a 6-second timeout.
 * Provides human-friendly diagnostics for network troubleshooting.
 */
/**
 * Actively pings the centralized Subscription & Licensing server (/api/v1/health)
 * with a 45-second timeout to allow Render Free Plan cold-start wakeups.
 */
export async function testSubscriptionConnection(customUrl?: string): Promise<ConnectionTestResult> {
  const targetUrl = (customUrl || (await getSubscriptionApiUrl())).replace(/\/$/, '');
  const startTime = Date.now();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(`${targetUrl}/api/v1/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const dbOk = data?.database?.connected;
      return {
        ok: true,
        message: `Connected to License Server (${latencyMs}ms)${dbOk ? ' • MongoDB Online' : ''}`,
        url: targetUrl,
        latencyMs,
        serverVersion: data?.service || 'subscription-server',
      };
    }
    return {
      ok: false,
      message: `License server returned HTTP ${res.status}`,
      url: targetUrl,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    const rawMsg = err?.message || String(err);
    return {
      ok: false,
      message:
        err?.name === 'AbortError'
          ? 'Timed out after 45s waiting for License Server (Render cold start or unreachable).'
          : rawMsg,
      url: targetUrl,
    };
  }
}

export async function testApiConnection(customUrl?: string): Promise<ConnectionTestResult> {
  const targetUrl = (customUrl || (await getResolvedApiUrl())).trim().replace(/\/$/, '');
  if (!/^https?:\/\/.+/i.test(targetUrl)) {
    return {
      ok: false,
      message: 'Private cloud sync server URL is not configured.',
      url: targetUrl,
    };
  }
  const startTime = Date.now();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const res = await fetch(`${targetUrl}/api/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const latencyMs = Date.now() - startTime;

    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      return {
        ok: true,
        message: `Successfully connected to server (${latencyMs}ms)`,
        url: targetUrl,
        latencyMs,
        serverVersion: data.version || '1.0.0',
      };
    } else {
      return {
        ok: false,
        message: `Server reachable but returned HTTP ${res.status}: ${res.statusText}`,
        url: targetUrl,
      };
    }
  } catch (err: any) {
    clearTimeout(timeoutId);
    const rawMsg = err?.message || String(err);

    let errorDetail = rawMsg;
    if (err.name === 'AbortError' || rawMsg.includes('aborted') || rawMsg.includes('timeout')) {
      errorDetail = 'Connection timed out after 6 seconds. Server did not respond. Check your IP and Wi-Fi connection.';
    } else if (rawMsg.includes('NoRouteToHostException')) {
      errorDetail = 'Host unreachable (NoRouteToHostException). Your phone cannot reach this IP address. Ensure your phone is connected to the same Wi-Fi router as your computer.';
    } else if (rawMsg.includes('ConnectException') || rawMsg.includes('ECONNREFUSED')) {
      errorDetail = 'Connection refused. No server is running on port 3001 at that IP address. Please start the server with "npm start" on your PC.';
    } else if (rawMsg.includes('CLEARTEXT') || rawMsg.includes('UnknownServiceException')) {
      errorDetail = 'Cleartext HTTP policy blocked the request. Ensure you have the latest updated APK with network security policy installed.';
    }

    return {
      ok: false,
      message: errorDetail,
      url: targetUrl,
    };
  }
}
