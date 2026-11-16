import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { upsertStock, getStockByDate, getRecentStock } from '../database/stockRepo';
import { getTodaySales } from '../database/saleRepo';
import { computeBirdEstimates, formatINR } from '../../../shared/src/calculations';
import { validateStockInput } from '../../../shared/src/validation';
import { StockEntry, Sale } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../components/AppDialog';

export function StockScreen() {
  const { colors, isDark } = useTheme();
  const [openingStock, setOpeningStock] = useState('');
  const [openingQty, setOpeningQty] = useState('');
  const [purchased, setPurchased] = useState('');
  const [purchasedQty, setPurchasedQty] = useState('');
  const [pricePerKg, setPricePerKg] = useState('');
  const [recentStocks, setRecentStocks] = useState<StockEntry[]>([]);
  const [todaySales, setTodaySales] = useState<Sale[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Standardized AppDialog state
  const [dialog, setDialog] = useState<{
    visible: boolean;
    type?: DialogType;
    title: string;
    message: string;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
  }>({ visible: false, title: '', message: '' });

  const showDialog = (title: string, message: string, type: DialogType = 'info') => {
    setDialog({ visible: true, title, message, type });
  };
  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadData = useCallback(async () => {
    try {
      const [currentStock, history, sales] = await Promise.all([
        getStockByDate(todayStr),
        getRecentStock(10),
        getTodaySales(todayStr),
      ]);

      if (currentStock) {
        setOpeningStock(currentStock.openingStock > 0 ? currentStock.openingStock.toString() : '');
        setOpeningQty(currentStock.openingQty > 0 ? currentStock.openingQty.toString() : '');
        setPurchased(currentStock.purchased > 0 ? currentStock.purchased.toString() : '');
        setPurchasedQty(currentStock.purchasedQty > 0 ? currentStock.purchasedQty.toString() : '');
        setPricePerKg(currentStock.pricePerKg > 0 ? currentStock.pricePerKg.toString() : '');
      }
      setRecentStocks(history);
      setTodaySales(sales);
    } catch (err) {
      console.error('Failed to load stock data:', err);
    }
  }, [todayStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const parsedOpeningStock = parseFloat(openingStock) || 0;
  const parsedOpeningQty = parseInt(openingQty, 10) || 0;
  const parsedPurchased = parseFloat(purchased) || 0;
  const parsedPurchasedQty = parseInt(purchasedQty, 10) || 0;
  const parsedPrice = parseFloat(pricePerKg) || 0;

  const totalKgSoldToday = todaySales.reduce((sum, s) => sum + s.weight, 0);
  const totalPiecesSoldToday = todaySales.reduce((sum, s) => sum + (s.pieces || 0), 0);

  const estimates = computeBirdEstimates(
    parsedOpeningStock,
    parsedOpeningQty,
    parsedPurchased,
    parsedPurchasedQty,
    totalKgSoldToday,
    totalPiecesSoldToday
  );

  const totalKg = parsedOpeningStock + parsedPurchased;
  const remainingStock = estimates.remainingStockKg;
  const isLowStock = remainingStock < 10 && totalKg > 0;
  const stockPercentage =
    totalKg > 0 ? Math.max(0, Math.min(100, (remainingStock / totalKg) * 100)) : 0;

  // 7-day rate history & price trend
  const priceHistory = useMemo(() => {
    return recentStocks
      .filter((s) => s.pricePerKg > 0)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 7)
      .map((s) => ({ date: s.date, price: s.pricePerKg }));
  }, [recentStocks]);

  const priceTrend: 'up' | 'down' | 'same' | 'new' = useMemo(() => {
    if (priceHistory.length < 2) return 'new';
    if (priceHistory[0].price > priceHistory[1].price) return 'up';
    if (priceHistory[0].price < priceHistory[1].price) return 'down';
    return 'same';
  }, [priceHistory]);

  const handleSaveStock = async () => {
    const autoOpeningQty =
      parsedOpeningQty > 0
        ? parsedOpeningQty
        : parsedOpeningStock > 0
        ? Math.round(parsedOpeningStock / 2)
        : 0;

    const autoPurchasedQty =
      parsedPurchasedQty > 0
        ? parsedPurchasedQty
        : parsedPurchased > 0
        ? Math.round(parsedPurchased / 2)
        : 0;

    const validation = validateStockInput(
      parsedOpeningStock,
      autoOpeningQty,
      parsedPurchased,
      autoPurchasedQty,
      parsedPrice
    );

    if (!validation.isValid) {
      showDialog('Validation Error', validation.errors.join('\n'), 'warning');
      return;
    }

    setIsSaving(true);
    try {
      const stockEntry: StockEntry = {
        id: `stock_${todayStr}`,
        date: todayStr,
        openingStock: parsedOpeningStock,
        openingQty: autoOpeningQty,
        purchased: parsedPurchased,
        purchasedQty: autoPurchasedQty,
        pricePerKg: parsedPrice,
        createdAt: Date.now(),
        synced: false,
      };

      await upsertStock(stockEntry);
      setFeedback('✓ Stock & daily rate saved successfully!');
      setTimeout(() => setFeedback(null), 3000);
      await loadData();
    } catch (err: any) {
      showDialog('Error', err.message || 'Could not save stock', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={[styles.container, { backgroundColor: colors.background }]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Page Header */}
        <View style={styles.pageHeader}>
          <View>
            <Text style={[styles.pageTitle, { color: colors.text }]}>Chicken Stock</Text>
            <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
              Inventory balance & daily pricing
            </Text>
          </View>
          {parsedPrice > 0 && (
            <View
              style={[
                styles.rateBadge,
                {
                  backgroundColor: isDark ? '#431407' : '#fff7ed',
                  borderColor: isDark ? '#c2410c' : '#fed7aa',
                },
              ]}
            >
              <Text style={[styles.rateBadgeLabel, { color: colors.primary }]}>
                Today's Rate
              </Text>
              <Text style={[styles.rateBadgeValue, { color: colors.primary }]}>
                {formatINR(parsedPrice)}/kg
              </Text>
            </View>
          )}
        </View>

        {/* Feedback Banner */}
        {feedback ? (
          <View
            style={[
              styles.feedbackBanner,
              { backgroundColor: colors.successBg, borderColor: colors.success },
            ]}
          >
            <MaterialCommunityIcons name="check-circle" size={16} color={colors.successLight} />
            <Text style={[styles.feedbackText, { color: colors.successLight }]}>
              {feedback}
            </Text>
          </View>
        ) : null}

        {/* 1. Hero Available Stock Card with Progress Bar */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.card,
              borderColor: isLowStock ? colors.warning : colors.border,
            },
          ]}
        >
          <View style={styles.heroTopRow}>
            <View style={styles.heroLabelRow}>
              <MaterialCommunityIcons name="package-variant" size={16} color={colors.primary} />
              <Text style={[styles.heroLabel, { color: colors.textMuted }]}>
                Available Stock Balance
              </Text>
            </View>
            <View
              style={[
                styles.stockStatusBadge,
                {
                  backgroundColor:
                    remainingStock <= 0
                      ? colors.dangerBg
                      : isLowStock
                      ? colors.warningBg
                      : colors.successBg,
                },
              ]}
            >
              <Text
                style={[
                  styles.stockStatusText,
                  {
                    color:
                      remainingStock <= 0
                        ? colors.dangerLight
                        : isLowStock
                        ? colors.warningLight
                        : colors.successLight,
                  },
                ]}
              >
                {remainingStock <= 0
                  ? 'Out of Stock'
                  : isLowStock
                  ? '⚠️ Low Stock'
                  : '● In Stock'}
              </Text>
            </View>
          </View>

          <View style={styles.heroStockRow}>
            <Text style={[styles.heroStockKg, { color: colors.text }]}>
              {remainingStock.toFixed(2)}
              <Text style={[styles.heroStockUnit, { color: colors.textMuted }]}> kg</Text>
            </Text>

            {estimates.remainingQtyEst > 0 && (
              <View style={styles.heroBirdsRight}>
                <Text style={[styles.heroBirdsCount, { color: colors.primary }]}>
                  ~{estimates.remainingQtyEst}
                </Text>
                <Text style={[styles.heroBirdsLabel, { color: colors.textMuted }]}>
                  birds left
                </Text>
              </View>
            )}
          </View>

          {/* Stock Progress Bar */}
          <View style={styles.progressBarWrap}>
            <View
              style={[
                styles.progressTrack,
                { backgroundColor: colors.cardElevated, borderColor: colors.border },
              ]}
            >
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${stockPercentage}%`,
                    backgroundColor:
                      stockPercentage < 20
                        ? colors.danger
                        : stockPercentage < 40
                        ? colors.warning
                        : colors.success,
                  },
                ]}
              />
            </View>
            <View style={styles.progressLabels}>
              <Text style={[styles.progressLabelText, { color: colors.textMuted }]}>
                Sold: {totalKgSoldToday.toFixed(2)} kg{' '}
                {totalPiecesSoldToday > 0
                  ? `(${totalPiecesSoldToday} pcs)`
                  : estimates.soldQtyEst > 0
                  ? `(~${estimates.soldQtyEst} birds)`
                  : ''}
              </Text>
              <Text style={[styles.progressLabelText, { color: colors.textMuted }]}>
                Total: {totalKg.toFixed(2)} kg
              </Text>
            </View>
          </View>
        </View>

        {/* 2. Stock Metrics Grid (3 cards) */}
        <View style={styles.metricsGrid}>
          <View
            style={[
              styles.metricCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: colors.textMuted }]}>Opening</Text>
            <Text style={[styles.metricValue, { color: colors.text }]}>
              {parsedOpeningStock.toFixed(1)} kg
            </Text>
            {parsedOpeningQty > 0 && (
              <Text style={[styles.metricSub, { color: colors.textSubtle }]}>
                ~{parsedOpeningQty} birds
              </Text>
            )}
          </View>

          <View
            style={[
              styles.metricCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: colors.primary }]}>Purchased</Text>
            <Text style={[styles.metricValue, { color: colors.primary }]}>
              +{parsedPurchased.toFixed(1)} kg
            </Text>
            {parsedPurchasedQty > 0 && (
              <Text style={[styles.metricSub, { color: colors.textSubtle }]}>
                ~{parsedPurchasedQty} birds
              </Text>
            )}
          </View>

          <View
            style={[
              styles.metricCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.metricLabel, { color: colors.success }]}>Sold Today</Text>
            <Text style={[styles.metricValue, { color: colors.success }]}>
              -{totalKgSoldToday.toFixed(1)} kg
            </Text>
            <Text style={[styles.metricSub, { color: colors.textSubtle }]}>
              {totalPiecesSoldToday > 0
                ? `${totalPiecesSoldToday} pcs`
                : estimates.soldQtyEst > 0
                ? `~${estimates.soldQtyEst} birds`
                : '0 pcs'}
            </Text>
          </View>
        </View>

        {/* 3. Streamlined Stock & Daily Rate Form */}
        <View
          style={[
            styles.entryCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.entryHeader}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>
              Update Daily Stock & Price
            </Text>
            <Text style={[styles.cardDate, { color: colors.textMuted }]}>{todayStr}</Text>
          </View>

          {/* Daily Selling Rate Input with Trend Indicator */}
          <View
            style={[
              styles.rateInputBox,
              {
                backgroundColor: isDark ? '#0b1120' : '#f8fafc',
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.rateInputHeader}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Today's Selling Rate (₹ / kg) *
              </Text>
              {priceTrend === 'up' && (
                <View style={[styles.trendBadge, { backgroundColor: colors.dangerBg }]}>
                  <MaterialCommunityIcons name="trending-up" size={12} color={colors.dangerLight} />
                  <Text style={[styles.trendText, { color: colors.dangerLight }]}>Rate Up</Text>
                </View>
              )}
              {priceTrend === 'down' && (
                <View style={[styles.trendBadge, { backgroundColor: colors.successBg }]}>
                  <MaterialCommunityIcons name="trending-down" size={12} color={colors.successLight} />
                  <Text style={[styles.trendText, { color: colors.successLight }]}>Rate Down</Text>
                </View>
              )}
            </View>

            <View style={styles.inputWrap}>
              <Text style={[styles.currencyPrefix, { color: colors.primary }]}>₹</Text>
              <TextInput
                style={[
                  styles.rateInputField,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.primary,
                    color: colors.text,
                  },
                ]}
                placeholder="220"
                placeholderTextColor={colors.textSubtle}
                keyboardType="decimal-pad"
                value={pricePerKg}
                onChangeText={setPricePerKg}
                selectTextOnFocus
              />
            </View>
            <Text style={[styles.rateHelperText, { color: colors.textSubtle }]}>
              Pre-fills automatically when logging sales today.
            </Text>
          </View>

          {/* Morning Opening Stock Inputs */}
          <View style={{ marginBottom: 14 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              Morning Opening Stock
            </Text>
            <View style={styles.twoColGrid}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.subFieldLabel, { color: colors.textMuted }]}>
                  Weight (kg)
                </Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: colors.inputBorder,
                        color: colors.text,
                      },
                    ]}
                    placeholder="0.0"
                    placeholderTextColor={colors.textSubtle}
                    keyboardType="decimal-pad"
                    value={openingStock}
                    onChangeText={setOpeningStock}
                    selectTextOnFocus
                  />
                  <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>kg</Text>
                </View>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={[styles.subFieldLabel, { color: colors.textMuted }]}>
                  Pieces (count)
                </Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: colors.inputBorder,
                        color: colors.text,
                      },
                    ]}
                    placeholder="0"
                    placeholderTextColor={colors.textSubtle}
                    keyboardType="number-pad"
                    value={openingQty}
                    onChangeText={setOpeningQty}
                    selectTextOnFocus
                  />
                  <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>pcs</Text>
                </View>
              </View>
            </View>
          </View>

          {/* New Stock Received Today Inputs */}
          <View style={{ marginBottom: 20 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              New Stock Purchased / Received
            </Text>
            <View style={styles.twoColGrid}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.subFieldLabel, { color: colors.textMuted }]}>
                  Weight (kg)
                </Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: colors.inputBorder,
                        color: colors.text,
                      },
                    ]}
                    placeholder="0.0"
                    placeholderTextColor={colors.textSubtle}
                    keyboardType="decimal-pad"
                    value={purchased}
                    onChangeText={setPurchased}
                    selectTextOnFocus
                  />
                  <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>kg</Text>
                </View>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={[styles.subFieldLabel, { color: colors.textMuted }]}>
                  Pieces (count)
                </Text>
                <View style={styles.inputWrap}>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.inputBg,
                        borderColor: colors.inputBorder,
                        color: colors.text,
                      },
                    ]}
                    placeholder="0"
                    placeholderTextColor={colors.textSubtle}
                    keyboardType="number-pad"
                    value={purchasedQty}
                    onChangeText={setPurchasedQty}
                    selectTextOnFocus
                  />
                  <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>pcs</Text>
                </View>
              </View>
            </View>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              { backgroundColor: colors.primary },
              isSaving && styles.submitBtnDisabled,
            ]}
            onPress={handleSaveStock}
            disabled={isSaving}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="content-save-outline" size={20} color="#ffffff" />
            <Text style={styles.submitBtnText}>
              {isSaving ? 'Saving Stock...' : 'Save Stock & Daily Price'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 4. Recent Rate History Log (Last 7 Days) */}
        {priceHistory.length > 0 && (
          <View
            style={[
              styles.historyCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.historyCardHeader}>
              <MaterialCommunityIcons name="trending-up" size={15} color={colors.primary} />
              <Text style={[styles.historyCardTitle, { color: colors.textMuted }]}>
                Recent Rate History
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rateHistoryScroll}
            >
              {priceHistory.map((item) => (
                <View
                  key={item.date}
                  style={[
                    styles.rateHistoryPill,
                    {
                      backgroundColor: colors.cardElevated,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text style={[styles.rateHistoryDate, { color: colors.textMuted }]}>
                    {item.date.slice(5)}
                  </Text>
                  <Text style={[styles.rateHistoryPrice, { color: colors.primary }]}>
                    {formatINR(item.price)}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>

      {/* Standardized AppDialog */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        onConfirm={closeDialog}
        onCancel={closeDialog}
      />
    </KeyboardAvoidingView>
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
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
  rateBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'flex-end',
  },
  rateBadgeLabel: {
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  rateBadgeValue: {
    fontSize: 14,
    fontWeight: '900',
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  heroCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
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
    marginBottom: 8,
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
  stockStatusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
  },
  stockStatusText: {
    fontSize: 11,
    fontWeight: '800',
  },
  heroStockRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: 12,
  },
  heroStockKg: {
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  heroStockUnit: {
    fontSize: 14,
    fontWeight: '500',
  },
  heroBirdsRight: {
    alignItems: 'flex-end',
  },
  heroBirdsCount: {
    fontSize: 20,
    fontWeight: '900',
  },
  heroBirdsLabel: {
    fontSize: 11,
    fontWeight: '600',
  },
  progressBarWrap: {
    gap: 6,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    borderWidth: 1,
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  progressLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  progressLabelText: {
    fontSize: 10,
    fontWeight: '600',
  },
  metricsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  metricCard: {
    flex: 1,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '900',
  },
  metricSub: {
    fontSize: 10,
    marginTop: 2,
  },
  entryCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  entryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  cardDate: {
    fontSize: 11,
    fontWeight: '600',
  },
  rateInputBox: {
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  rateInputHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  trendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  trendText: {
    fontSize: 10,
    fontWeight: '800',
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  currencyPrefix: {
    position: 'absolute',
    left: 12,
    fontSize: 20,
    fontWeight: '900',
    zIndex: 1,
  },
  rateInputField: {
    height: 52,
    borderRadius: 14,
    paddingLeft: 30,
    paddingRight: 14,
    fontSize: 22,
    fontWeight: '900',
    borderWidth: 2,
  },
  rateHelperText: {
    fontSize: 10,
    marginTop: 4,
  },
  twoColGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  subFieldLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  input: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '700',
    borderWidth: 1,
  },
  inputUnit: {
    position: 'absolute',
    right: 12,
    fontSize: 12,
    fontWeight: '700',
  },
  submitBtn: {
    height: 52,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  historyCard: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  historyCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  historyCardTitle: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  rateHistoryScroll: {
    gap: 8,
  },
  rateHistoryPill: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    borderWidth: 1,
    minWidth: 80,
  },
  rateHistoryDate: {
    fontSize: 10,
    fontWeight: '600',
  },
  rateHistoryPrice: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 2,
  },
});
