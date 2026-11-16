import { useState } from "react";
import type { useStore } from "../hooks/useStore";
import type { Expense, ExpenseCategory } from "../types";
import { Plus, Trash2, Check, AlertCircle, Edit2, ArrowUp, ArrowDown, X, Settings2 } from "lucide-react";
import { AppDialog, DialogType } from "../components/AppDialog";

type StoreType = ReturnType<typeof useStore>;
interface Props { store: StoreType; }

const fmt = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const LS_CATEGORIES_KEY = "chicken_stall_custom_categories";

const DEFAULT_CATEGORIES: ExpenseCategory[] = [
  { id: "cat_rent", name: "🏷️ Stall Rent", sortOrder: 0, isDefault: true },
  { id: "cat_food", name: "🍲 Food & Refreshments", sortOrder: 1, isDefault: true },
];

export function Expenses({ store }: Props) {
  const { todayExpenses, totalExpensesToday, addExpense, deleteExpense } = store;
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [toastMsg, setToastMsg] = useState("");

  // Categories state
  const [categories, setCategories] = useState<ExpenseCategory[]>(() => {
    try {
      const saved = localStorage.getItem(LS_CATEGORIES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        }
      }
    } catch {}
    return DEFAULT_CATEGORIES;
  });

  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");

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
  }>({ visible: false, title: "", message: "" });

  const closeDialog = () => setDialog(prev => ({ ...prev, visible: false }));

  const persistCategories = (updated: ExpenseCategory[]) => {
    setCategories(updated);
    try {
      localStorage.setItem(LS_CATEGORIES_KEY, JSON.stringify(updated));
    } catch (err) {
      console.error("Failed to save categories to localStorage:", err);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const a = parseFloat(amount);
    if (!description.trim()) {
      setError("Please select or enter an expense description.");
      return;
    }
    if (!a || a <= 0) {
      setError("Please enter a valid expense amount.");
      return;
    }
    setError("");

    addExpense({ description: description.trim(), amount: a });
    setDescription("");
    setAmount("");
    setToastMsg(`✓ Expense added: ${fmt(a)}`);
    setTimeout(() => setToastMsg(""), 2500);
  };

  const promptDeleteExpense = (expense: Expense) => {
    setDialog({
      visible: true,
      type: "destructive",
      title: "Delete Expense?",
      message: `Are you sure you want to delete "${expense.description}" for ${fmt(expense.amount)}? This action cannot be undone.`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      onCancel: closeDialog,
      onConfirm: () => {
        closeDialog();
        deleteExpense(expense.id);
        setToastMsg(`✓ Expense '${expense.description}' deleted`);
        setTimeout(() => setToastMsg(""), 2500);
      },
    });
  };

  // ── Category Management Operations ─────────────────────────────────────────

  const handleAddCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    if (categories.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) {
      setDialog({
        visible: true,
        type: "warning",
        title: "Category Exists",
        message: "A category with this name already exists.",
        confirmLabel: "OK",
        onConfirm: closeDialog,
      });
      return;
    }

    const newCat: ExpenseCategory = {
      id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      sortOrder: categories.length,
      isDefault: false,
    };
    const updated = [...categories, newCat];
    persistCategories(updated);
    setNewCatName("");
  };

  const handleSaveRename = (catId: string) => {
    const trimmed = editingCatName.trim();
    if (!trimmed) return;
    const updated = categories.map(cat => (cat.id === catId ? { ...cat, name: trimmed } : cat));
    persistCategories(updated);
    setEditingCatId(null);
    setEditingCatName("");
  };

  const promptDeleteCategory = (cat: ExpenseCategory) => {
    setDialog({
      visible: true,
      type: "destructive",
      title: "Delete Category?",
      message: `Delete quick category "${cat.name}"?\n\nHistorical records with this category will not be altered.`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      onCancel: closeDialog,
      onConfirm: () => {
        closeDialog();
        const updated = categories.filter(c => c.id !== cat.id);
        if (updated.length === 0) {
          updated.push(DEFAULT_CATEGORIES[0]);
        }
        persistCategories(updated);
        if (description === cat.name) {
          setDescription("");
        }
      },
    });
  };

  const handleMoveCategory = (index: number, direction: "up" | "down") => {
    const newIdx = direction === "up" ? index - 1 : index + 1;
    if (newIdx < 0 || newIdx >= categories.length) return;
    const copy = [...categories];
    const [moved] = copy.splice(index, 1);
    copy.splice(newIdx, 0, moved);
    const updated = copy.map((c, i) => ({ ...c, sortOrder: i }));
    persistCategories(updated);
  };

  return (
    <div className="space-y-4 pb-2">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="bg-emerald-600 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-lg flex items-center justify-between animate-in fade-in slide-in-from-top-2 duration-150">
          <span className="flex items-center gap-1.5">
            <Check size={14} />
            <span>{toastMsg}</span>
          </span>
          <span className="text-[10px] bg-emerald-800/60 px-2 py-0.5 rounded">Done</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">Expenses</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">Track daily shop operational costs</p>
        </div>
        <div className="text-right">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-semibold block">Today's Total</span>
          <span className="text-base font-black text-red-600 dark:text-red-400">{fmt(totalExpensesToday)}</span>
        </div>
      </div>

      {/* Add Expense Card */}
      <div className="card space-y-3.5 border-slate-200 dark:border-slate-700/80">
        <form onSubmit={handleSubmit} className="space-y-3">
          {/* Quick Category Chips with Manage Button */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="label">Quick Expense Category</label>
              <button
                type="button"
                onClick={() => setShowCategoryModal(true)}
                className="text-[11px] font-bold text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 flex items-center gap-1 transition"
              >
                <Settings2 size={13} />
                <span>Manage Categories</span>
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setDescription(cat.name)}
                  className={`text-xs px-2.5 py-1.5 rounded-lg border transition active:scale-95 text-left ${
                    description === cat.name
                      ? "bg-orange-100 dark:bg-orange-500/20 border-orange-400 dark:border-orange-500 text-orange-700 dark:text-orange-300 font-bold"
                      : "bg-slate-100 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600"
                  }`}
                >
                  {cat.name}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setShowCategoryModal(true)}
                className="text-xs px-2.5 py-1.5 rounded-lg border border-dashed border-orange-400 dark:border-orange-500/60 text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-orange-950/30 flex items-center gap-1 transition font-medium"
              >
                <Plus size={13} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div>
            <label className="label" htmlFor="expense-desc">
              Description / Note <span className="text-orange-500">*</span>
            </label>
            <input
              id="expense-desc"
              type="text"
              placeholder="e.g. 50 kg live bird purchase"
              className="input text-sm"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div>
            <label className="label" htmlFor="expense-amount">
              Amount (₹) <span className="text-orange-500">*</span>
            </label>
            <input
              id="expense-amount"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              placeholder="e.g. 500"
              className="input text-lg font-bold"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>

          {error && (
            <p className="text-xs font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-2 rounded-lg border border-red-200 dark:border-red-800/50 flex items-center gap-1.5">
              <AlertCircle size={14} />
              <span>{error}</span>
            </p>
          )}

          <button
            id="add-expense-btn"
            type="submit"
            className="btn-primary"
          >
            <Plus size={18} />
            <span>Record Expense</span>
          </button>
        </form>
      </div>

      {/* Today's Expense List */}
      <div className="card space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            Today's Expenses ({todayExpenses.length})
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Total: {fmt(totalExpensesToday)}</span>
        </div>

        {todayExpenses.length === 0 ? (
          <p className="text-slate-400 dark:text-slate-500 text-xs text-center py-6">No expenses recorded today</p>
        ) : (
          <div className="space-y-2">
            {todayExpenses.map((expense) => (
              <div
                key={expense.id}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700/60 text-xs"
              >
                <div className="min-w-0 flex-1 mr-2">
                  <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">{expense.description}</p>
                  <p className="text-[10px] text-slate-500">
                    {new Date(expense.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>

                <div className="flex items-center gap-2.5 flex-shrink-0">
                  <span className="text-sm font-bold text-red-600 dark:text-red-400">{fmt(expense.amount)}</span>
                  <button
                    onClick={() => promptDeleteExpense(expense)}
                    className="w-8 h-8 rounded-lg bg-slate-200/80 hover:bg-red-100 dark:bg-slate-800 dark:hover:bg-red-950/60 text-slate-500 hover:text-red-500 flex items-center justify-center active:scale-95 transition"
                    title="Delete Expense"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Category Management Modal ─────────────────────────────────────── */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Settings2 size={16} className="text-orange-500" />
                  <span>Manage Quick Categories</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Customize buttons for fast daily expense entry
                </p>
              </div>
              <button
                onClick={() => setShowCategoryModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Add Category Form */}
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="New category name (e.g. 🧊 Ice)"
                className="input text-xs flex-1"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddCategory())}
              />
              <button
                type="button"
                onClick={handleAddCategory}
                className="btn-primary text-xs px-3.5 flex items-center gap-1"
              >
                <Plus size={14} />
                <span>Add</span>
              </button>
            </div>

            {/* Category List */}
            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {categories.map((cat, idx) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60 text-xs"
                >
                  {editingCatId === cat.id ? (
                    <div className="flex items-center gap-1.5 flex-1 mr-2">
                      <input
                        type="text"
                        value={editingCatName}
                        onChange={(e) => setEditingCatName(e.target.value)}
                        className="input text-xs py-1 px-2 flex-1"
                        autoFocus
                        onKeyDown={(e) => e.key === "Enter" && handleSaveRename(cat.id)}
                      />
                      <button
                        onClick={() => handleSaveRename(cat.id)}
                        className="p-1.5 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition"
                      >
                        <Check size={13} />
                      </button>
                      <button
                        onClick={() => setEditingCatId(null)}
                        className="p-1.5 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate flex-1">
                        {cat.name}
                      </span>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          disabled={idx === 0}
                          onClick={() => handleMoveCategory(idx, "up")}
                          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 disabled:opacity-30 rounded"
                          title="Move Up"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          disabled={idx === categories.length - 1}
                          onClick={() => handleMoveCategory(idx, "down")}
                          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 disabled:opacity-30 rounded"
                          title="Move Down"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          onClick={() => {
                            setEditingCatId(cat.id);
                            setEditingCatName(cat.name);
                          }}
                          className="p-1 text-slate-400 hover:text-orange-500 rounded"
                          title="Rename"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          onClick={() => promptDeleteCategory(cat)}
                          className="p-1 text-slate-400 hover:text-red-500 rounded"
                          title="Delete Category"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                className="btn-secondary text-xs px-4 py-2"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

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
    </div>
  );
}
