/**
 * Shared input and payload validations for Chicken Stall Management.
 */
import { AppData, Sale, Expense, StockEntry } from '../types';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

export function validateSaleInput(
  weight: number,
  pricePerKg: number,
  pieces?: number
): ValidationResult {
  const errors: string[] = [];

  if (isNaN(weight) || weight <= 0) {
    errors.push("Weight must be greater than 0 kg");
  } else if (weight > 500) {
    errors.push("Weight cannot exceed 500 kg in a single sale");
  }

  if (isNaN(pricePerKg) || pricePerKg <= 0) {
    errors.push("Price per kg must be greater than ₹0");
  } else if (pricePerKg > 2000) {
    errors.push("Price per kg exceeds reasonable limit (₹2000)");
  }

  if (pieces !== undefined && pieces !== null) {
    if (isNaN(pieces) || pieces < 0) {
      errors.push("Pieces count cannot be negative");
    } else if (!Number.isInteger(pieces)) {
      errors.push("Pieces count must be a whole number");
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export function validateExpenseInput(
  description: string,
  amount: number
): ValidationResult {
  const errors: string[] = [];

  if (!description || description.trim().length === 0) {
    errors.push("Description is required");
  }

  if (isNaN(amount) || amount <= 0) {
    errors.push("Expense amount must be greater than ₹0");
  }

  return {
    isValid: errors.length === 0,
    errors,
  };
}

export function validateStockInput(
  openingStock: number,
  openingQty: number,
  purchased: number,
  purchasedQty: number,
  pricePerKg: number
): ValidationResult {
  const errors: string[] = [];

  if (isNaN(openingStock) || openingStock < 0) errors.push("Opening stock (kg) cannot be negative");
  if (isNaN(openingQty) || openingQty < 0) errors.push("Opening count (birds) cannot be negative");
  if (isNaN(purchased) || purchased < 0) errors.push("Purchased stock (kg) cannot be negative");
  if (isNaN(purchasedQty) || purchasedQty < 0) errors.push("Purchased count (birds) cannot be negative");
  if (isNaN(pricePerKg) || pricePerKg < 0) errors.push("Selling price per kg cannot be negative");

  return {
    isValid: errors.length === 0,
    errors,
  };
}

/**
 * Validates a backup JSON payload before restoration.
 * Ensures the structure is sound and protects against corrupt backups.
 */
export function validateBackupPayload(data: unknown): { isValid: boolean; error?: string; payload?: AppData } {
  if (!data || typeof data !== 'object') {
    return { isValid: false, error: 'Backup data is not a valid JSON object' };
  }

  const obj = data as Record<string, unknown>;

  if (!Array.isArray(obj.sales)) {
    return { isValid: false, error: 'Backup is missing sales array' };
  }
  if (!Array.isArray(obj.expenses)) {
    return { isValid: false, error: 'Backup is missing expenses array' };
  }
  if (!Array.isArray(obj.stock)) {
    return { isValid: false, error: 'Backup is missing stock array' };
  }

  // Basic check for sale objects
  for (const s of obj.sales as Partial<Sale>[]) {
    if (!s.id || typeof s.weight !== 'number' || typeof s.totalAmount !== 'number') {
      return { isValid: false, error: 'Backup contains invalid sale record structure' };
    }
  }

  // Basic check for expense objects
  for (const e of obj.expenses as Partial<Expense>[]) {
    if (!e.id || typeof e.amount !== 'number' || typeof e.description !== 'string') {
      return { isValid: false, error: 'Backup contains invalid expense record structure' };
    }
  }

  // Basic check for stock objects
  for (const st of obj.stock as Partial<StockEntry>[]) {
    if (!st.id || typeof st.date !== 'string') {
      return { isValid: false, error: 'Backup contains invalid stock record structure' };
    }
  }

  return {
    isValid: true,
    payload: {
      sales: obj.sales as Sale[],
      expenses: obj.expenses as Expense[],
      stock: obj.stock as StockEntry[],
      settings: (obj.settings as any) || undefined,
      lastUpdated: typeof obj.lastUpdated === 'number' ? obj.lastUpdated : Date.now(),
    },
  };
}

