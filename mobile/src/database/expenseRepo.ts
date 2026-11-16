import { getDatabase } from './connection';
import { Expense } from '../../../shared/src/types';
import { rupeesToPaise, paiseToRupees } from '../../../shared/src/calculations';

interface ExpenseDbRow {
  id: string;
  date: string;
  description: string;
  amount_paise: number;
  category: string | null;
  created_at: number;
  synced: number;
}

function mapRowToExpense(row: ExpenseDbRow): Expense {
  return {
    id: row.id,
    date: row.date,
    description: row.description,
    amount: paiseToRupees(row.amount_paise),
    category: row.category || undefined,
    createdAt: row.created_at,
    synced: row.synced === 1,
  };
}

export async function insertExpense(expense: Expense): Promise<void> {
  const db = await getDatabase();
  const amountPaise = rupeesToPaise(expense.amount);
  const syncedVal = expense.synced ? 1 : 0;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO expenses (
        id, date, description, amount_paise, category, created_at, synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        expense.id,
        expense.date,
        expense.description,
        amountPaise,
        expense.category || null,
        expense.createdAt,
        syncedVal,
      ]
    );

    await db.runAsync(
      `INSERT INTO sync_queue (id, entity_type, action, record_id, payload, timestamp)
       VALUES (?, 'expense', 'upsert', ?, ?, ?)`,
      [`queue_${expense.id}`, expense.id, JSON.stringify(expense), Date.now()]
    );
  });
}

export async function deleteExpense(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM expenses WHERE id = ?', [id]);
    await db.runAsync(
      `INSERT INTO sync_queue (id, entity_type, action, record_id, timestamp)
       VALUES (?, 'expense', 'delete', ?, ?)`,
      [`queue_del_${id}_${Date.now()}`, id, Date.now()]
    );
  });
}

export async function getTodayExpenses(dateStr: string): Promise<Expense[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ExpenseDbRow>(
    'SELECT * FROM expenses WHERE date = ? ORDER BY created_at DESC',
    [dateStr]
  );
  return rows.map(mapRowToExpense);
}

export async function getExpensesByDateRange(startDate: string, endDate: string): Promise<Expense[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ExpenseDbRow>(
    'SELECT * FROM expenses WHERE date >= ? AND date <= ? ORDER BY date DESC, created_at DESC',
    [startDate, endDate]
  );
  return rows.map(mapRowToExpense);
}

export async function getAllExpenses(): Promise<Expense[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ExpenseDbRow>(
    'SELECT * FROM expenses ORDER BY created_at DESC'
  );
  return rows.map(mapRowToExpense);
}

export async function importExpensesBatch(expenses: Expense[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const expense of expenses) {
      const amountPaise = rupeesToPaise(expense.amount);
      await db.runAsync(
        `INSERT OR REPLACE INTO expenses (
          id, date, description, amount_paise, category, created_at, synced
        ) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [
          expense.id,
          expense.date,
          expense.description,
          amountPaise,
          expense.category || null,
          expense.createdAt,
        ]
      );
    }
  });
}

