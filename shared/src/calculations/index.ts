/**
 * Shared calculations for Chicken Stall Management.
 * Works seamlessly across both Web and React Native environments.
 */

export interface BirdEstimates {
  openingStock: number;
  openingQty: number;
  purchased: number;
  purchasedQty: number;
  soldTodayKg: number;
  piecesSoldToday: number;
  soldQtyEst: number;
  remainingStockKg: number;
  remainingQtyEst: number;
  avgWeightPerBird: number;
}

/**
 * Calculates bird and stock estimates based on opening stock, purchases, and sales.
 */
export function computeBirdEstimates(
  openingStock: number = 0,
  openingQty: number = 0,
  purchased: number = 0,
  purchasedQty: number = 0,
  soldTodayKg: number = 0,
  piecesSoldToday: number = 0
): BirdEstimates {
  const totalStockKg = Math.max(0, openingStock + purchased);
  const totalQty = Math.max(0, openingQty + purchasedQty);

  // Average weight per bird in kg (defaults to 2.0 kg if no quantity is entered)
  const avgWeightPerBird = totalQty > 0 && totalStockKg > 0
    ? totalStockKg / totalQty
    : 2.0;

  // If pieces are recorded, use pieces directly; otherwise estimate from average weight
  const soldQtyEst = piecesSoldToday > 0
    ? piecesSoldToday
    : (avgWeightPerBird > 0 ? Math.round(soldTodayKg / avgWeightPerBird) : 0);

  const remainingStockKg = Math.max(0, totalStockKg - soldTodayKg);
  const remainingQtyEst = Math.max(0, totalQty - soldQtyEst);

  return {
    openingStock,
    openingQty,
    purchased,
    purchasedQty,
    soldTodayKg,
    piecesSoldToday,
    soldQtyEst,
    remainingStockKg,
    remainingQtyEst,
    avgWeightPerBird: Number(avgWeightPerBird.toFixed(2)),
  };
}

/**
 * Calculates sale total in rupees rounded to 2 decimal places.
 */
export function calculateSaleTotal(weight: number, pricePerKg: number): number {
  if (weight <= 0 || pricePerKg <= 0) return 0;
  return Math.round(weight * pricePerKg * 100) / 100;
}

/**
 * Monetary conversion helpers:
 * SQLite and storage use integer paise to avoid IEEE-754 floating point issues.
 */
export function rupeesToPaise(rupees: number): number {
  return Math.round((rupees || 0) * 100);
}

export function paiseToRupees(paise: number): number {
  return (paise || 0) / 100;
}

/**
 * Weight conversion helpers:
 * SQLite can store weight in integer grams.
 */
export function kgToGrams(kg: number): number {
  return Math.round((kg || 0) * 1000);
}

export function gramsToKg(grams: number): number {
  return (grams || 0) / 1000;
}

/**
 * Formats a number as Indian Currency (INR: ₹).
 */
export function formatINR(amount: number): string {
  return "₹" + Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

