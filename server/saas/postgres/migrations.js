import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { query, hasPostgres, withTransaction } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SCHEMA_FILE = path.join(__dirname, 'schema.sql');

/**
 * Runs schema creation and verifies database structure.
 */
export async function runMigrations() {
  if (!hasPostgres()) {
    return { success: false, message: 'PostgreSQL is not configured' };
  }

  console.log('[PostgreSQL-Migrations] Checking database schema...');
  const sql = fs.readFileSync(SCHEMA_FILE, 'utf-8');

  try {
    await withTransaction(async (client) => {
      // 1. Create migrations tracking table
      await client.query(`
        CREATE TABLE IF NOT EXISTS saas_schema_migrations (
          version INT PRIMARY KEY,
          name VARCHAR(100) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);

      // 2. Execute base schema
      await client.query(sql);

      // Record migration version 1
      await client.query(`
        INSERT INTO saas_schema_migrations (version, name)
        VALUES (1, '001_initial_schema')
        ON CONFLICT (version) DO NOTHING;
      `);
    });

    console.log('[PostgreSQL-Migrations] Schema applied successfully.');

    // 3. Seed default data if PostgreSQL tables are empty
    await seedDefaultPostgresData();

    return { success: true };
  } catch (err) {
    console.error('[PostgreSQL-Migrations] Migration error:', err);
    throw err;
  }
}

/**
 * Seeds initial Super Admin, subscription plans, and promotional coupons into PostgreSQL.
 */
async function seedDefaultPostgresData() {
  try {
    // 1. Seed Admin
    const adminCheck = await query('SELECT id FROM saas_admin_users LIMIT 1');
    if (adminCheck.rowCount === 0) {
      const salt = bcrypt.genSaltSync(10);
      const hash = bcrypt.hashSync('Admin@ChickenStall2026!', salt);
      await query(`
        INSERT INTO saas_admin_users (id, name, email, password_hash, role, permissions, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [
        'adm_super_001',
        'Platform Super Administrator',
        'admin@chickenstall.com',
        hash,
        'super_admin',
        JSON.stringify(['*']),
        true,
      ]);
      console.log('[PostgreSQL-Seed] Seeded default Super Admin: admin@chickenstall.com');
    }

    // 2. Seed Default Plans
    const plansCheck = await query('SELECT id FROM saas_plans LIMIT 1');
    if (plansCheck.rowCount === 0) {
      const defaultPlans = [
        {
          id: 'plan_trial',
          slug: 'free-trial',
          name: 'Free Trial',
          description: '14 days complete access to all stall management and POS features.',
          monthly_price: 0.00,
          yearly_price: 0.00,
          trial_days: 14,
          max_devices: 1,
          features: ['pos', 'sales', 'expenses', 'stock', 'reports', 'backup'],
          display_order: 1,
        },
        {
          id: 'plan_starter',
          slug: 'starter-stall',
          name: 'Starter Stall',
          description: 'Perfect for single chicken stall owners tracking daily birds and sales.',
          monthly_price: 299.00,
          yearly_price: 2990.00,
          trial_days: 0,
          max_devices: 2,
          features: ['pos', 'sales', 'expenses', 'stock', 'reports', 'backup'],
          display_order: 2,
        },
        {
          id: 'plan_pro',
          slug: 'pro-stall',
          name: 'Professional Stall',
          description: 'Advanced analytics, profit & loss, automated email backups, and multiple counter devices.',
          monthly_price: 599.00,
          yearly_price: 5990.00,
          trial_days: 0,
          max_devices: 5,
          features: ['pos', 'sales', 'expenses', 'stock', 'reports', 'backup', 'profit_loss', 'email_backup', 'multi_device'],
          display_order: 3,
        },
        {
          id: 'plan_enterprise',
          slug: 'enterprise-chain',
          name: 'Enterprise Chain',
          description: 'Multi-stall operations, unlimited device authorizations, and dedicated support.',
          monthly_price: 1499.00,
          yearly_price: 14990.00,
          trial_days: 0,
          max_devices: 20,
          features: ['all'],
          display_order: 4,
        },
      ];

      for (const p of defaultPlans) {
        await query(`
          INSERT INTO saas_plans (id, slug, name, description, monthly_price, yearly_price, trial_days, max_devices, features, display_order)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        `, [
          p.id,
          p.slug,
          p.name,
          p.description,
          p.monthly_price,
          p.yearly_price,
          p.trial_days,
          p.max_devices,
          JSON.stringify(p.features),
          p.display_order,
        ]);
      }
      console.log('[PostgreSQL-Seed] Seeded default subscription plans.');
    }

    // 3. Seed Default Coupons
    const couponsCheck = await query('SELECT id FROM saas_coupons LIMIT 1');
    if (couponsCheck.rowCount === 0) {
      await query(`
        INSERT INTO saas_coupons (id, code, description, discount_type, discount_value, is_active, max_uses, current_uses)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8),
          ($9, $10, $11, $12, $13, $14, $15, $16)
      `, [
        'coup_welcome50',
        'WELCOME50',
        '50% discount for early adopting stall owners',
        'percentage',
        50.00,
        true,
        500,
        0,
        'coup_stall100',
        'STALL100',
        'Flat ₹100 discount on any monthly or annual plan',
        'fixed',
        100.00,
        true,
        1000,
        0,
      ]);
      console.log('[PostgreSQL-Seed] Seeded default promotional coupons.');
    }

    // 4. Seed Settings row
    const settingsCheck = await query('SELECT id FROM saas_settings WHERE id = 1');
    if (settingsCheck.rowCount === 0) {
      await query(`
        INSERT INTO saas_settings (id, saas_name, support_email, currency, currency_symbol, default_trial_days, default_grace_days)
        VALUES (1, 'Chicken Stall SaaS Platform', 'support@chickenstall.com', 'INR', '₹', 14, 7)
      `);
      console.log('[PostgreSQL-Seed] Initialized SaaS platform settings.');
    }
  } catch (err) {
    console.warn('[PostgreSQL-Seed] Seed error (non-fatal):', err.message);
  }
}

