import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { getSetting, setSetting } from '../database/settingsRepo';

export type ThemeMode = 'light' | 'dark' | 'system';

export interface ThemeColors {
  primary: string;
  primaryLight: string;
  primaryDark: string;
  primaryBg: string;
  success: string;
  successLight: string;
  successBg: string;
  danger: string;
  dangerLight: string;
  dangerBg: string;
  warning: string;
  warningLight: string;
  warningBg: string;
  info: string;
  infoLight: string;
  infoBg: string;

  // Semantic surfaces
  background: string;
  card: string;
  cardElevated: string;
  cardSecondary: string;
  border: string;
  borderSubtle: string;

  // Typography
  text: string;
  textMuted: string;
  textSubtle: string;

  // Components & Inputs
  inputBg: string;
  inputBorder: string;
  navBg: string;
  navBorder: string;

  // Payment tags
  cash: string;
  cashBg: string;
  upi: string;
  upiBg: string;
}

const darkColors: ThemeColors = {
  primary: '#ea580c',       // Orange 600
  primaryLight: '#f97316',  // Orange 500
  primaryDark: '#c2410c',   // Orange 700
  primaryBg: '#431407',     // Dark orange tint

  success: '#10b981',       // Emerald 500
  successLight: '#34d399',  // Emerald 400
  successBg: '#064e3b',     // Deep emerald tint

  danger: '#ef4444',        // Red 500
  dangerLight: '#f87171',
  dangerBg: '#7f1d1d',      // Deep red tint

  warning: '#f59e0b',       // Amber 500
  warningLight: '#fbbf24',
  warningBg: '#451a03',

  info: '#3b82f6',          // Blue 500
  infoLight: '#60a5fa',
  infoBg: '#1e3a8a',

  background: '#0f172a',    // Slate 900
  card: '#1e293b',          // Slate 800
  cardElevated: '#334155',  // Slate 700
  cardSecondary: '#0b1120', // Slate 950
  border: '#334155',        // Slate 700
  borderSubtle: '#1e293b',

  text: '#f8fafc',          // Slate 50
  textMuted: '#94a3b8',     // Slate 400
  textSubtle: '#64748b',    // Slate 500

  inputBg: '#1e293b',
  inputBorder: '#334155',
  navBg: '#1e293b',
  navBorder: '#334155',

  cash: '#34d399',
  cashBg: '#064e3b',
  upi: '#a5b4fc',
  upiBg: '#312e81',
};

const lightColors: ThemeColors = {
  primary: '#ea580c',       // Orange 600
  primaryLight: '#f97316',
  primaryDark: '#c2410c',
  primaryBg: '#fff7ed',     // Light orange wash

  success: '#059669',       // Emerald 600
  successLight: '#10b981',
  successBg: '#ecfdf5',     // Soft emerald tint

  danger: '#dc2626',        // Red 600
  dangerLight: '#ef4444',
  dangerBg: '#fef2f2',

  warning: '#d97706',       // Amber 600
  warningLight: '#f59e0b',
  warningBg: '#fffbeb',

  info: '#2563eb',          // Blue 600
  infoLight: '#3b82f6',
  infoBg: '#eff6ff',

  background: '#f8fafc',    // Slate 50
  card: '#ffffff',          // Pure white
  cardElevated: '#f1f5f9',  // Slate 100
  cardSecondary: '#f8fafc',
  border: '#e2e8f0',        // Slate 200
  borderSubtle: '#f1f5f9',

  text: '#0f172a',          // Slate 900
  textMuted: '#64748b',     // Slate 500
  textSubtle: '#94a3b8',    // Slate 400

  inputBg: '#ffffff',
  inputBorder: '#cbd5e1',
  navBg: '#ffffff',
  navBorder: '#e2e8f0',

  cash: '#059669',
  cashBg: '#ecfdf5',
  upi: '#4f46e5',
  upiBg: '#eef2ff',
};

export const themeDesign = {
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
  },
  borderRadius: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    full: 9999,
  },
  typography: {
    hero: { fontSize: 36, fontWeight: '800' as const, letterSpacing: -1 },
    titleLg: { fontSize: 24, fontWeight: '800' as const, letterSpacing: -0.5 },
    title: { fontSize: 20, fontWeight: '700' as const },
    subtitle: { fontSize: 16, fontWeight: '600' as const },
    body: { fontSize: 14, fontWeight: '400' as const },
    bodyBold: { fontSize: 14, fontWeight: '700' as const },
    caption: { fontSize: 12, fontWeight: '500' as const },
    micro: { fontSize: 10, fontWeight: '700' as const, textTransform: 'uppercase' as const, letterSpacing: 0.5 },
    numberXl: { fontSize: 36, fontWeight: '800' as const, letterSpacing: -1 },
    numberLg: { fontSize: 24, fontWeight: '800' as const },
    numberMd: { fontSize: 18, fontWeight: '700' as const },
  },
  shadows: {
    sm: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.05,
      shadowRadius: 2,
      elevation: 2,
    },
    md: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.1,
      shadowRadius: 6,
      elevation: 4,
    },
    lg: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.15,
      shadowRadius: 10,
      elevation: 8,
    },
  },
};

interface ThemeContextType {
  colors: ThemeColors;
  spacing: typeof themeDesign.spacing;
  borderRadius: typeof themeDesign.borderRadius;
  typography: typeof themeDesign.typography;
  shadows: typeof themeDesign.shadows;
  themeMode: ThemeMode;
  isDark: boolean;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextType>({
  colors: darkColors,
  spacing: themeDesign.spacing,
  borderRadius: themeDesign.borderRadius,
  typography: themeDesign.typography,
  shadows: themeDesign.shadows,
  themeMode: 'dark',
  isDark: true,
  setThemeMode: async () => {},
  toggleTheme: async () => {},
});

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [themeMode, setThemeModeState] = useState<ThemeMode>('dark');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    async function loadTheme() {
      try {
        const saved = await getSetting('theme_mode', 'dark');
        if (saved === 'light' || saved === 'dark' || saved === 'system') {
          setThemeModeState(saved as ThemeMode);
        }
      } catch (e) {
        console.warn('Failed to load theme preference:', e);
      } finally {
        setLoaded(true);
      }
    }
    loadTheme();
  }, []);

  const setThemeMode = async (mode: ThemeMode) => {
    setThemeModeState(mode);
    try {
      await setSetting('theme_mode', mode);
    } catch (e) {
      console.warn('Failed to save theme preference:', e);
    }
  };

  const isDark = useMemo(() => {
    if (themeMode === 'system') {
      return systemScheme === 'dark';
    }
    return themeMode === 'dark';
  }, [themeMode, systemScheme]);

  const toggleTheme = async () => {
    const next: ThemeMode = isDark ? 'light' : 'dark';
    await setThemeMode(next);
  };

  const colors = isDark ? darkColors : lightColors;

  const value = useMemo(
    () => ({
      colors,
      spacing: themeDesign.spacing,
      borderRadius: themeDesign.borderRadius,
      typography: themeDesign.typography,
      shadows: themeDesign.shadows,
      themeMode,
      isDark,
      setThemeMode,
      toggleTheme,
    }),
    [colors, themeMode, isDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme() {
  return useContext(ThemeContext);
}

// Backwards-compatible export for static styles
export const theme = {
  colors: {
    ...darkColors,
    bgDark: darkColors.background,
    cardDark: darkColors.card,
    cardElevated: darkColors.cardElevated,
    borderDark: darkColors.border,
    textDark: darkColors.text,
    textMutedDark: darkColors.textMuted,
    bgLight: lightColors.background,
    cardLight: lightColors.card,
    borderLight: lightColors.border,
    textLight: lightColors.text,
    textMutedLight: lightColors.textMuted,
  },
  spacing: themeDesign.spacing,
  borderRadius: themeDesign.borderRadius,
  typography: themeDesign.typography,
};
