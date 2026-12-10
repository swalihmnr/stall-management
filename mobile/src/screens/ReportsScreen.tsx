import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  TextInput,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { getSalesByDateRange } from '../database/saleRepo';
import { getExpensesByDateRange } from '../database/expenseRepo';
import { getSetting } from '../database/settingsRepo';
import { formatINR } from '../../../shared/src/calculations';
import { Sale, Expense, SignedEntitlement } from '../../../shared/src/types';
import { evaluateOfflineEntitlement } from '../../../shared/src/entitlements';
import { AppDialog, DialogType } from '../components/AppDialog';
import {
  getSecureItem,
  SECURE_KEY_PUBLIC_KEY,
  SETTING_KEY_ENTITLEMENT,
} from '../services/subscriptionApi';

type DateFilter = 'today' | 'yesterday' | '7days' | '30days' | 'custom';

export function ReportsScreen() {
  const { colors, isDark } = useTheme();
  const [filter, setFilter] = useState<DateFilter>('today');
  const todayStr = new Date().toISOString().slice(0, 10);
  const [customDate, setCustomDate] = useState(todayStr);
  const [sales, setSales] = useState<Sale[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);

  // SaaS Entitlement state
  const [entitlement, setEntitlement] = useState<SignedEntitlement | null>(null);
  const [publicKeyPem, setPublicKeyPem] = useState<string>('');
  const [dialog, setDialog] = useState<{
    visible: boolean;
    type?: DialogType;
    title: string;
    message: string;
  }>({ visible: false, title: '', message: '' });

  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  useEffect(() => {
    (async () => {
      const [raw, pubKey] = await Promise.all([
        getSetting(SETTING_KEY_ENTITLEMENT, ''),
        getSecureItem(SECURE_KEY_PUBLIC_KEY),
      ]);
      if (pubKey) setPublicKeyPem(pubKey);
      if (raw) {
        try {
          setEntitlement(JSON.parse(raw));
        } catch {}
      }
    })();
  }, []);

  const offlineEntitlement = useMemo(
    () => evaluateOfflineEntitlement(entitlement, Date.now(), publicKeyPem || undefined),
    [entitlement, publicKeyPem]
  );
  const canAccess30Days = offlineEntitlement.canAccessFeature('date_filters_30d');
  const canAccessCustom = offlineEntitlement.canAccessFeature('date_filters_custom');

  const handleFilterPress = (f: DateFilter) => {
    if (f === '30days' && !canAccess30Days) {
      setDialog({
        visible: true,
        type: 'info',
        title: 'Basic Plan Feature 🔒',
        message: '30-Day reporting and historical analytics are available on the Basic plan (₹299/mo), Advanced, and Premium plans.\n\nToday, Yesterday, and 7-Day reports remain 100% free for your daily stall operations.',
      });
      return;
    }
    if (f === 'custom' && !canAccessCustom) {
      setDialog({
        visible: true,
        type: 'info',
        title: 'Basic Plan Feature 🔒',
        message: 'Custom date queries are available on the Basic plan (₹299/mo), Advanced, and Premium plans.\n\nToday, Yesterday, and 7-Day reports remain 100% free for your daily stall operations.',
      });
      return;
    }
    setFilter(f);
  };

  const getDateRange = (f: DateFilter): { start: string; end: string; label: string } => {
    const now = new Date();
    const endStr = now.toISOString().slice(0, 10);

    if (f === 'today') {
      return { start: endStr, end: endStr, label: 'Today' };
    }
    if (f === 'yesterday') {
      const y = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const yStr = y.toISOString().slice(0, 10);
      return { start: yStr, end: yStr, label: `Yesterday (${yStr})` };
    }
    if (f === '7days') {
      const past7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      return { start: past7.toISOString().slice(0, 10), end: endStr, label: 'Last 7 Days' };
    }
    if (f === '30days') {
      const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      return { start: past30.toISOString().slice(0, 10), end: endStr, label: 'Last 30 Days' };
    }
    // custom
    return { start: customDate, end: customDate, label: `Date: ${customDate}` };
  };

  const currentRange = useMemo(() => getDateRange(filter), [filter, customDate]);

  const loadData = useCallback(async () => {
    try {
      const { start, end } = getDateRange(filter);
      const [salesData, expenseData] = await Promise.all([
        getSalesByDateRange(start, end),
        getExpensesByDateRange(start, end),
      ]);
      setSales(salesData);
      setExpenses(expenseData);
    } catch (err) {
      console.error('Failed to load reports:', err);
    }
  }, [filter, customDate]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const totalRevenue = sales.reduce((sum, s) => sum + s.totalAmount, 0);
  const totalWeight = sales.reduce((sum, s) => sum + s.weight, 0);
  const totalPieces = sales.reduce((sum, s) => sum + (s.pieces || 0), 0);
  const totalExpense = expenses.reduce((sum, e) => sum + e.amount, 0);
  const netProfit = totalRevenue - totalExpense;
  const isProfit = netProfit >= 0;

  const cashSales = sales
    .filter((s) => s.paymentMethod === 'cash')
    .reduce((sum, s) => sum + s.totalAmount, 0);
  const upiSales = sales
    .filter((s) => s.paymentMethod === 'upi')
    .reduce((sum, s) => sum + s.totalAmount, 0);

  const cashPercent = totalRevenue > 0 ? Math.round((cashSales / totalRevenue) * 100) : 0;
  const upiPercent = totalRevenue > 0 ? 100 - cashPercent : 0;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Page Header */}
      <View style={styles.pageHeader}>
        <View>
          <Text style={[styles.pageTitle, { color: colors.text }]}>Business Reports</Text>
          <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
            {currentRange.label}
          </Text>
        </View>
      </View>

      {/* Filter Period Chips */}
      <View
        style={[
          styles.filterCard,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterScroll}
        >
          {(['today', 'yesterday', '7days', '30days', 'custom'] as DateFilter[]).map((f) => {
            const labels: Record<DateFilter, string> = {
              today: 'Today',
              yesterday: 'Yesterday',
              '7days': '7 Days',
              '30days': '30 Days',
              custom: 'Custom Date',
            };
            const isActive = filter === f;
            const isLocked = (f === '30days' && !canAccess30Days) || (f === 'custom' && !canAccessCustom);

            return (
              <TouchableOpacity
                key={f}
                onPress={() => handleFilterPress(f)}
                style={[
                  styles.filterPill,
                  {
                    backgroundColor: isActive ? colors.primary : colors.cardElevated,
                    borderColor: isActive ? colors.primaryDark : colors.border,
                    opacity: isLocked ? 0.75 : 1,
                  },
                ]}
                activeOpacity={0.7}
              >
                {isLocked ? (
                  <MaterialCommunityIcons
                    name="lock-outline"
                    size={12}
                    color={isActive ? '#ffffff' : colors.textMuted}
                    style={{ marginRight: 4 }}
                  />
                ) : f === 'custom' ? (
                  <MaterialCommunityIcons
                    name="calendar"
                    size={13}
                    color={isActive ? '#ffffff' : colors.textMuted}
                    style={{ marginRight: 4 }}
                  />
                ) : null}
                <Text
                  style={[
                    styles.filterText,
                    { color: isActive ? '#ffffff' : colors.text },
                  ]}
                >
                  {labels[f]}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {filter === 'custom' && (
          <View style={styles.customDateRow}>
            <Text style={[styles.customDateLabel, { color: colors.textMuted }]}>
              Enter Date (YYYY-MM-DD):
            </Text>
            <TextInput
              style={[
                styles.customDateInput,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.text,
                },
              ]}
              value={customDate}
              onChangeText={setCustomDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textSubtle}
              maxLength={10}
            />
          </View>
        )}
      </View>

      {/* Primary KPI Hero Card: Net Estimated Profit */}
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
            <Text style={[styles.heroLabel, { color: colors.textMuted }]}>
              Net Estimated Profit
            </Text>
          </View>
          <View
            style={[
              styles.profitBadge,
              { backgroundColor: isProfit ? colors.successBg : colors.dangerBg },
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

        <View style={styles.heroSubGrid}>
          <View style={styles.heroSubCol}>
            <Text style={[styles.heroSubLabel, { color: colors.textMuted }]}>Total Sales</Text>
            <Text style={[styles.heroSubAmount, { color: colors.text }]}>
              {formatINR(totalRevenue)}
            </Text>
            <Text style={[styles.heroSubDetail, { color: colors.textSubtle }]}>
              {sales.length} sales ({totalWeight.toFixed(1)} kg
              {totalPieces > 0 ? `, ${totalPieces} pcs` : ''})
            </Text>
          </View>

          <View style={styles.heroSubColRight}>
            <Text style={[styles.heroSubLabel, { color: colors.textMuted }]}>Total Expenses</Text>
            <Text style={[styles.heroSubAmount, { color: colors.danger }]}>
              {formatINR(totalExpense)}
            </Text>
            <Text style={[styles.heroSubDetail, { color: colors.textSubtle }]}>
              {expenses.length} expense items
            </Text>
          </View>
        </View>
      </View>

      {/* Payment Method Split Card (Matching Web Progress Bar) */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Payment Breakdown</Text>
          <Text style={[styles.cardSub, { color: colors.textMuted }]}>Cash vs UPI Split</Text>
        </View>

        {/* Visual Progress Split Bar */}
        <View
          style={[
            styles.splitBarTrack,
            { backgroundColor: colors.cardElevated, borderColor: colors.border },
          ]}
        >
          <View
            style={[
              styles.splitBarCash,
              { width: `${cashPercent}%`, backgroundColor: colors.success },
            ]}
          />
          <View
            style={[
              styles.splitBarUpi,
              { width: `${upiPercent}%`, backgroundColor: colors.upi },
            ]}
          />
        </View>

        <View style={styles.splitValuesRow}>
          <View style={styles.splitCol}>
            <View style={styles.splitDotRow}>
              <View style={[styles.dot, { backgroundColor: colors.success }]} />
              <MaterialCommunityIcons name="cash" size={14} color={colors.success} />
              <Text style={[styles.splitColTitle, { color: colors.text }]}>
                Cash: {formatINR(cashSales)}
              </Text>
            </View>
            <Text style={[styles.splitColPercent, { color: colors.textMuted }]}>
              {cashPercent}% of sales
            </Text>
          </View>

          <View style={styles.splitColRight}>
            <View style={styles.splitDotRowRight}>
              <Text style={[styles.splitColTitle, { color: colors.text }]}>
                UPI: {formatINR(upiSales)}
              </Text>
              <MaterialCommunityIcons name="qrcode-scan" size={13} color={colors.upi} />
              <View style={[styles.dot, { backgroundColor: colors.upi }]} />
            </View>
            <Text style={[styles.splitColPercent, { color: colors.textMuted }]}>
              {upiPercent}% of sales
            </Text>
          </View>
        </View>
      </View>

      {/* Transaction Log for Selected Period */}
      <View
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: colors.border },
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>
            Sales History ({sales.length})
          </Text>
          <Text style={[styles.cardSub, { color: colors.textMuted }]}>
            {totalWeight.toFixed(2)} kg total{totalPieces > 0 ? ` • ${totalPieces} pcs` : ''}
          </Text>
        </View>

        {sales.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>
              No sales found for this period
            </Text>
          </View>
        ) : (
          <View style={{ gap: 6 }}>
            {sales.map((s) => (
              <View
                key={s.id}
                style={[
                  styles.saleRow,
                  {
                    backgroundColor: colors.cardElevated,
                    borderColor: colors.border,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <View style={styles.saleRowTitle}>
                    <Text style={[styles.saleWeight, { color: colors.text }]}>
                      {s.weight} kg @ ₹{s.pricePerKg}
                    </Text>
                    {s.pieces ? (
                      <View
                        style={[
                          styles.pieceTag,
                          {
                            backgroundColor: isDark ? '#431407' : '#fff7ed',
                            borderColor: isDark ? '#c2410c' : '#fed7aa',
                          },
                        ]}
                      >
                        <Text style={[styles.pieceTagText, { color: colors.primary }]}>
                          {s.pieces} {s.pieces === 1 ? 'pc' : 'pcs'}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={[styles.saleMeta, { color: colors.textMuted }]}>
                    {s.date} • {s.paymentMethod === 'cash' ? '💵 Cash' : '📲 UPI'}
                  </Text>
                </View>

                <Text style={[styles.saleAmount, { color: colors.success }]}>
                  {formatINR(s.totalAmount)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Feature Gating Dialog */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel="Understood"
        onConfirm={closeDialog}
      />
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
  pageHeader: {
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '900',
  },
  pageSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  filterCard: {
    borderRadius: 18,
    padding: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  filterScroll: {
    gap: 8,
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '800',
  },
  customDateRow: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#33415533',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  customDateLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  customDateInput: {
    height: 38,
    borderRadius: 10,
    paddingHorizontal: 10,
    fontSize: 13,
    fontWeight: '700',
    borderWidth: 1,
    minWidth: 120,
    textAlign: 'center',
  },
  heroCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderLeftWidth: 4,
    marginBottom: 14,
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
    letterSpacing: 0.5,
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
    fontSize: 34,
    fontWeight: '900',
    letterSpacing: -1,
    marginBottom: 12,
  },
  heroDivider: {
    height: 1,
    marginBottom: 12,
  },
  heroSubGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  heroSubCol: {
    flex: 1,
  },
  heroSubColRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  heroSubLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  heroSubAmount: {
    fontSize: 15,
    fontWeight: '900',
    marginTop: 2,
  },
  heroSubDetail: {
    fontSize: 10,
    marginTop: 2,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  cardSub: {
    fontSize: 11,
    fontWeight: '600',
  },
  splitBarTrack: {
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    flexDirection: 'row',
    borderWidth: 1,
    marginBottom: 12,
  },
  splitBarCash: {
    height: '100%',
  },
  splitBarUpi: {
    height: '100%',
  },
  splitValuesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  splitCol: {
    flex: 1,
  },
  splitColRight: {
    flex: 1,
    alignItems: 'flex-end',
  },
  splitDotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  splitDotRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    justifyContent: 'flex-end',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  splitColTitle: {
    fontSize: 12,
    fontWeight: '800',
  },
  splitColPercent: {
    fontSize: 10,
    marginTop: 2,
    paddingLeft: 14,
  },
  emptyWrap: {
    padding: 24,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '600',
  },
  saleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  saleRowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  saleWeight: {
    fontSize: 13,
    fontWeight: '800',
  },
  pieceTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
  },
  pieceTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  saleMeta: {
    fontSize: 11,
    marginTop: 2,
  },
  saleAmount: {
    fontSize: 14,
    fontWeight: '900',
  },
});
