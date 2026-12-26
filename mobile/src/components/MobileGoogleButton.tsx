import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import {
  mobileSubscriptionApi,
  getOrCreateMobileDeviceId,
} from '../services/subscriptionApi';

WebBrowser.maybeCompleteAuthSession();

interface Props {
  shopName?: string;
  onSuccess: (authData: any) => void | Promise<void>;
  onError: (msg: string) => void;
  disabled?: boolean;
}

function GoogleButtonInner({
  webClientId,
  androidClientId,
  iosClientId,
  shopName,
  onSuccess,
  onError,
  disabled,
}: Props & { webClientId?: string; androidClientId?: string; iosClientId?: string }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

  const onSuccessRef = useRef(onSuccess);
  const onErrorRef = useRef(onError);
  const shopNameRef = useRef(shopName);
  onSuccessRef.current = onSuccess;
  onErrorRef.current = onError;
  shopNameRef.current = shopName;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || webClientId || undefined,
    iosClientId: iosClientId || webClientId || undefined,
  });

  useEffect(() => {
    if (!response) return;
    if (response.type === 'success') {
      const idToken = response.authentication?.idToken || response.params?.id_token;
      const accessToken = response.authentication?.accessToken || response.params?.access_token;
      if (!idToken && !accessToken) {
        onErrorRef.current('Google sign-in did not return a valid token.');
        return;
      }

      (async () => {
        setBusy(true);
        try {
          const deviceId = await getOrCreateMobileDeviceId();
          const data = await mobileSubscriptionApi.loginWithGoogle({
            ...(idToken ? { idToken } : {}),
            ...(accessToken ? { accessToken } : {}),
            shopName: shopNameRef.current?.trim() || undefined,
            deviceIdentifier: deviceId,
          });
          await onSuccessRef.current(data);
        } catch (err: any) {
          onErrorRef.current(err?.message || 'Google Sign-In failed.');
        } finally {
          setBusy(false);
        }
      })();
    } else if (response.type === 'error') {
      onErrorRef.current(response.error?.message || 'Google Sign-In cancelled or failed.');
    }
  }, [response]);

  return (
    <View style={styles.wrap}>
      <View style={styles.dividerRow}>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
        <Text style={[styles.dividerText, { color: colors.textSubtle }]}>OR</Text>
        <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
      </View>

      <TouchableOpacity
        style={[
          styles.googleBtn,
          {
            backgroundColor: colors.cardElevated,
            borderColor: colors.border,
            opacity: !request || disabled || busy ? 0.6 : 1,
          },
        ]}
        onPress={() => promptAsync()}
        disabled={!request || disabled || busy}
        activeOpacity={0.85}
      >
        {busy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <>
            <MaterialCommunityIcons name="google" size={18} color="#ea4335" />
            <Text style={[styles.googleBtnText, { color: colors.text }]}>
              Continue with Google
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

export function MobileGoogleButton(props: Props) {
  const [webClientId, setWebClientId] = useState<string>(() =>
    String(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || '').trim()
  );
  const [androidClientId, setAndroidClientId] = useState<string>(() =>
    String(process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '').trim()
  );
  const iosClientId = String(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || '').trim();

  useEffect(() => {
    if (webClientId && androidClientId) return;
    let active = true;
    mobileSubscriptionApi
      .getAuthProviders()
      .then((res) => {
        if (!active || !res) return;
        if (!webClientId && res.googleWebClientId) {
          setWebClientId(res.googleWebClientId);
        }
        if (!androidClientId && res.googleAndroidClientId) {
          setAndroidClientId(res.googleAndroidClientId);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [webClientId, androidClientId]);

  if (!webClientId && !androidClientId && !iosClientId) {
    return null;
  }

  return (
    <GoogleButtonInner
      {...props}
      webClientId={webClientId}
      androidClientId={androidClientId}
      iosClientId={iosClientId}
    />
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 10,
    marginTop: 4,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  dividerText: {
    fontSize: 10,
    fontWeight: '800',
  },
  googleBtn: {
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  googleBtnText: {
    fontSize: 13,
    fontWeight: '800',
  },
});

