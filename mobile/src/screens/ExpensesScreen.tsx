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
  Modal,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../theme';
import { TransactionRow } from '../components/TransactionRow';
import { AppDialog, DialogType } from '../components/AppDialog';
import { insertExpense, deleteExpense, getTodayExpenses } from '../database/expenseRepo';
import {
  getExpenseCategories,
  addExpenseCategory,
  renameExpenseCategory,
  deleteExpenseCategory,
  reorderExpenseCategories,
} from '../database/categoryRepo';
import { formatINR } from '../../../shared/src/calculations';
import { validateExpenseInput } from '../../../shared/src/validation';
import { Expense, ExpenseCategory } from '../../../shared/src/types';

export function ExpensesScreen() {
  const { colors, isDark } = useTheme();
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [todayExpenses, setTodayExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Category Manager Modal state
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');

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
    isProcessing?: boolean;
  }>({ visible: false, title: '', message: '' });

  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadData = useCallback(async () => {
    try {
      const [expenses, loadedCategories] = await Promise.all([
        getTodayExpenses(todayStr),
        getExpenseCategories(),
      ]);
      setTodayExpenses(expenses);
      setCategories(loadedCategories);
    } catch (err) {
      console.error('Failed to load expenses or categories:', err);
    }
  }, [todayStr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const parsedAmount = parseFloat(amount) || 0;

  const handleAddExpense = async () => {
    const validation = validateExpenseInput(description, parsedAmount);
    if (!validation.isValid) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Validation Error',
        message: validation.errors.join('\n'),
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const newExpense: Expense = {
        id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        date: todayStr,
        description: description.trim(),
        amount: parsedAmount,
        createdAt: Date.now(),
        synced: false,
      };

      await insertExpense(newExpense);
      setDescription('');
      setAmount('');
      setFeedback(`✓ Saved expense: ${formatINR(newExpense.amount)}`);
      setTimeout(() => setFeedback(null), 3000);
      await loadData();
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Database Error',
        message: err.message || 'Could not save expense',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const promptDeleteExpense = (expense: Expense) => {
    setDialog({
      visible: true,
      type: 'destructive',
      title: 'Delete Expense?',
      message: `Are you sure you want to delete "${expense.description}" for ${formatINR(expense.amount)}? This cannot be undone.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Keep',
      onCancel: closeDialog,
      onConfirm: async () => {
        closeDialog();
        try {
          await deleteExpense(expense.id);
          setFeedback(`✓ Expense "${expense.description}" removed`);
          setTimeout(() => setFeedback(null), 3000);
          await loadData();
        } catch (err: any) {
          setDialog({
            visible: true,
            type: 'error',
            title: 'Delete Failed',
            message: err.message || 'Could not delete expense',
            confirmLabel: 'OK',
            onConfirm: closeDialog,
          });
        }
      },
    });
  };

  // ── Category Management Operations ─────────────────────────────────────────

  const handleCreateCategory = async () => {
    const trimmed = newCatName.trim();
    if (!trimmed) {
      setDialog({
        visible: true,
        type: 'warning',
        title: 'Category Name Required',
        message: 'Please enter a name for the new quick category.',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
      return;
    }
    try {
      const updated = await addExpenseCategory(trimmed);
      setCategories(updated);
      setNewCatName('');
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Could Not Add Category',
        message: err.message || 'Failed to add category',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  const handleSaveRename = async (catId: string) => {
    const trimmed = editingCatName.trim();
    if (!trimmed) return;
    try {
      const updated = await renameExpenseCategory(catId, trimmed);
      setCategories(updated);
      setEditingCatId(null);
      setEditingCatName('');
    } catch (err: any) {
      setDialog({
        visible: true,
        type: 'error',
        title: 'Rename Failed',
        message: err.message || 'Failed to rename category',
        confirmLabel: 'OK',
        onConfirm: closeDialog,
      });
    }
  };

  const promptDeleteCategory = (cat: ExpenseCategory) => {
    setDialog({
      visible: true,
      type: 'destructive',
      title: 'Delete Category?',
      message: `Delete quick category "${cat.name}"?\n\nNote: All past expenses recorded under this category will remain completely intact.`,
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
      onCancel: closeDialog,
      onConfirm: async () => {
        closeDialog();
        try {
          const updated = await deleteExpenseCategory(cat.id);
          setCategories(updated);
          if (description === cat.name) {
            setDescription('');
          }
        } catch (err: any) {
          setDialog({
            visible: true,
            type: 'error',
            title: 'Delete Failed',
            message: err.message || 'Could not delete category',
            confirmLabel: 'OK',
            onConfirm: closeDialog,
          });
        }
      },
    });
  };

  const handleMoveCategory = async (index: number, direction: 'up' | 'down') => {
    const newIdx = direction === 'up' ? index - 1 : index + 1;
    if (newIdx < 0 || newIdx >= categories.length) return;
    const copy = [...categories];
    const [moved] = copy.splice(index, 1);
    copy.splice(newIdx, 0, moved);
    const updated = await reorderExpenseCategories(copy);
    setCategories(updated);
  };

  const totalExpenseToday = todayExpenses.reduce((sum, e) => sum + e.amount, 0);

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
            <Text style={[styles.pageTitle, { color: colors.text }]}>Daily Expenses</Text>
            <Text style={[styles.pageSubtitle, { color: colors.textMuted }]}>
              Track daily shop operational costs
            </Text>
          </View>
          <View style={styles.headerTotal}>
            <Text style={[styles.headerTotalLabel, { color: colors.textMuted }]}>
              Today's Total
            </Text>
            <Text style={[styles.headerTotalValue, { color: colors.danger }]}>
              {formatINR(totalExpenseToday)}
            </Text>
          </View>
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

        {/* Add Expense Card */}
        <View
          style={[
            styles.entryCard,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.cardTitle, { color: colors.text }]}>Record Expense</Text>

          {/* Quick Category Chips Header with Manage Button */}
          <View style={styles.chipsSection}>
            <View style={styles.chipsHeaderRow}>
              <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
                Quick Categories
              </Text>
              <TouchableOpacity
                onPress={() => setShowCategoryModal(true)}
                style={styles.manageCatsBtn}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="pencil-outline" size={14} color={colors.primary} />
                <Text style={[styles.manageCatsText, { color: colors.primary }]}>
                  Manage
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipsScroll}
            >
              {categories.map((cat) => {
                const isSelected = description === cat.name;
                return (
                  <TouchableOpacity
                    key={cat.id}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: isSelected
                          ? isDark ? '#431407' : '#fff7ed'
                          : colors.cardElevated,
                        borderColor: isSelected ? colors.primary : colors.border,
                      },
                    ]}
                    onPress={() => setDescription(cat.name)}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        {
                          color: isSelected ? colors.primary : colors.text,
                          fontWeight: isSelected ? '800' : '600',
                        },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                style={[
                  styles.chip,
                  styles.addCatChip,
                  { backgroundColor: colors.cardElevated, borderColor: colors.border },
                ]}
                onPress={() => setShowCategoryModal(true)}
                activeOpacity={0.7}
              >
                <MaterialCommunityIcons name="plus" size={14} color={colors.primary} />
                <Text style={[styles.chipText, { color: colors.primary, fontWeight: '700' }]}>
                  Add Category
                </Text>
              </TouchableOpacity>
            </ScrollView>
          </View>

          {/* Description Input */}
          <View style={{ marginBottom: 14 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              Description / Note *
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.text,
                },
              ]}
              placeholder="e.g. 50 kg live bird purchase"
              placeholderTextColor={colors.textSubtle}
              value={description}
              onChangeText={setDescription}
            />
          </View>

          {/* Amount Input */}
          <View style={{ marginBottom: 18 }}>
            <Text style={[styles.inputLabel, { color: colors.textMuted }]}>
              Amount (₹) *
            </Text>
            <View style={styles.inputWrap}>
              <Text style={[styles.currencyPrefix, { color: colors.danger }]}>₹</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                    paddingLeft: 30,
                    fontSize: 20,
                    fontWeight: '800',
                  },
                ]}
                placeholder="0"
                placeholderTextColor={colors.textSubtle}
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={setAmount}
              />
            </View>
          </View>

          {/* Submit Button */}
          <TouchableOpacity
            style={[
              styles.submitBtn,
              { backgroundColor: colors.danger },
              (isSubmitting || !description.trim() || parsedAmount <= 0) &&
                styles.submitBtnDisabled,
            ]}
            onPress={handleAddExpense}
            disabled={isSubmitting || !description.trim() || parsedAmount <= 0}
            activeOpacity={0.85}
          >
            <MaterialCommunityIcons name="plus-circle-outline" size={20} color="#fff" />
            <Text style={styles.submitBtnText}>
              {isSubmitting ? 'Saving...' : 'Record Expense'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Today's Expenses List */}
        <View style={styles.historySection}>
          <View style={styles.historyHeader}>
            <View>
              <Text style={[styles.historyTitle, { color: colors.text }]}>
                Today's Recorded Expenses
              </Text>
              <Text style={[styles.historySub, { color: colors.textMuted }]}>
                {todayExpenses.length} {todayExpenses.length === 1 ? 'entry' : 'entries'} today
              </Text>
            </View>
            <Text style={[styles.historyTotal, { color: colors.danger }]}>
              {formatINR(totalExpenseToday)}
            </Text>
          </View>

          {todayExpenses.length === 0 ? (
            <View
              style={[
                styles.emptyList,
                { backgroundColor: colors.card, borderColor: colors.border },
              ]}
            >
              <MaterialCommunityIcons
                name="wallet-outline"
                size={36}
                color={colors.textSubtle}
                style={{ marginBottom: 8 }}
              />
              <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                No expenses recorded yet today
              </Text>
            </View>
          ) : (
            todayExpenses.map((expense) => (
              <TransactionRow
                key={expense.id}
                id={expense.id}
                title={expense.description}
                subtitle={new Date(expense.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                amount={-expense.amount}
                amountColor={colors.danger}
                onDelete={() => promptDeleteExpense(expense)}
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* ── Category Management Modal ─────────────────────────────────────── */}
      <Modal
        visible={showCategoryModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowCategoryModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: colors.text }]}>
                  Manage Quick Categories
                </Text>
                <Text style={[styles.modalSub, { color: colors.textMuted }]}>
                  Add, rename, or reorder categories for fast entry
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowCategoryModal(false)}
                style={styles.modalCloseBtn}
              >
                <MaterialCommunityIcons name="close" size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Add new category input */}
            <View style={styles.addCatRow}>
              <TextInput
                style={[
                  styles.catInput,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.text,
                  },
                ]}
                placeholder="New category (e.g. 🧊 Ice Blocks)"
                placeholderTextColor={colors.textSubtle}
                value={newCatName}
                onChangeText={setNewCatName}
              />
              <TouchableOpacity
                style={[styles.addCatBtn, { backgroundColor: colors.primary }]}
                onPress={handleCreateCategory}
                activeOpacity={0.8}
              >
                <MaterialCommunityIcons name="plus" size={18} color="#fff" />
                <Text style={styles.addCatBtnText}>Add</Text>
              </TouchableOpacity>
            </View>

            {/* Category list */}
            <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
              {categories.map((cat, idx) => (
                <View
                  key={cat.id}
                  style={[
                    styles.catRow,
                    {
                      backgroundColor: colors.cardElevated,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  {editingCatId === cat.id ? (
                    <View style={styles.editRowWrap}>
                      <TextInput
                        style={[
                          styles.catEditInput,
                          {
                            backgroundColor: colors.inputBg,
                            borderColor: colors.primary,
                            color: colors.text,
                          },
                        ]}
                        value={editingCatName}
                        onChangeText={setEditingCatName}
                        autoFocus
                      />
                      <TouchableOpacity
                        onPress={() => handleSaveRename(cat.id)}
                        style={[styles.catActionBtn, { backgroundColor: colors.primary }]}
                      >
                        <MaterialCommunityIcons name="check" size={16} color="#fff" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setEditingCatId(null)}
                        style={[styles.catActionBtn, { backgroundColor: colors.cardElevated }]}
                      >
                        <MaterialCommunityIcons name="close" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <>
                      <Text style={[styles.catName, { color: colors.text }]}>{cat.name}</Text>
                      <View style={styles.catActions}>
                        {/* Move Up */}
                        <TouchableOpacity
                          disabled={idx === 0}
                          onPress={() => handleMoveCategory(idx, 'up')}
                          style={[styles.arrowBtn, idx === 0 && { opacity: 0.3 }]}
                        >
                          <MaterialCommunityIcons
                            name="arrow-up"
                            size={16}
                            color={colors.textMuted}
                          />
                        </TouchableOpacity>

                        {/* Move Down */}
                        <TouchableOpacity
                          disabled={idx === categories.length - 1}
                          onPress={() => handleMoveCategory(idx, 'down')}
                          style={[
                            styles.arrowBtn,
                            idx === categories.length - 1 && { opacity: 0.3 },
                          ]}
                        >
                          <MaterialCommunityIcons
                            name="arrow-down"
                            size={16}
                            color={colors.textMuted}
                          />
                        </TouchableOpacity>

                        {/* Rename */}
                        <TouchableOpacity
                          onPress={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                          }}
                          style={styles.catActionIcon}
                        >
                          <MaterialCommunityIcons
                            name="pencil-outline"
                            size={16}
                            color={colors.primary}
                          />
                        </TouchableOpacity>

                        {/* Delete */}
                        <TouchableOpacity
                          onPress={() => promptDeleteCategory(cat)}
                          style={styles.catActionIcon}
                        >
                          <MaterialCommunityIcons
                            name="trash-can-outline"
                            size={16}
                            color={colors.danger}
                          />
                        </TouchableOpacity>
                      </View>
                    </>
                  )}
                </View>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={[styles.modalDoneBtn, { backgroundColor: colors.cardElevated }]}
              onPress={() => setShowCategoryModal(false)}
            >
              <Text style={[styles.modalDoneText, { color: colors.text }]}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Standardized AppDialog */}
      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel={dialog.confirmLabel}
        cancelLabel={dialog.cancelLabel}
        onConfirm={dialog.onConfirm}
        onCancel={dialog.onCancel}
        isProcessing={dialog.isProcessing}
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
    paddingBottom: 36,
  },
  pageHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  pageSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  headerTotal: {
    alignItems: 'flex-end',
  },
  headerTotalLabel: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  headerTotalValue: {
    fontSize: 20,
    fontWeight: '900',
    marginTop: 1,
  },
  feedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: '700',
  },
  entryCard: {
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    marginBottom: 20,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 14,
  },
  chipsSection: {
    marginBottom: 14,
  },
  chipsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  manageCatsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  manageCatsText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipsScroll: {
    gap: 8,
    paddingVertical: 4,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  addCatChip: {
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipText: {
    fontSize: 12,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  inputWrap: {
    position: 'relative',
    justifyContent: 'center',
  },
  input: {
    height: 48,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
    fontWeight: '600',
    borderWidth: 1,
  },
  currencyPrefix: {
    position: 'absolute',
    left: 12,
    fontSize: 18,
    fontWeight: '800',
    zIndex: 1,
  },
  submitBtn: {
    height: 50,
    borderRadius: 14,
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
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    borderWidth: 1,
    maxHeight: '85%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalSub: {
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 6,
  },
  addCatRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },
  catInput: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 14,
    borderWidth: 1,
  },
  addCatBtn: {
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addCatBtnText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 14,
  },
  catRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
  },
  catName: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  catActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  arrowBtn: {
    padding: 4,
  },
  catActionIcon: {
    padding: 4,
  },
  editRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  catEditInput: {
    flex: 1,
    height: 38,
    borderRadius: 8,
    paddingHorizontal: 10,
    fontSize: 14,
    borderWidth: 1,
  },
  catActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalDoneBtn: {
    height: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 14,
  },
  modalDoneText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
