import React from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  TouchableWithoutFeedback,
  Dimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';

export type DialogType = 'success' | 'error' | 'warning' | 'info' | 'confirm' | 'destructive' | 'loading';

export interface AppDialogProps {
  visible: boolean;
  type?: DialogType;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  isProcessing?: boolean;
}

export function AppDialog({
  visible,
  type = 'info',
  title,
  message,
  confirmLabel = 'OK',
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
  isProcessing = false,
}: AppDialogProps) {
  const { colors, isDark } = useTheme();

  if (!visible) return null;

  const isConfirmType = type === 'confirm' || type === 'destructive';
  const isLoadingType = type === 'loading';

  const getIconConfig = () => {
    switch (type) {
      case 'success':
        return { name: 'check-circle-outline' as const, color: '#10b981' };
      case 'error':
        return { name: 'alert-circle-outline' as const, color: '#ef4444' };
      case 'warning':
        return { name: 'alert-outline' as const, color: '#f59e0b' };
      case 'destructive':
        return { name: 'trash-can-outline' as const, color: '#ef4444' };
      case 'loading':
        return { name: 'loading' as const, color: colors.primary };
      case 'confirm':
        return { name: 'help-circle-outline' as const, color: colors.primary };
      case 'info':
      default:
        return { name: 'information-outline' as const, color: '#3b82f6' };
    }
  };

  const icon = getIconConfig();

  const handleDismiss = () => {
    if (isProcessing || isLoadingType) return;
    if (onCancel) onCancel();
    else if (onConfirm) onConfirm();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleDismiss}
      statusBarTranslucent
    >
      <TouchableWithoutFeedback onPress={handleDismiss}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.card,
                  borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)',
                },
              ]}
            >
              {/* Icon & Title */}
              <View style={styles.header}>
                <View
                  style={[
                    styles.iconCircle,
                    { backgroundColor: `${icon.color}18` },
                  ]}
                >
                  {isLoadingType ? (
                    <ActivityIndicator size="small" color={icon.color} />
                  ) : (
                    <MaterialCommunityIcons name={icon.name} size={28} color={icon.color} />
                  )}
                </View>
                <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
              </View>

              {/* Message */}
              <Text style={[styles.message, { color: colors.textMuted }]}>{message}</Text>

              {/* Action Buttons */}
              <View style={styles.actions}>
                {isConfirmType && onCancel && (
                  <TouchableOpacity
                    style={[
                      styles.btn,
                      styles.cancelBtn,
                      {
                        backgroundColor: colors.cardElevated,
                        borderColor: colors.border,
                      },
                    ]}
                    onPress={onCancel}
                    disabled={isProcessing}
                    activeOpacity={0.7}
                  >
                    <Text style={[styles.btnText, { color: colors.text }]}>{cancelLabel}</Text>
                  </TouchableOpacity>
                )}

                {!isLoadingType && (
                  <TouchableOpacity
                    style={[
                      styles.btn,
                      styles.confirmBtn,
                      {
                        backgroundColor:
                          type === 'destructive'
                            ? '#ef4444'
                            : type === 'warning'
                            ? '#f59e0b'
                            : colors.primary,
                        opacity: isProcessing ? 0.7 : 1,
                      },
                    ]}
                    onPress={onConfirm || onCancel}
                    disabled={isProcessing}
                    activeOpacity={0.8}
                  >
                    {isProcessing ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={[styles.btnText, styles.confirmBtnText]}>{confirmLabel}</Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    width: Math.min(width - 48, 380),
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'flex-end',
  },
  btn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  cancelBtn: {
    borderWidth: 1,
    flex: 1,
  },
  confirmBtn: {
    flex: 1,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  confirmBtnText: {
    color: '#ffffff',
    fontWeight: '700',
  },
});

