import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { formatINR } from '../../../shared/src/calculations';
import { PaymentMethod } from '../../../shared/src/types';

interface TransactionRowProps {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  paymentMethod?: PaymentMethod;
  amount: number;
  amountColor?: string;
  time?: string;
  onDelete?: () => void;
}

export function TransactionRow({
  title,
  subtitle,
  badge,
  paymentMethod,
  amount,
  amountColor,
  time,
  onDelete,
}: TransactionRowProps) {
  const { colors, isDark } = useTheme();

  const amtColor =
    amountColor || (paymentMethod ? colors.success : colors.danger);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: colors.card, borderColor: colors.border },
      ]}
    >
      <View style={styles.left}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
            {title}
          </Text>
          {badge ? (
            <View
              style={[
                styles.badge,
                { backgroundColor: isDark ? '#334155' : '#e2e8f0' },
              ]}
            >
              <Text style={[styles.badgeText, { color: isDark ? '#cbd5e1' : '#475569' }]}>
                {badge}
              </Text>
            </View>
          ) : null}
          {paymentMethod ? (
            <View
              style={[
                styles.payBadge,
                {
                  backgroundColor:
                    paymentMethod === 'cash'
                      ? isDark ? '#064e3b' : '#ecfdf5'
                      : isDark ? '#312e81' : '#eef2ff',
                },
              ]}
            >
              <MaterialCommunityIcons
                name={paymentMethod === 'cash' ? 'cash' : 'qrcode'}
                size={11}
                color={paymentMethod === 'cash' ? colors.success : colors.upi}
              />
              <Text
                style={[
                  styles.payText,
                  { color: paymentMethod === 'cash' ? colors.success : colors.upi },
                ]}
              >
                {paymentMethod === 'cash' ? 'Cash' : 'UPI'}
              </Text>
            </View>
          ) : null}
        </View>
        <View style={styles.subRow}>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          {time ? (
            <Text style={[styles.time, { color: colors.textSubtle }]}>{time}</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.right}>
        <Text style={[styles.amount, { color: amtColor }]}>{formatINR(amount)}</Text>
        {onDelete ? (
          <TouchableOpacity
            onPress={onDelete}
            style={[
              styles.deleteBtn,
              { backgroundColor: isDark ? '#334155' : '#fee2e2' },
            ]}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <MaterialCommunityIcons name="trash-can-outline" size={16} color={colors.danger} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 3,
    elevation: 1,
  },
  left: {
    flex: 1,
    marginRight: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
    flexWrap: 'wrap',
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  payBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  payText: {
    fontSize: 10,
    fontWeight: '800',
  },
  subRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  subtitle: {
    fontSize: 12,
    flex: 1,
  },
  time: {
    fontSize: 11,
  },
  right: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: 10,
    alignSelf: 'center',
  },
  amount: {
    fontSize: 16,
    fontWeight: '800',
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
