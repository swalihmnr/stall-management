import { useEffect, useRef, useState } from 'react';
import { subscriptionApi, getOrCreateWebDeviceId } from '../services/subscriptionApi';

interface Props {
  shopName?: string;
  onSuccess: (authData: any) => void | Promise<void>;
  onError: (msg: string) => void;
  disabled?: boolean;
}

declare global {
  interface Window {
    google?: any;
  }
}

export function GoogleSignInButton({ shopName, onSuccess, onError, disabled }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string>(() =>
    String((import.meta as any).env?.VITE_GOOGLE_CLIENT_ID || '').trim()
  );
  const [busy, setBusy] = useState(false);

  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const shopNameRef = useRef(shopName);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;
  shopNameRef.current = shopName;

  useEffect(() => {
    if (clientId) return;
    let active = true;
    subscriptionApi
      .getAuthProviders()
      .then((res) => {
        if (active && res?.googleWebClientId) {
          setClientId(res.googleWebClientId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [clientId]);

  useEffect(() => {
    if (!clientId || !containerRef.current) return;

    let cancelled = false;
    let attempts = 0;

    const tryInit = () => {
      if (cancelled || !containerRef.current) return;
      const gsi = window.google?.accounts?.id;
      if (!gsi) {
        if (attempts < 25) {
          attempts += 1;
          setTimeout(tryInit, 250);
        }
        return;
      }

      gsi.initialize({
        client_id: clientId,
        callback: async (response: { credential?: string }) => {
          if (!response?.credential) {
            onErrorRef.current('Google sign-in did not return a credential.');
            return;
          }
          setBusy(true);
          try {
            const data = await subscriptionApi.loginWithGoogle({
              idToken: response.credential,
              shopName: shopNameRef.current?.trim() || undefined,
              deviceIdentifier: getOrCreateWebDeviceId(),
            });
            await onSuccessRef.current(data);
          } catch (err: any) {
            onErrorRef.current(err?.message || 'Google Sign-In failed.');
          } finally {
            setBusy(false);
          }
        },
      });

      containerRef.current.innerHTML = '';
      gsi.renderButton(containerRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with',
        shape: 'pill',
      });
    };

    tryInit();
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className={`space-y-2.5 ${disabled || busy ? 'opacity-60 pointer-events-none' : ''}`}>
      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
        <span className="shrink mx-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Or
        </span>
        <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
      </div>
      <div className="flex justify-center">
        <div ref={containerRef} className="min-h-[40px] flex items-center justify-center" />
      </div>
    </div>
  );
}

