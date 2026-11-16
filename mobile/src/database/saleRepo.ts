import { getDatabase } from './connection';
import { Sale, PaymentMethod } from '../../../shared/src/types';
import { rupeesToPaise, paiseToRupees, kgToGrams, gramsToKg } from '../../../shared/src/calculations';

interface SaleDbRow {
  id: string;
  date: string;
  weight_grams: number;
  weight_kg: number;
  pieces: number | null;
  price_per_kg_paise: number;
  total_amount_paise: number;
  payment_method: PaymentMethod;
  created_at: number;
  synced: number;
}

function mapRowToSale(row: SaleDbRow): Sale {
  return {
    id: row.id,
    date: row.date,
    weight: row.weight_kg ?? gramsToKg(row.weight_grams),
    pieces: row.pieces !== null && row.pieces !== undefined ? row.pieces : undefined,
    pricePerKg: paiseToRupees(row.price_per_kg_paise),
    totalAmount: paiseToRupees(row.total_amount_paise),
    paymentMethod: row.payment_method,
    createdAt: row.created_at,
    synced: row.synced === 1,
  };
}

export async function insertSale(sale: Sale): Promise<void> {
  const db = await getDatabase();
  const weightGrams = kgToGrams(sale.weight);
  const pricePaise = rupeesToPaise(sale.pricePerKg);
  const totalPaise = rupeesToPaise(sale.totalAmount);
  const syncedVal = sale.synced ? 1 : 0;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO sales (
        id, date, weight_grams, weight_kg, pieces,
        price_per_kg_paise, total_amount_paise,
        payment_method, created_at, synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sale.id,
        sale.date,
        weightGrams,
        sale.weight,
        sale.pieces !== undefined ? sale.pieces : null,
        pricePaise,
        totalPaise,
        sale.paymentMethod,
        sale.createdAt,
        syncedVal,
      ]
    );

    // Queue for cloud sync
    await db.runAsync(
      `INSERT INTO sync_queue (id, entity_type, action, record_id, payload, timestamp)
       VALUES (?, 'sale', 'upsert', ?, ?, ?)`,
      [`queue_${sale.id}`, sale.id, JSON.stringify(sale), Date.now()]
    );
  });
}

export async function deleteSale(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM sales WHERE id = ?', [id]);
    await db.runAsync(
      `INSERT INTO sync_queue (id, entity_type, action, record_id, timestamp)
       VALUES (?, 'sale', 'delete', ?, ?)`,
      [`queue_del_${id}_${Date.now()}`, id, Date.now()]
    );
  });
}

export async function getTodaySales(dateStr: string): Promise<Sale[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SaleDbRow>(
    'SELECT * FROM sales WHERE date = ? ORDER BY created_at DESC',
    [dateStr]
  );
  return rows.map(mapRowToSale);
}

export async function getSalesByDateRange(startDate: string, endDate: string): Promise<Sale[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SaleDbRow>(
    'SELECT * FROM sales WHERE date >= ? AND date <= ? ORDER BY date DESC, created_at DESC',
    [startDate, endDate]
  );
  return rows.map(mapRowToSale);
}

export async function getAllSales(): Promise<Sale[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<SaleDbRow>(
    'SELECT * FROM sales ORDER BY created_at DESC'
  );
  return rows.map(mapRowToSale);
}

export async function importSalesBatch(sales: Sale[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const sale of sales) {
      const weightGrams = kgToGrams(sale.weight);
      const pricePaise = rupeesToPaise(sale.pricePerKg);
      const totalPaise = rupeesToPaise(sale.totalAmount);
      await db.runAsync(
        `INSERT OR REPLACE INTO sales (
          id, date, weight_grams, weight_kg, pieces,
          price_per_kg_paise, total_amount_paise,
          payment_method, created_at, synced
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          sale.id,
          sale.date,
          weightGrams,
          sale.weight,
          sale.pieces !== undefined ? sale.pieces : null,
          pricePaise,
          totalPaise,
          sale.paymentMethod,
          sale.createdAt,
        ]
      );
    }
  });
}

