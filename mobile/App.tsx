import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  AppState,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from './src/theme';
import { runMigrations } from './src/database/migrations';
import { syncService, SyncState } from './src/services/syncService';
import { getAppSettings, getSetting, setSetting } from './src/database/settingsRepo';
import { getStockByDate, upsertStock } from './src/database/stockRepo';
import { getTodaySales } from './src/database/saleRepo';
import { computeBirdEstimates } from '../shared/src/calculations';
import { DailySalesBriefingModal } from './src/components/DailySalesBriefingModal';
import { FirstLaunchAuthScreen } from './src/components/FirstLaunchAuthScreen';
import {
  getSecureItem,
  notifyMobileSessionBlocked,
  SECURE_KEY_ACCESS_TOKEN,
  SETTING_KEY_BLOCKED_REASON,
  subscribeMobileSessionBlocked,
  syncMobileSessionAndLicense,
} from './src/services/subscriptionApi';
import { maybeRunMobileAutoEmailBackup } from './src/services/autoEmailBackup';

import { DashboardScreen } from './src/screens/DashboardScreen';
import { SalesScreen } from './src/screens/SalesScreen';
import { ExpensesScreen } from './src/screens/ExpensesScreen';
import { StockScreen } from './src/screens/StockScreen';
import { ReportsScreen } from './src/screens/ReportsScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { SubscriptionScreen } from './src/screens/SubscriptionScreen';

type Tab = 'dashboard' | 'sales' | 'expenses' | 'stock' | 'reports' | 'settings' | 'subscription';

function AppInner() {
  const { colors, isDark, toggleTheme } = useTheme();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [isDbReady, setIsDbReady] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [licenseAlert, setLicenseAlert] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>(syncService.getState());
  const [shopName, setShopName] = useState('Chicken Stall');
  const [shopLogo, setShopLogo] = useState('🐓');

  // Daily Sales Briefing Modal State
  const [briefingVisible, setBriefingVisible] = useState(false);
  const [todayRate, setTodayRate] = useState(0);
  const [remainingStockKg, setRemainingStockKg] = useState(0);
  const [remainingBirdsQty, setRemainingBirdsQty] = useState(0);

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadStallMetaAndCheckBriefing = useCallback(async () => {
    try {
      const [appSettings, stock, sales] = await Promise.all([
        getAppSettings(),
        getStockByDate(todayStr),
        getTodaySales(todayStr),
      ]);

      if (appSettings) {
        setShopName(appSettings.shopName || 'Chicken Stall');
        setShopLogo(appSettings.shopLogo || '🐓');
      }

      const totalKgSold = sales.reduce((a, s) => a + s.weight, 0);
      const totalPiecesSold = sales.reduce((a, s) => a + (s.pieces || 0), 0);
      const rate = stock?.pricePerKg || 0;
      setTodayRate(rate);

      const estimates = computeBirdEstimates(
        stock?.openingStock || 0,
        stock?.openingQty || 0,
        stock?.purchased || 0,
        stock?.purchasedQty || 0,
        totalKgSold,
        totalPiecesSold
      );

      setRemainingStockKg(estimates.remainingStockKg);
      setRemainingBirdsQty(estimates.remainingQtyEst);

      // Check if morning briefing popup was already seen today
      const seenKey = `morning_briefing_seen_${todayStr}`;
      const seen = await getSetting(seenKey, '');
      if (!seen) {
        setBriefingVisible(true);
      }
    } catch (err) {
      console.warn('Error loading briefing check:', err);
    }
  }, [todayStr]);

  useEffect(() => {
    async function init() {
      try {
        await runMigrations();
        const [existingToken, savedBlocked] = await Promise.all([
          getSecureItem(SECURE_KEY_ACCESS_TOKEN),
          getSetting(SETTING_KEY_BLOCKED_REASON, ''),
        ]);
        const hasSession = Boolean(existingToken);
        setBlockedReason(savedBlocked || null);
        setIsAuthenticated(hasSession);
        setIsDbReady(true);
        await syncService.refreshPendingCount();
        if (hasSession) {
          await loadStallMetaAndCheckBriefing();
        }
      } catch (err) {
        console.error('Failed to initialize mobile SQLite database:', err);
      }
    }
    init();

    const unsub = syncService.subscribe((s) => setSyncState(s));
    const unsubBlock = subscribeMobileSessionBlocked((reason) => {
      if (reason) {
        setBlockedReason(reason);
        setIsAuthenticated(false);
      } else {
        setBlockedReason(null);
      }
    });
    return () => {
      unsub();
      unsubBlock();
    };
  }, [loadStallMetaAndCheckBriefing]);

  useEffect(() => {
    if (!isDbReady || !isAuthenticated) return;
    const runLicenseSync = async () => {
      const res = await syncMobileSessionAndLicense();
      const st = res.entitlement?.status;
      if (st === 'suspended' || st === 'revoked') {
        setLicenseAlert(
          st === 'revoked'
            ? 'Your shop license was revoked by administration.'
            : 'Your shop subscription is currently suspended by administration.'
        );
      } else {
        setLicenseAlert(null);
      }
    };
    runLicenseSync().catch(() => {});
    maybeRunMobileAutoEmailBackup(true).catch(() => {});
    const interval = setInterval(() => {
      runLicenseSync().catch(() => {});
      maybeRunMobileAutoEmailBackup(true).catch(() => {});
    }, 45000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        runLicenseSync().catch(() => {});
        maybeRunMobileAutoEmailBackup(true).catch(() => {});
      }
    });
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [isDbReady, isAuthenticated, activeTab]);

  const handleConfirmRateFromBriefing = async (rate: number, goToSales: boolean) => {
    try {
      const existing = await getStockByDate(todayStr);
      await upsertStock({
        id: `stock_${todayStr}`,
        date: todayStr,
        openingStock: existing?.openingStock || 0,
        openingQty: existing?.openingQty || 0,
        purchased: existing?.purchased || 0,
        purchasedQty: existing?.purchasedQty || 0,
        pricePerKg: rate,
        createdAt: Date.now(),
        synced: false,
      });

      // Mark morning briefing as seen for today
      const seenKey = `morning_briefing_seen_${todayStr}`;
      await setSetting(seenKey, 'true');

      setTodayRate(rate);
      setBriefingVisible(false);

      if (goToSales) {
        setActiveTab('sales');
      }
    } catch (err) {
      console.error('Failed to save rate from briefing modal:', err);
    }
  };

  const handleDismissBriefing = async () => {
    const seenKey = `morning_briefing_seen_${todayStr}`;
    await setSetting(seenKey, 'true');
    setBriefingVisible(false);
  };

  if (!isDbReady) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.text }]}>
          Initializing Offline SQLite Database...
        </Text>
      </View>
    );
  }

  if (!isAuthenticated) {
    return (
      <FirstLaunchAuthScreen
        blockedMessage={blockedReason}
        onComplete={async () => {
          await notifyMobileSessionBlocked(null);
          setBlockedReason(null);
          setIsAuthenticated(true);
          await loadStallMetaAndCheckBriefing();
        }}
      />
    );
  }

  const renderActiveScreen = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardScreen
            onNavigateTab={(tab) => setActiveTab(tab as Tab)}
            onOpenBriefing={() => setBriefingVisible(true)}
          />
        );
      case 'sales':
        return <SalesScreen />;
      case 'expenses':
        return <ExpensesScreen />;
      case 'stock':
        return <StockScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'settings':
        return <SettingsScreen onNavigateTab={(tab) => setActiveTab(tab as Tab)} />;
      case 'subscription':
        return (
          <SubscriptionScreen
            onNavigateTab={(tab) => setActiveTab(tab as Tab)}
            onSignedOut={() => setIsAuthenticated(false)}
          />
        );
    }
  };

  const navItems: { tab: Tab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
    { tab: 'dashboard', label: 'Home', icon: 'view-dashboard' },
    { tab: 'sales', label: 'Sales', icon: 'cash-register' },
    { tab: 'expenses', label: 'Expenses', icon: 'wallet' },
    { tab: 'stock', label: 'Stock', icon: 'scale' },
    { tab: 'reports', label: 'Reports', icon: 'chart-bar' },
    { tab: 'settings', label: 'Settings', icon: 'cog' },
  ];

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: colors.background }]}
      edges={['top', 'left', 'right']}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Top Stall Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <View style={styles.topBarLeft}>
          <Text style={styles.topBarLogo}>{shopLogo}</Text>
          <View>
            <Text style={[styles.topBarTitle, { color: colors.text }]}>{shopName}</Text>
            <Text style={[styles.topBarSubtitle, { color: colors.textMuted }]}>
              Shop Manager
            </Text>
          </View>
        </View>

        <View style={styles.topBarRight}>
          {/* Theme Quick Toggle */}
          <TouchableOpacity
            style={[
              styles.themeToggleBtn,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
            onPress={toggleTheme}
            activeOpacity={0.8}
            accessibilityLabel="Toggle Theme"
          >
            <MaterialCommunityIcons
              name={isDark ? 'weather-sunny' : 'weather-night'}
              size={18}
              color={isDark ? '#fbbf24' : '#475569'}
            />
          </TouchableOpacity>

          {/* Online / Offline Status Pill */}
          <View
            style={[
              styles.networkPill,
              {
                backgroundColor: syncState.isOnline ? colors.successBg : colors.dangerBg,
              },
            ]}
          >
            <View
              style={[
                styles.networkDot,
                {
                  backgroundColor: syncState.isOnline
                    ? colors.successLight
                    : colors.dangerLight,
                },
              ]}
            />
            <Text
              style={[
                styles.networkText,
                {
                  color: syncState.isOnline ? colors.successLight : colors.dangerLight,
                },
              ]}
            >
              {syncState.isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
        </View>
      </View>

      {/* Admin Suspension / Revocation Banner */}
      {licenseAlert ? (
        <TouchableOpacity
          onPress={() => setActiveTab('subscription')}
          style={{
            backgroundColor: '#dc2626',
            paddingHorizontal: 14,
            paddingVertical: 8,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700', flex: 1 }}>
            {licenseAlert}
          </Text>
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '900', marginLeft: 8 }}>
            View →
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Active Screen View (iOS keyboard avoidance + Android resize) */}
      <KeyboardAvoidingView
        style={styles.mainContent}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {renderActiveScreen()}
      </KeyboardAvoidingView>

      {/* Bottom Tab Bar (respects iPhone Home Indicator bottom inset) */}
      <View
        style={[
          styles.tabBar,
          {
            height: 58 + Math.max(6, insets.bottom),
            paddingBottom: Math.max(6, insets.bottom),
            backgroundColor: colors.navBg,
            borderTopColor: colors.navBorder,
          },
        ]}
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.tab;
          return (
            <TouchableOpacity
              key={item.tab}
              style={styles.tabItem}
              onPress={() => setActiveTab(item.tab)}
              activeOpacity={0.7}
            >
              <MaterialCommunityIcons
                name={item.icon}
                size={22}
                color={isActive ? colors.primary : colors.textMuted}
              />
              <Text
                style={[
                  styles.tabLabel,
                  {
                    color: isActive ? colors.primary : colors.textMuted,
                    fontWeight: isActive ? '800' : '600',
                  },
                ]}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Daily Sales Briefing Modal */}
      <DailySalesBriefingModal
        visible={briefingVisible}
        onClose={handleDismissBriefing}
        onConfirmRate={handleConfirmRateFromBriefing}
        currentRate={todayRate}
        remainingStockKg={remainingStockKg}
        remainingBirdsQty={remainingBirdsQty}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <AppInner />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  loadingText: {
    fontSize: 15,
    fontWeight: '700',
  },
  topBar: {
    height: 56,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  topBarLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topBarLogo: {
    fontSize: 22,
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '900',
    lineHeight: 18,
  },
  topBarSubtitle: {
    fontSize: 10,
    fontWeight: '600',
  },
  topBarRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  themeToggleBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  pendingBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '900',
  },
  spin: {
    transform: [{ rotate: '45deg' }],
  },
  networkPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  networkDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  networkText: {
    fontSize: 11,
    fontWeight: '800',
  },
  mainContent: {
    flex: 1,
  },
  tabBar: {
    height: 62,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    fontSize: 10,
    marginTop: 2,
  },
});
