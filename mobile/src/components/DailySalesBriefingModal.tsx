import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Pressable,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';

interface DailySalesBriefingModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirmRate: (rate: number, goToSales: boolean) => void;
  currentRate: number;
  remainingStockKg: number;
  remainingBirdsQty: number;
}

export function DailySalesBriefingModal({
  visible,
  onClose,
  onConfirmRate,
  currentRate,
  remainingStockKg,
  remainingBirdsQty,
}: DailySalesBriefingModalProps) {
  const { colors, isDark } = useTheme();
  const [rateInput, setRateInput] = useState(
    currentRate > 0 ? currentRate.toString() : '220'
  );

  useEffect(() => {
    if (currentRate > 0) {
      setRateInput(currentRate.toString());
    }
  }, [currentRate]);

  const parsedRate = parseFloat(rateInput) || 0;

  const adjustRate = (delta: number) => {
    const next = Math.max(10, parsedRate + delta);
    setRateInput(next.toString());
  };

  const handleConfirmAndGoToSales = () => {
    if (parsedRate > 0) {
      onConfirmRate(parsedRate, true);
    }
    onClose();
  };

  const handleKeepRateAndContinue = () => {
    if (parsedRate > 0) {
      onConfirmRate(parsedRate, false);
    }
    onClose();
  };

  const todayFormatted = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          {/* Close button */}
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={onClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          {/* Morning Header */}
          <View style={styles.header}>
            <View style={styles.sunBadge}>
              <Text style={styles.sunEmoji}>🌅</Text>
            </View>
            <View style={styles.headerText}>
              <View style={styles.titleRow}>
                <Text style={[styles.title, { color: colors.text }]}>Good Morning!</Text>
                <View style={styles.tagBadge}>
                  <Text style={styles.tagBadgeText}>1st Opening</Text>
                </View>
              </View>
              <Text style={[styles.subtitle, { color: colors.textMuted }]}>
                {todayFormatted} • Set today's rate
              </Text>
            </View>
          </View>

          {/* Price Input & Quick Adjusters Card */}
          <View
            style={[
              styles.rateCard,
              {
                backgroundColor: isDark ? '#431407' : '#fff7ed',
                borderColor: isDark ? '#c2410c' : '#fed7aa',
              },
            ]}
          >
            <View style={styles.rateCardHeader}>
              <View style={styles.rateLabelRow}>
                <MaterialCommunityIcons name="trending-up" size={15} color={colors.primary} />
                <Text style={[styles.rateCardTitle, { color: colors.primary }]}>
                  Today's Selling Rate (₹/kg)
                </Text>
              </View>
              {currentRate > 0 && (
                <Text style={[styles.currentRateLabel, { color: colors.textMuted }]}>
                  Current: ₹{currentRate}/kg
                </Text>
              )}
            </View>

            {/* Steppers & Rate Input */}
            <View style={styles.stepperRow}>
              <TouchableOpacity
                style={[
                  styles.stepBtn,
                  { backgroundColor: colors.cardElevated, borderColor: colors.border },
                ]}
                onPress={() => adjustRate(-5)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="minus" size={20} color={colors.text} />
              </TouchableOpacity>

              <View style={styles.inputWrap}>
                <Text style={styles.currencyPrefix}>₹</Text>
                <TextInput
                  style={[
                    styles.rateInput,
                    {
                      backgroundColor: colors.cardElevated,
                      borderColor: colors.primary,
                      color: colors.text,
                    },
                  ]}
                  keyboardType="decimal-pad"
                  value={rateInput}
                  onChangeText={setRateInput}
                  selectTextOnFocus
                />
              </View>

              <TouchableOpacity
                style={[
                  styles.stepBtn,
                  { backgroundColor: colors.cardElevated, borderColor: colors.border },
                ]}
                onPress={() => adjustRate(5)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="plus" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            {/* Quick Presets */}
            <View style={styles.presetsGrid}>
              {[180, 200, 220, 240].map((preset) => (
                <TouchableOpacity
                  key={preset}
                  style={[
                    styles.presetBtn,
                    {
                      backgroundColor:
                        parsedRate === preset ? colors.primary : colors.cardElevated,
                      borderColor:
                        parsedRate === preset ? colors.primaryDark : colors.border,
                    },
                  ]}
                  onPress={() => setRateInput(preset.toString())}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.presetText,
                      { color: parsedRate === preset ? '#ffffff' : colors.text },
                    ]}
                  >
                    ₹{preset}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Current Stock Glance */}
          <View
            style={[
              styles.stockGlance,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <View style={styles.stockGlanceLeft}>
              <View style={styles.stockIconWrap}>
                <MaterialCommunityIcons name="scale" size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={[styles.stockGlanceTitle, { color: colors.text }]}>
                  Available Stock
                </Text>
                <Text style={[styles.stockGlanceSub, { color: colors.textMuted }]}>
                  ~{remainingBirdsQty} birds in stall
                </Text>
              </View>
            </View>
            <Text style={[styles.stockGlanceKg, { color: colors.text }]}>
              {remainingStockKg.toFixed(1)}{' '}
              <Text style={[styles.stockGlanceUnit, { color: colors.textMuted }]}>kg</Text>
            </Text>
          </View>

          {/* Action Buttons */}
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.primaryAction, { backgroundColor: colors.primary }]}
              onPress={handleConfirmAndGoToSales}
              activeOpacity={0.85}
            >
              <Text style={styles.primaryActionText}>
                ✓ Confirm Rate & Open Sales Counter
              </Text>
              <MaterialCommunityIcons name="arrow-right" size={18} color="#ffffff" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.secondaryAction,
                { backgroundColor: colors.cardElevated, borderColor: colors.border },
              ]}
              onPress={handleKeepRateAndContinue}
              activeOpacity={0.8}
            >
              <MaterialCommunityIcons name="check" size={16} color={colors.text} />
              <Text style={[styles.secondaryActionText, { color: colors.text }]}>
                Keep ₹{parsedRate || currentRate || 0}/kg & Continue
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 20,
    elevation: 10,
  },
  closeBtn: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: 10,
    padding: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 16,
  },
  sunBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#f97316',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sunEmoji: {
    fontSize: 24,
  },
  headerText: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  tagBadge: {
    backgroundColor: '#ffedd5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  tagBadgeText: {
    color: '#c2410c',
    fontSize: 10,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  rateCard: {
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  rateCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  rateLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rateCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  currentRateLabel: {
    fontSize: 11,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  stepBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  inputWrap: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
  },
  currencyPrefix: {
    position: 'absolute',
    left: 12,
    color: '#ea580c',
    fontSize: 22,
    fontWeight: '800',
    zIndex: 1,
  },
  rateInput: {
    height: 52,
    borderRadius: 14,
    borderWidth: 2,
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '900',
    paddingLeft: 24,
  },
  presetsGrid: {
    flexDirection: 'row',
    gap: 6,
  },
  presetBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
  },
  presetText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stockGlance: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  stockGlanceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stockIconWrap: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#ffedd5',
  },
  stockGlanceTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  stockGlanceSub: {
    fontSize: 11,
    marginTop: 1,
  },
  stockGlanceKg: {
    fontSize: 18,
    fontWeight: '900',
  },
  stockGlanceUnit: {
    fontSize: 12,
    fontWeight: '400',
  },
  actions: {
    gap: 8,
  },
  primaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    borderRadius: 14,
    paddingHorizontal: 16,
  },
  primaryActionText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  secondaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
});

