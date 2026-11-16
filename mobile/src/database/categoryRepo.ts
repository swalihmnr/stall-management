import { getSetting, setSetting } from './settingsRepo';
import { ExpenseCategory } from '../../../shared/src/types';

const CATEGORIES_KEY = 'custom_expense_categories';

export const DEFAULT_CATEGORIES: ExpenseCategory[] = [
  { id: 'cat_rent', name: '🏷️ Stall Rent', sortOrder: 0, isDefault: true },
  { id: 'cat_food', name: '🍲 Food & Refreshments', sortOrder: 1, isDefault: true },
];

/**
 * Loads persistent expense categories from SQLite app_settings.
 * If not yet configured, returns the initial default set (Rent and Food).
 */
export async function getExpenseCategories(): Promise<ExpenseCategory[]> {
  try {
    const raw = await getSetting(CATEGORIES_KEY, '');
    if (!raw) {
      await saveExpenseCategories(DEFAULT_CATEGORIES);
      return DEFAULT_CATEGORIES;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
    return DEFAULT_CATEGORIES;
  } catch (err) {
    console.error('Failed to parse expense categories, using defaults:', err);
    return DEFAULT_CATEGORIES;
  }
}

/**
 * Saves the entire category list to local SQLite storage.
 */
export async function saveExpenseCategories(categories: ExpenseCategory[]): Promise<void> {
  const sorted = categories.map((c, idx) => ({ ...c, sortOrder: idx }));
  await setSetting(CATEGORIES_KEY, JSON.stringify(sorted));
}

/**
 * Adds a new quick category locally.
 */
export async function addExpenseCategory(name: string): Promise<ExpenseCategory[]> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Category name cannot be empty');

  const existing = await getExpenseCategories();
  if (existing.some(c => c.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error('A category with this name already exists');
  }

  const newCat: ExpenseCategory = {
    id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: trimmed,
    sortOrder: existing.length,
    isDefault: false,
  };

  const updated = [...existing, newCat];
  await saveExpenseCategories(updated);
  return updated;
}

/**
 * Renames an existing category.
 * CRITICAL DATA SAFETY: Renaming a category does NOT modify historical expense records.
 */
export async function renameExpenseCategory(id: string, newName: string): Promise<ExpenseCategory[]> {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('Category name cannot be empty');

  const existing = await getExpenseCategories();
  const updated = existing.map(cat => (cat.id === id ? { ...cat, name: trimmed } : cat));
  await saveExpenseCategories(updated);
  return updated;
}

/**
 * Deletes a category from the quick-selection list.
 * CRITICAL DATA SAFETY: Deleting a category does NOT delete associated expense records.
 * Historical records remain completely intact and visible in expense history.
 */
export async function deleteExpenseCategory(id: string): Promise<ExpenseCategory[]> {
  const existing = await getExpenseCategories();
  const updated = existing.filter(cat => cat.id !== id);
  // Ensure at least one category remains available
  if (updated.length === 0) {
    updated.push(DEFAULT_CATEGORIES[0]);
  }
  await saveExpenseCategories(updated);
  return updated;
}

/**
 * Reorders categories by array index.
 */
export async function reorderExpenseCategories(reordered: ExpenseCategory[]): Promise<ExpenseCategory[]> {
  const updated = reordered.map((cat, index) => ({
    ...cat,
    sortOrder: index,
  }));
  await saveExpenseCategories(updated);
  return updated;
}

