-- ==============================================================================
-- Chicken Stall SaaS Management - PostgreSQL Optimized Production Schema
-- Designed for Neon PostgreSQL (Serverless, Auto-scaling, Connection-pooled)
-- ==============================================================================

-- 1. Admin Users & Role-Based Access Control
CREATE TABLE IF NOT EXISTS saas_admin_users (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(32) NOT NULL DEFAULT 'admin', -- 'super_admin' | 'admin' | 'support' | 'finance'
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_admin_email ON saas_admin_users (email);
CREATE INDEX IF NOT EXISTS idx_saas_admin_role ON saas_admin_users (role);

-- 2. Subscription Plans
CREATE TABLE IF NOT EXISTS saas_plans (
    id TEXT PRIMARY KEY,
    slug VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    monthly_price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    yearly_price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    trial_days INT NOT NULL DEFAULT 14,
    max_devices INT NOT NULL DEFAULT 1,
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_archived BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_plans_active ON saas_plans (is_active, is_archived);

-- 3. Customer Accounts (Strictly SaaS Metadata - No Local Business Data)
CREATE TABLE IF NOT EXISTS saas_customers (
    id TEXT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    phone VARCHAR(32),
    business_name VARCHAR(150) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'active', -- 'active' | 'suspended' | 'pending'
    current_plan_id TEXT REFERENCES saas_plans(id) ON DELETE SET NULL,
    current_plan_name VARCHAR(100),
    subscription_id TEXT,
    subscription_status VARCHAR(32) DEFAULT 'trialing',
    subscription_expiry TIMESTAMPTZ,
    admin_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_customers_email ON saas_customers (email);
CREATE INDEX IF NOT EXISTS idx_saas_customers_status ON saas_customers (status);
CREATE INDEX IF NOT EXISTS idx_saas_customers_plan ON saas_customers (current_plan_id);

-- 4. Customer Devices (Multi-device authorization & token tracking)
CREATE TABLE IF NOT EXISTS saas_customer_devices (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES saas_customers(id) ON DELETE CASCADE,
    device_id VARCHAR(128) NOT NULL,
    device_name VARCHAR(100),
    platform VARCHAR(32), -- 'android' | 'ios' | 'web'
    last_active TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    registered_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_customer_device UNIQUE (customer_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_saas_devices_customer ON saas_customer_devices (customer_id);

-- 5. Subscriptions (Full Lifecycle & Grace Period Tracking)
CREATE TABLE IF NOT EXISTS saas_subscriptions (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES saas_customers(id) ON DELETE CASCADE,
    customer_email VARCHAR(255) NOT NULL,
    customer_name VARCHAR(100),
    plan_id TEXT NOT NULL REFERENCES saas_plans(id),
    plan_name VARCHAR(100) NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'trialing', -- 'trialing'|'active'|'past_due'|'cancelled'|'expired'|'suspended'
    billing_interval VARCHAR(32) NOT NULL DEFAULT 'monthly', -- 'monthly'|'yearly'|'free_trial'
    amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    start_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    current_period_start TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    current_period_end TIMESTAMPTZ NOT NULL,
    grace_period_end TIMESTAMPTZ NOT NULL,
    cancelled_at TIMESTAMPTZ,
    cancel_reason TEXT,
    auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
    latest_payment_id TEXT,
    history JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_subs_customer ON saas_subscriptions (customer_id);
CREATE INDEX IF NOT EXISTS idx_saas_subs_status ON saas_subscriptions (status);
CREATE INDEX IF NOT EXISTS idx_saas_subs_period_end ON saas_subscriptions (current_period_end);

-- 6. Payments & Billing Transactions
CREATE TABLE IF NOT EXISTS saas_payments (
    id TEXT PRIMARY KEY,
    customer_id TEXT NOT NULL REFERENCES saas_customers(id) ON DELETE CASCADE,
    customer_email VARCHAR(255) NOT NULL,
    customer_name VARCHAR(100),
    subscription_id TEXT REFERENCES saas_subscriptions(id) ON DELETE SET NULL,
    plan_id TEXT REFERENCES saas_plans(id) ON DELETE SET NULL,
    plan_name VARCHAR(100) NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    payment_method VARCHAR(32) NOT NULL DEFAULT 'razorpay', -- 'razorpay'|'cash'|'bank_transfer'|'upi_manual'
    status VARCHAR(32) NOT NULL DEFAULT 'successful', -- 'successful'|'pending'|'failed'|'refunded'
    transaction_reference VARCHAR(128) NOT NULL UNIQUE,
    receipt_number VARCHAR(64) NOT NULL UNIQUE,
    recorded_by VARCHAR(32) NOT NULL DEFAULT 'system', -- 'system'|'admin'
    recorded_by_admin_name VARCHAR(100),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_payments_customer ON saas_payments (customer_id);
CREATE INDEX IF NOT EXISTS idx_saas_payments_status ON saas_payments (status);
CREATE INDEX IF NOT EXISTS idx_saas_payments_tx_ref ON saas_payments (transaction_reference);
CREATE INDEX IF NOT EXISTS idx_saas_payments_created ON saas_payments (created_at DESC);

-- 7. Coupons & Promotional Discounts
CREATE TABLE IF NOT EXISTS saas_coupons (
    id TEXT PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE,
    description TEXT,
    discount_type VARCHAR(16) NOT NULL DEFAULT 'percentage', -- 'percentage' | 'fixed'
    discount_value NUMERIC(10, 2) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    max_uses INT,
    current_uses INT NOT NULL DEFAULT 0,
    valid_from TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    valid_until TIMESTAMPTZ,
    applicable_plan_ids JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_coupons_code ON saas_coupons (code);

-- 8. Immutable Administrative Audit Trail (with optional compressed payload for large snapshots)
CREATE TABLE IF NOT EXISTS saas_audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT,
    actor_name VARCHAR(100) NOT NULL,
    actor_type VARCHAR(32) NOT NULL DEFAULT 'admin', -- 'admin'|'customer'|'system'
    action VARCHAR(64) NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id TEXT,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    compressed_payload BYTEA, -- zlib-compressed binary payload for large diffs/snapshots
    is_compressed BOOLEAN NOT NULL DEFAULT FALSE,
    ip_address VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_audit_created ON saas_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_audit_target ON saas_audit_logs (target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_saas_audit_action ON saas_audit_logs (action);

-- 9. SaaS Platform Configuration (Single-row configuration pattern)
CREATE TABLE IF NOT EXISTS saas_settings (
    id INT PRIMARY KEY DEFAULT 1,
    saas_name VARCHAR(150) NOT NULL DEFAULT 'Chicken Stall SaaS Platform',
    support_email VARCHAR(255) NOT NULL DEFAULT 'support@chickenstall.com',
    currency VARCHAR(3) NOT NULL DEFAULT 'INR',
    currency_symbol VARCHAR(8) NOT NULL DEFAULT '₹',
    default_trial_days INT NOT NULL DEFAULT 14,
    default_grace_days INT NOT NULL DEFAULT 7,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    razorpay_key_id VARCHAR(128) DEFAULT 'rzp_test_chickenstall',
    razorpay_key_secret VARCHAR(128) DEFAULT '',
    razorpay_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    audit_retention_days INT NOT NULL DEFAULT 180,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT single_row_check CHECK (id = 1)
);

-- 10. Backup Metadata Log (Only stores metadata, never business records!)
CREATE TABLE IF NOT EXISTS saas_backup_metadata (
    id TEXT PRIMARY KEY,
    customer_id TEXT,
    recipient_email VARCHAR(255) NOT NULL,
    backup_type VARCHAR(32) NOT NULL DEFAULT 'manual', -- 'scheduled' | 'manual'
    status VARCHAR(32) NOT NULL DEFAULT 'success',     -- 'success' | 'failed'
    file_format VARCHAR(16) NOT NULL DEFAULT 'json',   -- 'json' | 'zip'
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,  -- { sales: N, expenses: N, stock: N }
    checksum_sha256 VARCHAR(64),
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_saas_backup_meta_created ON saas_backup_metadata (created_at DESC);

