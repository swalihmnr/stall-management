import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { TransactionRow } from '../components/TransactionRow';
import { getTodaySales } from '../database/saleRepo';
import { getTodayExpenses } from '../database/expenseRepo';
import { getStockByDate } from '../database/stockRepo';
import { getAppSettings } from '../database/settingsRepo';
import { computeBirdEstimates, formatINR } from '../../../shared/src/calculations';
import { Sale, Expense, StockEntry, AppSettings } from '../../../shared/src/types';

interface DashboardScreenProps {
  onNavigateTab: (tab: string) => void;
  onOpenBriefing: () => void;
}

export function DashboardScreen({ onNavigateTab, onOpenBriefing }: DashboardScreenProps) {
  const { colors, isDark } = useTheme();
  const [refreshing, setRefreshing] = useState(false);
  const [todaySales, setTodaySales] = useState<Sale[]>([]);
  const [todayExpenses, setTodayExpenses] = useState<Expense[]>([]);
  const [todayStock, setTodayStock] = useState<StockEntry | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadData = useCallback(async () => {
    try {
      const [sales, expenses, stock, appSettings] = await Promise.all([
        getTodaySales(todayStr),
        getTodayExpenses(todayStr),
        getStockByDate(todayStr),
        getAppSettings(),
      ]);
      setTodaySales(sales);
      setTodayExpenses(expenses);
      setTodayStock(stock);
      setSettings(appSettings);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
    }
  }, [todayStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const totalRevenue = todaySales.reduce((acc, s) => acc + s.totalAmount, 0);
  const totalKgSold = todaySales.reduce((acc, s) => acc + s.weight, 0);
  const totalPiecesSold = todaySales.reduce((acc, s) => acc + (s.pieces || 0), 0);
  const totalExpenses = todayExpenses.reduce((acc, e) => acc + e.amount, 0);
  const netProfit = totalRevenue - totalExpenses;
  const isProfit = netProfit >= 0;

  const cashTotal = todaySales
    .filter((s) => s.paymentMethod === 'cash')
    .reduce((a, s) => a + s.totalAmount, 0);
  const upiTotal = todaySales
    .filter((s) => s.paymentMethod === 'upi')
    .reduce((a, s) => a + s.totalAmount, 0);

  const estimates = computeBirdEstimates(
    todayStock?.openingStock || 0,
    todayStock?.openingQty || 0,
    todayStock?.purchased || 0,
    todayStock?.purchasedQty || 0,
    totalKgSold,
    totalPiecesSold
  );

  const isLowStock =
    estimates.remainingStockKg < 10 && (todayStock?.openingStock || 0) > 0;

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
    >
      {/* 1. Header & Live Rate Banner */}
      <View style={styles.headerRow}>
        <View>
          <View style={styles.shopRow}>
            <Text style={styles.shopEmoji}>{settings?.shopLogo || '🐓'}</Text>
            <Text style={[styles.shopName, { color: colors.text }]}>
              {settings?.shopName || 'Chicken Stall'}
            </Text>
          </View>
          <View style={styles.dateRow}>
            <Text style={[styles.dateText, { color: colors.textMuted }]}>{todayFormatted}</Text>
            <TouchableOpacity
              onPress={onOpenBriefing}
              style={[
                styles.briefingPill,
                {
                  backgroundColor: isDark ? '#431407' : '#fff7ed',
                  borderColor: isDark ? '#c2410c' : '#fed7aa',
                },
              ]}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="white-balance-sunny" size={11} color={colors.primary} />
              <Text style={[styles.briefingPillText, { color: colors.primary }]}>
                Today's Price
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {todayStock && todayStock.pricePerKg > 0 ? (
          <TouchableOpacity
            style={[
              styles.ratePill,
              {
                backgroundColor: isDark ? '#431407' : '#fff7ed',
                borderColor: isDark ? '#c2410c' : '#fed7aa',
              },
            ]}
            onPress={onOpenBriefing}
            activeOpacity={0.8}
          >
            <View style={styles.ratePillHeader}>
              <Text style={[styles.ratePillLabel, { color: colors.primary }]}>Today's Rate</Text>
              <Text style={[styles.ratePillChange, { color: colors.primary }]}>Change</Text>
            </View>
            <Text style={[styles.ratePillValue, { color: colors.primary }]}>
              ₹{todayStock.pricePerKg}
              <Text style={[styles.ratePillUnit, { color: colors.primaryLight }]}>/kg</Text>
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[
              styles.setRateBtn,
              {
                backgroundColor: isDark ? '#431407' : '#fff7ed',
                borderColor: colors.primary,
              },
            ]}
            onPress={onOpenBriefing}
            activeOpacity={0.8}
          >
            <Text style={[styles.setRateBtnText, { color: colors.primary }]}>
              + Set Today's Rate
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 2. Hero Net Profit Card */}
      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderLeftColor: isProfit ? colors.success : colors.danger,
          },
        ]}
      >
        <View style={styles.heroTopRow}>
          <View style={styles.heroLabelRow}>
            <MaterialCommunityIcons name="trending-up" size={16} color={colors.primary} />
            <Text style={[styles.heroLabel, { color: colors.textMuted }]}>Today's Net Profit</Text>
          </View>
          <View
            style={[
              styles.profitBadge,
              {
                backgroundColor: isProfit ? colors.successBg : colors.dangerBg,
              },
            ]}
          >
            <Text
              style={[
                styles.profitBadgeText,
                { color: isProfit ? colors.successLight : colors.dangerLight },
              ]}
            >
              {isProfit ? '▲ Profit' : '▼ Loss'}
            </Text>
          </View>
        </View>

        <Text
          style={[
            styles.heroValue,
            { color: isProfit ? colors.success : colors.danger },
          ]}
        >
          {formatINR(netProfit)}
        </Text>

        <View style={[styles.heroDivider, { backgroundColor: colors.border }]} />

        <View style={styles.heroSubRow}>
          <View style={styles.heroSubItem}>
            <Text style={[styles.heroSubLabel, { color: colors.textMuted }]}>Total Sales</Text>
            <Text style={[styles.heroSubValue, { color: colors.text }]}>
              {formatINR(totalRevenue)}
            </Text>
            <Text style={[styles.heroSubCount, { color: colors.textSubtle }]}>
              ({todaySales.length} sales)
            </Text>
          </View>
          <View style={[styles.heroSubDivider, { backgroundColor: colors.border }]} />
          <View style={styles.heroSubItem}>
            <Text style={[styles.heroSubLabel, { color: colors.textMuted }]}>Expenses</Text>
            <Text style={[styles.heroSubValue, { color: colors.danger }]}>
              {formatINR(totalExpenses)}
            </Text>
            <Text style={[styles.heroSubCount, { color: colors.textSubtle }]}>
              ({todayExpenses.length} items)
            </Text>
          </View>
          <View style={[styles.heroSubDivider, { backgroundColor: colors.border }]} />
          <View style={styles.heroSubItem}>
            <Text style={[styles.heroSubLabel, { color: colors.textMuted }]}>Kg Sold</Text>
            <Text style={[styles.heroSubValue, { color: colors.text }]}>
              {totalKgSold.toFixed(1)} kg
            </Text>
            <Text style={[styles.heroSubCount, { color: colors.textSubtle }]}>
              {totalPiecesSold > 0 ? `(${totalPiecesSold} pcs)` : ''}
            </Text>
          </View>
        </View>
      </View>

      {/* 3. Quick Actions Hub (4 cards matching web) */}
      <View style={styles.quickSection}>
        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Quick Actions</Text>
        <View style={styles.quickGrid}>
          <TouchableOpacity
            style={[styles.quickBtn, { backgroundColor: colors.primary }]}
            onPress={() => onNavigateTab('sales')}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="plus-circle" size={24} color="#ffffff" />
            <Text style={styles.quickBtnPrimaryText}>Add Sale</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.quickBtn,
              { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
            ]}
            onPress={() => onNavigateTab('expenses')}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="receipt" size={22} color={colors.danger} />
            <Text style={[styles.quickBtnText, { color: colors.text }]}>Expense</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.quickBtn,
              { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
            ]}
            onPress={() => onNavigateTab('stock')}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="package-variant" size={22} color={colors.primary} />
            <Text style={[styles.quickBtnText, { color: colors.text }]}>Stock</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.quickBtn,
              { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1 },
            ]}
            onPress={() => onNavigateTab('reports')}
            activeOpacity={0.8}
          >
            <MaterialCommunityIcons name="chart-bar" size={22} color={colors.info} />
            <Text style={[styles.quickBtnText, { color: colors.text }]}>Reports</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 4. Cash / UPI Payment Split */}
      <View style={styles.splitRow}>
        <View
          style={[
            styles.splitCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderLeftColor: colors.success,
            },
          ]}
        >
          <View style={styles.splitIconRow}>
            <MaterialCommunityIcons name="cash" size={18} color={colors.success} />
            <Text style={[styles.splitLabel, { color: colors.success }]}>Cash Collected</Text>
          </View>
          <Text style={[styles.splitValue, { color: colors.success }]}>
            {formatINR(cashTotal)}
          </Text>
        </View>

        <View
          style={[
            styles.splitCard,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderLeftColor: colors.upi,
            },
          ]}
        >
          <View style={styles.splitIconRow}>
            <MaterialCommunityIcons name="qrcode-scan" size={16} color={colors.upi} />
            <Text style={[styles.splitLabel, { color: colors.upi }]}>UPI Payments</Text>
          </View>
          <Text style={[styles.splitValue, { color: colors.upi }]}>
            {formatINR(upiTotal)}
          </Text>
        </View>
      </View>

      {/* 5. Live Stock Snapshot Card */}
      <TouchableOpacity
        style={[
          styles.stockCard,
          {
            backgroundColor: isLowStock
              ? isDark ? '#451a03' : '#fffbeb'
              : colors.card,
            borderColor: isLowStock ? colors.warning : colors.border,
          },
        ]}
        onPress={() => onNavigateTab('stock')}
        activeOpacity={0.85}
      >
        <View style={styles.stockTopRow}>
          <View style={styles.stockTitleRow}>
            <View
              style={[
                styles.stockIconWrap,
                { backgroundColor: isDark ? '#431407' : '#fff7ed' },
              ]}
            >
              <MaterialCommunityIcons name="scale" size={20} color={colors.primary} />
            </View>
            <View>
              <Text style={[styles.stockTitle, { color: colors.text }]}>Available Stock</Text>
              <Text style={[styles.stockSub, { color: colors.textMuted }]}>
                Sold today: {totalKgSold.toFixed(2)} kg
              </Text>
            </View>
          </View>

          <View style={styles.stockRight}>
            <Text style={[styles.stockKg, { color: colors.text }]}>
              {estimates.remainingStockKg.toFixed(2)}
              <Text style={[styles.stockUnit, { color: colors.textMuted }]}> kg</Text>
            </Text>
            {estimates.remainingQtyEst > 0 && (
              <Text style={[styles.stockBirds, { color: colors.primary }]}>
                ~{estimates.remainingQtyEst} birds left
              </Text>
            )}
          </View>
        </View>

        {isLowStock && (
          <View
            style={[
              styles.lowStockBanner,
              { backgroundColor: isDark ? '#78350f' : '#fef3c7' },
            ]}
          >
            <MaterialCommunityIcons name="alert" size={15} color={colors.warning} />
            <Text style={[styles.lowStockText, { color: isDark ? '#fef3c7' : '#92400e' }]}>
              Low stock alert! Less than 10 kg remaining.
            </Text>
          </View>
        )}
      </TouchableOpacity>

      {/* 6. Recent Sales Activity */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Sales</Text>
          {todaySales.length > 0 && (
            <TouchableOpacity
              onPress={() => onNavigateTab('sales')}
              style={styles.viewAllBtn}
              activeOpacity={0.7}
            >
              <Text style={[styles.viewAllText, { color: colors.primary }]}>
                View All ({todaySales.length})
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={14} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>

        {todaySales.length === 0 ? (
          <View
            style={[
              styles.emptyState,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={styles.emptyEmoji}>🐔</Text>
            <Text style={[styles.emptyTitle, { color: colors.textMuted }]}>
              No sales recorded yet today
            </Text>
            <TouchableOpacity
              style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
              onPress={() => onNavigateTab('sales')}
              activeOpacity={0.85}
            >
              <MaterialCommunityIcons name="plus" size={15} color="#ffffff" />
              <Text style={styles.emptyBtnText}>Record First Sale</Text>
            </TouchableOpacity>
          </View>
        ) : (
          todaySales.slice(0, 5).map((sale, idx) => (
            <TransactionRow
              key={sale.id}
              id={sale.id}
              title={`${sale.weight} kg @ ₹${sale.pricePerKg}`}
              subtitle={`#${todaySales.length - idx}`}
              badge={sale.pieces ? `${sale.pieces} pcs` : undefined}
              paymentMethod={sale.paymentMethod}
              amount={sale.totalAmount}
              amountColor={colors.success}
              time={new Date(sale.createdAt).toLocaleTimeString('en-IN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            />
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  shopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  shopEmoji: {
    fontSize: 22,
  },
  shopName: {
    fontSize: 18,
    fontWeight: '800',
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  dateText: {
    fontSize: 12,
  },
  briefingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
    borderWidth: 1,
  },
  briefingPillText: {
    fontSize: 10,
    fontWeight: '800',
  },
  ratePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'flex-end',
  },
  ratePillHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ratePillLabel: {
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  ratePillChange: {
    fontSize: 9,
    textDecorationLine: 'underline',
  },
  ratePillValue: {
    fontSize: 15,
    fontWeight: '900',
  },
  ratePillUnit: {
    fontSize: 11,
    fontWeight: '500',
  },
  setRateBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  setRateBtnText: {
    fontSize: 12,
    fontWeight: '800',
  },
  heroCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderLeftWidth: 4,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  heroLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  profitBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  profitBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  heroValue: {
    fontSize: 36,
    fontWeight: '900',
    letterSpacing: -1,
    marginBottom: 12,
  },
  heroDivider: {
    height: 1,
    marginBottom: 12,
  },
  heroSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroSubItem: {
    flex: 1,
    alignItems: 'center',
  },
  heroSubDivider: {
    width: 1,
    height: 36,
  },
  heroSubLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  heroSubValue: {
    fontSize: 14,
    fontWeight: '800',
  },
  heroSubCount: {
    fontSize: 10,
    marginTop: 1,
  },
  quickSection: {
    marginBottom: 16,
  },
  quickGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  quickBtn: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 70,
  },
  quickBtnPrimaryText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '800',
  },
  quickBtnText: {
    fontSize: 11,
    fontWeight: '700',
  },
  splitRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  splitCard: {
    flex: 1,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderLeftWidth: 4,
  },
  splitIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  splitLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  splitValue: {
    fontSize: 20,
    fontWeight: '900',
  },
  stockCard: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  stockTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  stockTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stockIconWrap: {
    padding: 8,
    borderRadius: 12,
  },
  stockTitle: {
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  stockSub: {
    fontSize: 11,
    marginTop: 2,
  },
  stockRight: {
    alignItems: 'flex-end',
  },
  stockKg: {
    fontSize: 22,
    fontWeight: '900',
  },
  stockUnit: {
    fontSize: 12,
    fontWeight: '500',
  },
  stockBirds: {
    fontSize: 12,
    fontWeight: '800',
    marginTop: 1,
  },
  lowStockBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  lowStockText: {
    fontSize: 12,
    fontWeight: '700',
  },
  section: {
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  viewAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  viewAllText: {
    fontSize: 12,
    fontWeight: '800',
  },
  emptyState: {
    borderRadius: 18,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  emptyEmoji: {
    fontSize: 34,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 14,
  },
  emptyBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
});
