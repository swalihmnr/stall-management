import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';

interface RestoreConfirmModalProps {
  visible: boolean;
  fileName: string;
  counts: {
    sales: number;
    expenses: number;
    stock: number;
  };
  onConfirm: () => void;
  onCancel: () => void;
}

export function RestoreConfirmModal({
  visible,
  fileName,
  counts,
  onConfirm,
  onCancel,
}: RestoreConfirmModalProps) {
  const { colors } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.dialog,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <View style={styles.header}>
            <View style={styles.iconWrap}>
              <MaterialCommunityIcons name="alert-circle" size={24} color={colors.warning} />
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: colors.text }]}>Confirm Backup Restore</Text>
              <Text style={[styles.subtitle, { color: colors.textMuted }]} numberOfLines={1}>
                {fileName}
              </Text>
            </View>
          </View>

          <Text style={[styles.message, { color: colors.textMuted }]}>
            This backup file contains the following business records to merge into your local database:
          </Text>

          <View
            style={[
              styles.countsCard,
              { backgroundColor: colors.cardElevated, borderColor: colors.border },
            ]}
          >
            <View style={styles.countRow}>
              <Text style={[styles.countLabel, { color: colors.text }]}>Sales Records:</Text>
              <Text style={[styles.countValue, { color: colors.success }]}>{counts.sales}</Text>
            </View>
            <View style={styles.countRow}>
              <Text style={[styles.countLabel, { color: colors.text }]}>Expense Items:</Text>
              <Text style={[styles.countValue, { color: colors.danger }]}>{counts.expenses}</Text>
            </View>
            <View style={styles.countRow}>
              <Text style={[styles.countLabel, { color: colors.text }]}>Stock Days:</Text>
              <Text style={[styles.countValue, { color: colors.primary }]}>{counts.stock}</Text>
            </View>
          </View>

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[
                styles.cancelBtn,
                { backgroundColor: colors.cardElevated, borderColor: colors.border },
              ]}
              onPress={onCancel}
              activeOpacity={0.8}
            >
              <Text style={[styles.cancelBtnText, { color: colors.text }]}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: colors.primary }]}
              onPress={onConfirm}
              activeOpacity={0.85}
            >
              <Text style={styles.confirmBtnText}>Confirm Restore</Text>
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
    maxWidth: 360,
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconWrap: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  message: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
  },
  countsCard: {
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    gap: 8,
    marginBottom: 18,
  },
  countRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  countLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  countValue: {
    fontSize: 15,
    fontWeight: '800',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelBtn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  confirmBtn: {
    flex: 1.2,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
});

