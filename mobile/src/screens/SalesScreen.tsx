import React, { useState, useEffect, useCallback } from 'react';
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
import { TransactionRow } from '../components/TransactionRow';
import { ConfirmModal } from '../components/ConfirmModal';
import { insertSale, deleteSale, getTodaySales } from '../database/saleRepo';
import { getStockByDate } from '../database/stockRepo';
import { calculateSaleTotal, formatINR } from '../../../shared/src/calculations';
import { validateSaleInput } from '../../../shared/src/validation';
import { Sale, PaymentMethod } from '../../../shared/src/types';
import { AppDialog, DialogType } from '../components/AppDialog';

export function SalesScreen() {
  const { colors, isDark } = useTheme();
  const [weight, setWeight] = useState('');
  const [pieces, setPieces] = useState('');
  const [pricePerKg, setPricePerKg] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [todaySales, setTodaySales] = useState<Sale[]>([]);
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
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
      const [sales, stock] = await Promise.all([
        getTodaySales(todayStr),
        getStockByDate(todayStr),
      ]);
      setTodaySales(sales);
      if (stock && stock.pricePerKg > 0) {
        setPricePerKg(stock.pricePerKg.toString());
      }
    } catch (err) {
      console.error('Failed to load sales data:', err);
    }
  }, [todayStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const parsedWeight = parseFloat(weight) || 0;
  const parsedPrice = parseFloat(pricePerKg) || 0;
  const parsedPieces = pieces ? parseInt(pieces, 10) : undefined;
  const currentTotal = calculateSaleTotal(parsedWeight, parsedPrice);

  const handleRecordSale = async () => {
    const validation = validateSaleInput(parsedWeight, parsedPrice, parsedPieces);
    if (!validation.isValid) {
      showDialog('Invalid Sale Input', validation.errors.join('\n'), 'warning');
      return;
    }

    setIsSubmitting(true);
    try {
      const newSale: Sale = {
        id: `sale_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        date: todayStr,
        weight: parsedWeight,
        pieces: parsedPieces,
        pricePerKg: parsedPrice,
        totalAmount: currentTotal,
        paymentMethod,
        createdAt: Date.now(),
        synced: false,
      };

      await insertSale(newSale);
      setWeight('');
      setPieces('');
      const pieceTxt = newSale.pieces ? ` (${newSale.pieces} pcs)` : '';
      setFeedback(`✓ Saved: ${newSale.weight} kg${pieceTxt} → ${formatINR(newSale.totalAmount)}`);
      setTimeout(() => setFeedback(null), 3000);
      await loadData();
    } catch (err: any) {
      showDialog('Database Error', err.message || 'Could not save sale', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!saleToDelete) return;
    try {
      await deleteSale(saleToDelete.id);
      setFeedback(`✓ Sale of ${saleToDelete.weight} kg deleted & stock updated`);
      setTimeout(() => setFeedback(null), 3000);
      setSaleToDelete(null);
      await loadData();
    } catch (err: any) {
      showDialog('Error', err.message || 'Could not delete sale', 'error');
    }
  };

  const totalKgToday = todaySales.reduce((a, s) => a + s.weight, 0);
  const totalAmountToday = todaySales.reduce((a, s) => a + s.totalAmount, 0);
  const cashTotal = todaySales
    .filter((s) => s.paymentMethod === 'cash')
    .reduce((a, s) => a + s.totalAmount, 0);
  const upiTotal = todaySales
    .filter((s) => s.paymentMethod === 'upi')
    .reduce((a, s) => a + s.totalAmount, 0);
  const totalPiecesSold = todaySales.reduce((a, s) => a + (s.pieces || 0), 0);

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
            <Text style={[styles.pageTitle, { color: colors.text }]}>Sales Counter</Text>
            <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
              Record chicken sales & payments
            </Text>
          </View>
          {todaySales.length > 0 && (
            <View style={styles.headerTotal}>
              <Text style={[styles.headerTotalLabel, { color: colors.textMuted }]}>
                Today's Total
              </Text>
              <Text style={[styles.headerTotalValue, { color: colors.success }]}>
                {formatINR(totalAmountToday)}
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

        {/* Entry Card */}
        <View
          style={[
            styles.entryCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>New Sale Entry</Text>

          {/* Weight + Pieces row */}
          <View style={styles.inputRow}>
            <View style={{ flex: 2 }}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Weight (kg) *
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
                  value={weight}
                  onChangeText={setWeight}
                  selectTextOnFocus
                />
                <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>kg</Text>
              </View>
            </View>

            <View style={{ flex: 1.2 }}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Pieces (Birds)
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
                  value={pieces}
                  onChangeText={setPieces}
                />
                <Text style={[styles.inputUnit, { color: colors.textSubtle }]}>pcs</Text>
              </View>
            </View>
          </View>

          {/* Price per kg */}
          <View style={{ marginBottom: 14 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              Selling Rate (₹ / kg) *
            </Text>
            <View style={styles.inputWrap}>
              <Text style={[styles.currencyPrefix, { color: colors.primary }]}>₹</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                    paddingLeft: 30,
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
          </View>

          {/* Payment Method Toggle */}
          <Text style={[styles.inputLabel, { color: colors.textMuted }]}>Payment Method</Text>
          <View style={styles.paymentRow}>
            <TouchableOpacity
              style={[
                styles.payBtn,
                {
                  backgroundColor:
                    paymentMethod === 'cash'
                      ? colors.cashBg
                      : colors.cardElevated,
                  borderColor:
                    paymentMethod === 'cash' ? colors.success : colors.border,
                },
              ]}
              onPress={() => setPaymentMethod('cash')}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons
                name="cash"
                size={20}
                color={paymentMethod === 'cash' ? colors.success : colors.textMuted}
              />
              <Text
                style={[
                  styles.payBtnText,
                  {
                    color:
                      paymentMethod === 'cash' ? colors.success : colors.textMuted,
                  },
                ]}
              >
                💵 Cash
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.payBtn,
                {
                  backgroundColor:
                    paymentMethod === 'upi' ? colors.upiBg : colors.cardElevated,
                  borderColor:
                    paymentMethod === 'upi' ? colors.upi : colors.border,
                },
              ]}
              onPress={() => setPaymentMethod('upi')}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons
                name="qrcode-scan"
                size={18}
                color={paymentMethod === 'upi' ? colors.upi : colors.textMuted}
              />
              <Text
                style={[
                  styles.payBtnText,
                  {
                    color:
                      paymentMethod === 'upi' ? colors.upi : colors.textMuted,
                  },
                ]}
              >
                📲 UPI
              </Text>
            </TouchableOpacity>
          </View>

          {/* Live Total Preview Box */}
          <View
            style={[
              styles.totalPreview,
              {
                backgroundColor: isDark ? '#0b1120' : '#f8fafc',
                borderColor: colors.border,
              },
            ]}
          >
            <Text style={[styles.totalPreviewLabel, { color: colors.textMuted }]}>
              Total Amount
            </Text>
            <Text style={[styles.totalPreviewValue, { color: colors.primary }]}>
              {formatINR(currentTotal)}
            </Text>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              { backgroundColor: colors.primary },
              (isSubmitting || parsedWeight <= 0 || parsedPrice <= 0) &&
                styles.submitBtnDisabled,
            ]}
            onPress={handleRecordSale}
            disabled={isSubmitting || parsedWeight <= 0 || parsedPrice <= 0}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="cash-plus" size={20} color="#ffffff" />
            <Text style={styles.submitBtnText}>
              {isSubmitting ? 'Saving Sale...' : 'Record Sale'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 3-Column Summary Cards */}
        {todaySales.length > 0 && (
          <View style={styles.summaryRow}>
            <View
              style={[
                styles.summaryCard,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.textMuted }]}>Weight</Text>
              <Text style={[styles.summaryValue, { color: colors.text }]}>
                {totalKgToday.toFixed(2)}
                <Text style={[styles.summaryUnit, { color: colors.textMuted }]}> kg</Text>
              </Text>
              {totalPiecesSold > 0 && (
                <Text style={[styles.summaryExtra, { color: colors.primary }]}>
                  {totalPiecesSold} pcs
                </Text>
              )}
            </View>

            <View
              style={[
                styles.summaryCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderLeftColor: colors.success,
                  borderLeftWidth: 3,
                },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.success }]}>Cash</Text>
              <Text style={[styles.summaryValue, { color: colors.success }]}>
                {formatINR(cashTotal)}
              </Text>
            </View>

            <View
              style={[
                styles.summaryCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderLeftColor: colors.upi,
                  borderLeftWidth: 3,
                },
              ]}
            >
              <Text style={[styles.summaryLabel, { color: colors.upi }]}>UPI</Text>
              <Text style={[styles.summaryValue, { color: colors.upi }]}>
                {formatINR(upiTotal)}
              </Text>
            </View>
          </View>
        )}

        {/* Today's Sales History List */}
        <View style={styles.historySection}>
          <View style={styles.historyHeader}>
            <View>
              <Text style={[styles.historyTitle, { color: colors.text }]}>
                Today's Log ({todaySales.length})
              </Text>
              <Text style={[styles.historySub, { color: colors.textSubtle }]}>
                Tap trash to remove record & restore stock
              </Text>
            </View>
            {todaySales.length > 0 && (
              <Text style={[styles.historyTotal, { color: colors.success }]}>
                {formatINR(totalAmountToday)}
              </Text>
            )}
          </View>

          {todaySales.length === 0 ? (
            <View
              style={[
                styles.emptyList,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No sales recorded yet today
              </Text>
            </View>
          ) : (
            todaySales.map((sale, idx) => (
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
                onDelete={() => setSaleToDelete(sale)}
              />
            ))
          )}
        </View>

        <ConfirmModal
          visible={Boolean(saleToDelete)}
          title="Delete Sale Record?"
          message={
            saleToDelete
              ? `Are you sure you want to delete this sale of ${saleToDelete.weight} kg (${formatINR(
                  saleToDelete.totalAmount
                )})? This will adjust your stock and totals.`
              : ''
          }
          confirmLabel="Delete Sale"
          cancelLabel="Cancel"
          isDestructive={true}
          onConfirm={handleConfirmDelete}
          onCancel={() => setSaleToDelete(null)}
        />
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
  headerTotal: {
    alignItems: 'flex-end',
  },
  headerTotalLabel: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  headerTotalValue: {
    fontSize: 18,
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
  entryCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 16,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  input: {
    height: 52,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 18,
    fontWeight: '800',
    borderWidth: 1,
  },
  currencyPrefix: {
    position: 'absolute',
    left: 12,
    fontSize: 18,
    fontWeight: '800',
    zIndex: 1,
  },
  inputUnit: {
    position: 'absolute',
    right: 14,
    fontSize: 13,
    fontWeight: '700',
  },
  paymentRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
    marginTop: 6,
  },
  payBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 14,
    borderWidth: 2,
  },
  payBtnText: {
    fontSize: 14,
    fontWeight: '800',
  },
  totalPreview: {
    borderRadius: 14,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
  },
  totalPreviewLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  totalPreviewValue: {
    fontSize: 26,
    fontWeight: '900',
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
    fontSize: 16,
    fontWeight: '800',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  summaryCard: {
    flex: 1,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: '800',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '900',
  },
  summaryUnit: {
    fontSize: 10,
    fontWeight: '500',
  },
  summaryExtra: {
    fontSize: 10,
    fontWeight: '800',
    marginTop: 1,
  },
  historySection: {
    marginBottom: 16,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 10,
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  historySub: {
    fontSize: 11,
    marginTop: 2,
  },
  historyTotal: {
    fontSize: 16,
    fontWeight: '900',
  },
  emptyList: {
    padding: 24,
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
