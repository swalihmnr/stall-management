import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../theme';

interface NumberKeypadProps {
  onPressDigit: (digit: string) => void;
  onPressBackspace: () => void;
  onPressClear: () => void;
}

export function NumberKeypad({ onPressDigit, onPressBackspace, onPressClear }: NumberKeypadProps) {
  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['.', '0', 'backspace'],
  ];

  return (
    <View style={styles.container}>
      {rows.map((row, rowIndex) => (
        <View key={`row-${rowIndex}`} style={styles.row}>
          {row.map((btn) => {
            if (btn === 'backspace') {
              return (
                <TouchableOpacity
                  key="btn-backspace"
                  onPress={onPressBackspace}
                  onLongPress={onPressClear}
                  style={[styles.key, styles.specialKey]}
                  activeOpacity={0.7}
                >
                  <MaterialCommunityIcons name="backspace-outline" size={26} color={theme.colors.textDark} />
                </TouchableOpacity>
              );
            }

            return (
              <TouchableOpacity
                key={`btn-${btn}`}
                onPress={() => onPressDigit(btn)}
                style={styles.key}
                activeOpacity={0.7}
              >
                <Text style={styles.keyText}>{btn}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: theme.colors.cardDark,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  key: {
    flex: 1,
    height: 58,
    backgroundColor: theme.colors.cardElevated,
    borderRadius: theme.borderRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderDark,
  },
  specialKey: {
    backgroundColor: '#475569',
  },
  keyText: {
    fontSize: 24,
    fontWeight: '700',
    color: theme.colors.textDark,
  },
});

