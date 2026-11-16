import { getDatabase } from './connection';
import { StockEntry } from '../../../shared/src/types';
import { rupeesToPaise, paiseToRupees, kgToGrams, gramsToKg } from '../../../shared/src/calculations';

interface StockDbRow {
  id: string;
  date: string;
  opening_stock_grams: number;
  opening_stock_kg: number;
  opening_qty: number;
  purchased_grams: number;
  purchased_kg: number;
  purchased_qty: number;
  price_per_kg_paise: number;
  created_at: number;
  synced: number;
}

function mapRowToStock(row: StockDbRow): StockEntry {
  return {
    id: row.id,
    date: row.date,
    openingStock: row.opening_stock_kg ?? gramsToKg(row.opening_stock_grams),
    openingQty: row.opening_qty,
    purchased: row.purchased_kg ?? gramsToKg(row.purchased_grams),
    purchasedQty: row.purchased_qty,
    pricePerKg: paiseToRupees(row.price_per_kg_paise),
    createdAt: row.created_at,
    synced: row.synced === 1,
  };
}

export async function upsertStock(stock: StockEntry): Promise<void> {
  const db = await getDatabase();
  const openingGrams = kgToGrams(stock.openingStock);
  const purchasedGrams = kgToGrams(stock.purchased);
  const pricePaise = rupeesToPaise(stock.pricePerKg);
  const syncedVal = stock.synced ? 1 : 0;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO stock (
        id, date, opening_stock_grams, opening_stock_kg, opening_qty,
        purchased_grams, purchased_kg, purchased_qty,
        price_per_kg_paise, created_at, synced
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date) DO UPDATE SET
        opening_stock_grams = excluded.opening_stock_grams,
        opening_stock_kg = excluded.opening_stock_kg,
        opening_qty = excluded.opening_qty,
        purchased_grams = excluded.purchased_grams,
        purchased_kg = excluded.purchased_kg,
        purchased_qty = excluded.purchased_qty,
        price_per_kg_paise = excluded.price_per_kg_paise,
        created_at = excluded.created_at,
        synced = excluded.synced`,
      [
        stock.id,
        stock.date,
        openingGrams,
        stock.openingStock,
        stock.openingQty,
        purchasedGrams,
        stock.purchased,
        stock.purchasedQty,
        pricePaise,
        stock.createdAt,
        syncedVal,
      ]
    );

    await db.runAsync(
      `INSERT INTO sync_queue (id, entity_type, action, record_id, payload, timestamp)
       VALUES (?, 'stock', 'upsert', ?, ?, ?)`,
      [`queue_${stock.id}`, stock.id, JSON.stringify(stock), Date.now()]
    );
  });
}

export async function getStockByDate(dateStr: string): Promise<StockEntry | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<StockDbRow>(
    'SELECT * FROM stock WHERE date = ? LIMIT 1',
    [dateStr]
  );
  return row ? mapRowToStock(row) : null;
}

export async function getRecentStock(limit: number = 30): Promise<StockEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<StockDbRow>(
    'SELECT * FROM stock ORDER BY date DESC LIMIT ?',
    [limit]
  );
  return rows.map(mapRowToStock);
}

export async function getAllStock(): Promise<StockEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<StockDbRow>(
    'SELECT * FROM stock ORDER BY date DESC'
  );
  return rows.map(mapRowToStock);
}

export async function importStockBatch(stocks: StockEntry[]): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    for (const stock of stocks) {
      const openingGrams = kgToGrams(stock.openingStock);
      const purchasedGrams = kgToGrams(stock.purchased);
      const pricePaise = rupeesToPaise(stock.pricePerKg);
      await db.runAsync(
        `INSERT OR REPLACE INTO stock (
          id, date, opening_stock_grams, opening_stock_kg, opening_qty,
          purchased_grams, purchased_kg, purchased_qty,
          price_per_kg_paise, created_at, synced
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          stock.id,
          stock.date,
          openingGrams,
          stock.openingStock,
          stock.openingQty,
          purchasedGrams,
          stock.purchased,
          stock.purchasedQty,
          pricePaise,
          stock.createdAt,
        ]
      );
    }
  });
}

