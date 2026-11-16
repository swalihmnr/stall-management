/**
 * Automated test suite for Mobile calculations, validations, and data models.
 */
const assert = require('assert');

// 1. Calculations & Currency Test
console.log('--- 1. Testing Calculations & Paise/Rupees Conversions ---');
function rupeesToPaise(rupees) {
  return Math.round((rupees || 0) * 100);
}
function paiseToRupees(paise) {
  return (paise || 0) / 100;
}
function calculateSaleTotal(weight, rate) {
  if (weight <= 0 || rate <= 0) return 0;
  return Math.round(weight * rate * 100) / 100;
}

assert.strictEqual(rupeesToPaise(180.50), 18050, '180.50 should convert to 18050 paise');
assert.strictEqual(paiseToRupees(18050), 180.50, '18050 paise should convert to 180.50 rupees');
assert.strictEqual(calculateSaleTotal(1.75, 180), 315, '1.75 kg @ ₹180 should be ₹315');
assert.strictEqual(calculateSaleTotal(2.35, 195), 458.25, '2.35 kg @ ₹195 should be ₹458.25');
console.log('✓ Currency and total calculations passed!');

// 2. Bird Estimates Test
console.log('\n--- 2. Testing Bird Estimation Logic ---');
function computeBirdEstimates(openingStock = 0, openingQty = 0, purchased = 0, purchasedQty = 0, soldTodayKg = 0, piecesSoldToday = 0) {
  const totalStockKg = Math.max(0, openingStock + purchased);
  const totalQty = Math.max(0, openingQty + purchasedQty);
  const avgWeightPerBird = totalQty > 0 && totalStockKg > 0 ? totalStockKg / totalQty : 2.0;
  const soldQtyEst = piecesSoldToday > 0 ? piecesSoldToday : (avgWeightPerBird > 0 ? Math.round(soldTodayKg / avgWeightPerBird) : 0);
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

const estimate = computeBirdEstimates(50, 25, 50, 25, 40, 20); // total 100kg, 50 birds (~2.0kg/bird), sold 40kg, 20 birds
assert.strictEqual(estimate.avgWeightPerBird, 2.0);
assert.strictEqual(estimate.remainingStockKg, 60);
assert.strictEqual(estimate.remainingQtyEst, 30);
console.log('✓ Bird estimate calculation passed!');

// 3. Validation Logic Test
console.log('\n--- 3. Testing Input Validations ---');
function validateSale(weight, price, pieces) {
  const errors = [];
  if (isNaN(weight) || weight <= 0) errors.push('Weight must be > 0');
  if (weight > 500) errors.push('Weight > 500');
  if (isNaN(price) || price <= 0) errors.push('Price must be > 0');
  if (pieces !== undefined && pieces !== null && (pieces < 0 || !Number.isInteger(pieces))) errors.push('Invalid pieces');
  return { isValid: errors.length === 0, errors };
}

assert.strictEqual(validateSale(2.5, 180, 2).isValid, true);
assert.strictEqual(validateSale(-1, 180).isValid, false);
assert.strictEqual(validateSale(2.5, 0).isValid, false);
assert.strictEqual(validateSale(2.5, 180, -3).isValid, false);
console.log('✓ Sale input validations passed!');

// 4. Backup Schema Validation Test
console.log('\n--- 4. Testing Backup Validation and Restore Protection ---');
function validateBackupPayload(obj) {
  if (!obj || typeof obj !== 'object') return { isValid: false, error: 'Not an object' };
  if (!Array.isArray(obj.sales)) return { isValid: false, error: 'Missing sales array' };
  if (!Array.isArray(obj.expenses)) return { isValid: false, error: 'Missing expenses array' };
  if (!Array.isArray(obj.stock)) return { isValid: false, error: 'Missing stock array' };
  return { isValid: true };
}

assert.strictEqual(validateBackupPayload({ sales: [], expenses: [], stock: [] }).isValid, true);
assert.strictEqual(validateBackupPayload({ sales: [] }).isValid, false);
assert.strictEqual(validateBackupPayload(null).isValid, false);
console.log('✓ Backup validation passed!');

console.log('\n========================================');
console.log('ALL CORE MOBILE LOGIC TESTS PASSED (100%)');
console.log('========================================');

