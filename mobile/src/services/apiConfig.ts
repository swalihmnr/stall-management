import { NativeModules, Platform } from 'react-native';
import { getSetting } from '../database/settingsRepo';

/**
 * Automatically resolves the host IP of the machine running Metro/Expo.
 * When running in Expo Go on a physical device, Metro loads the JS bundle
 * from http://<your-pc-ip>:8081/..., which reveals the local IP of your PC.
 */
export function getAutoDetectedHost(): string | null {
  try {
    const scriptURL: string | undefined = NativeModules.SourceCode?.scriptURL;
    if (scriptURL) {
      // Supports http://, https://, and exp:// bundle URLs in Expo Go
      const matches = scriptURL.match(/(?:https?|exp):\/\/([^/:]+)(?::\d+)?/i);
      if (matches && matches[1]) {
        const host = matches[1];
        if (host !== 'localhost' && host !== '127.0.0.1') {
          return host;
        }
      }
    }
  } catch {}
  return null;
}

/**
 * Returns a sane default backend server URL based on the running environment.
 */
export function getDefaultApiUrl(): string {
  // 1. If Expo Public Env URL is specified
  if (process.env.EXPO_PUBLIC_API_URL) {
    return process.env.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
  }

  // 2. Auto-detect from Expo packager IP (works out-of-the-box on physical phone via Expo Go)
  const autoHost = getAutoDetectedHost();
  if (autoHost) {
    return `http://${autoHost}:3001`;
  }

  // 3. Fallback to this development machine's local Wi-Fi IP
  return 'http://192.168.1.5:3001';
}

/**
 * Resolves the active API URL from stored user settings or auto-detection.
 */
export async function getResolvedApiUrl(): Promise<string> {
  const storedUrl = (await getSetting('apiUrl', '')).trim();

  // If user explicitly configured an external or custom URL, respect it
  if (storedUrl && storedUrl !== 'http://10.0.2.2:3001') {
    return storedUrl.replace(/\/$/, '');
  }

  // If storedUrl is empty or still points to the 10.0.2.2 emulator default,
  // check if we can auto-detect the PC's actual local Wi-Fi IP
  const autoHost = getAutoDetectedHost();
  if (autoHost) {
    return `http://${autoHost}:3001`;
  }

  return getDefaultApiUrl();
}

const DEFAULT_PRECONFIGURED_SECRET = '262265913de45eed6eeca7469ee86a63fa7c79bb43ef120e2dc55371e0f3c5d593c364b4787d5556';

export function getDefaultApiSecret(): string {
  return process.env.EXPO_PUBLIC_API_SECRET || DEFAULT_PRECONFIGURED_SECRET;
}

export async function getResolvedApiSecret(): Promise<string> {
  const stored = (await getSetting('apiSecret', '')).trim();
  return stored || getDefaultApiSecret();
}


