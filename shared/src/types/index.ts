export type PaymentMethod = 'cash' | 'upi';

export interface Sale {
  id: string;
  date: string;          // ISO date YYYY-MM-DD
  weight: number;        // kg (float in UI, convertible to grams for DB)
  pieces?: number;       // piece count (number of birds/pieces)
  pricePerKg: number;    // ₹ rate per kg
  totalAmount: number;   // ₹ total amount
  paymentMethod: PaymentMethod;
  createdAt: number;     // epoch ms
  synced?: boolean;
}

export interface Expense {
  id: string;
  date: string;          // ISO date YYYY-MM-DD
  description: string;
  amount: number;        // ₹ amount
  category?: string;
  createdAt: number;
  synced?: boolean;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  sortOrder: number;
  isDefault?: boolean;
}

export interface StockEntry {
  id: string;
  date: string;          // ISO date YYYY-MM-DD
  openingStock: number;  // kg
  openingQty: number;    // pieces / birds
  purchased: number;     // kg purchased today
  purchasedQty: number;  // pieces purchased today
  pricePerKg: number;    // ₹ daily selling price
  createdAt: number;
  synced?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  notes?: string;
  createdAt: number;
}

export interface AutoBackupConfig {
  enabled: boolean;
  recipientEmail: string;
  frequency: 'daily' | 'weekly';
  time: string;           // '21:00' (24-hr format)
  dayOfWeek?: number;     // 0 = Sunday, 1 = Monday, etc. (for weekly)
  timezone: string;       // default 'Asia/Kolkata'
  format: 'json' | 'zip'; // default 'json'
  lastBackupTime?: string | null;
  lastBackupStatus?: 'success' | 'failed' | 'idle';
  lastBackupMessage?: string;
  nextScheduledTime?: string | null;
}

export interface AppSettings {
  id: string;            // 'app_settings'
  shopName?: string;
  shopLogo?: string;
  storageFolderName?: string;
  stallDetailsConfigured?: boolean;
  dismissedSetupAdvice?: boolean;
  backupEmail?: string;
  backupEmailEnabled?: boolean;
  backupFrequency?: 'daily' | 'weekly';
  backupTime?: string;
  backupDayOfWeek?: number;
  backupTimezone?: string;
  backupFormat?: 'json' | 'zip';
  lastBackupTime?: string;
  lastBackupStatus?: 'success' | 'failed' | 'idle';
  lastBackupMessage?: string;
  lastSyncTime?: string;
  apiSecret?: string;
  apiUrl?: string;
  subscriptionApiUrl?: string;
  themeMode?: 'light' | 'dark' | 'system';
}

export interface SyncQueueItem {
  id: string;
  entityType: 'sale' | 'expense' | 'stock';
  action: 'upsert' | 'delete';
  recordId: string;
  payload?: any;
  timestamp: number;
  retryCount: number;
  lastError?: string;
}

export interface BackupHistoryItem {
  id: string;
  timestamp: string;
  status: 'success' | 'failed';
  type: 'manual' | 'scheduled' | 'test';
  recipient: string;
  fileSize?: string;
  recordCount: { sales: number; expenses: number; stock: number };
  message: string;
}

export interface AppData {
  sales: Sale[];
  expenses: Expense[];
  stock: StockEntry[];
  settings?: AppSettings;
  lastUpdated: number;
}

export type Tab = 'dashboard' | 'sales' | 'expenses' | 'stock' | 'reports' | 'data' | 'subscription';

// ── SaaS Platform Types ──────────────────────────────────────────────────────

export type AdminRole = 'super_admin' | 'admin' | 'support_staff' | 'finance_manager';

export type SubscriptionStatus =
  | 'pending_payment'
  | 'payment_submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'cancelled'
  | 'expired'
  | 'suspended';

export type PaymentStatus =
  | 'pending'
  | 'submitted'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'successful'
  | 'failed'
  | 'refunded';

export type BillingInterval = 'monthly' | 'yearly' | 'free_trial';

export interface SaaSPlan {
  id: string;
  name: string;
  slug: string;
  description: string;
  monthlyPrice: number;    // ₹ INR
  yearlyPrice: number;     // ₹ INR
  trialDays: number;
  billingInterval: BillingInterval;
  maxDevices: number;
  features: string[];
  entitlements: Record<string, any>;
  displayOrder: number;
  isActive: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RegisteredDevice {
  deviceId: string;
  deviceName: string;
  platform: 'web' | 'android' | 'ios' | 'other';
  lastActive: string;
  registeredAt: string;
}

export interface SaaSCustomer {
  id: string;
  name: string;
  email: string;
  phone?: string;
  businessName?: string;
  status: 'active' | 'suspended' | 'pending';
  isEmailVerified?: boolean;
  emailVerifiedAt?: string;
  currentPlanId?: string;
  currentPlanName?: string;
  subscriptionId?: string;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionExpiry?: string;
  devices: RegisteredDevice[];
  adminNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionHistoryEvent {
  action: string;
  timestamp: string;
  actor: string;
  note?: string;
  fromStatus?: SubscriptionStatus;
  toStatus?: SubscriptionStatus;
}

export interface SaaSSubscription {
  id: string;
  customerId: string;
  customerEmail: string;
  customerName: string;
  planId: string;
  planName: string;
  status: SubscriptionStatus;
  billingInterval: BillingInterval;
  amount: number;
  currency: string;
  startDate: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  gracePeriodEnd: string;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  rejectionReason?: string | null;
  autoRenew: boolean;
  latestPaymentId?: string | null;
  history: SubscriptionHistoryEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface SaaSPayment {
  id: string;
  customerId: string;
  customerEmail: string;
  customerName: string;
  subscriptionId: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  paymentMethod: 'razorpay' | 'manual_bank_transfer' | 'cash' | 'upi' | 'upi_manual';
  status: PaymentStatus;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  transactionReference: string;
  receiptNumber: string;
  recordedBy: 'system' | 'admin' | 'customer';
  recordedByAdminName?: string;
  proofReference?: string | null;
  proofNote?: string | null;
  rejectionReason?: string | null;
  reviewedByAdminId?: string | null;
  reviewedByAdminName?: string | null;
  reviewedAt?: string | null;
  refundAmount?: number | null;
  refundReason?: string | null;
  notes?: string | null;
  createdAt: string;
}

export interface EmailVerificationRecord {
  id: string;
  customerId: string;
  email: string;
  otpHash: string;
  expiresAt: string;
  attempts: number;
  maxAttempts: number;
  resendCooldownUntil: string;
  isUsed: boolean;
  createdAt: string;
}

export interface SaaSCoupon {
  id: string;
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  validFrom: string;
  validUntil: string;
  maxUses: number;
  currentUses: number;
  perCustomerLimit: number;
  applicablePlanIds: string[];
  isActive: boolean;
  createdAt: string;
}

export interface SaaSAuditLog {
  id: string;
  adminId: string;
  adminName: string;
  adminEmail: string;
  adminRole: AdminRole;
  action: string;
  targetType: 'customer' | 'subscription' | 'plan' | 'payment' | 'coupon' | 'admin' | 'setting';
  targetId: string;
  targetLabel?: string;
  details?: Record<string, any>;
  ipAddress?: string;
  timestamp: string;
}

export interface SaaSAdminUser {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  permissions: string[];
  status: 'active' | 'inactive';
  lastLoginAt?: string | null;
  createdAt: string;
}

export type EntitlementStatus =
  | 'active'
  | 'free_tier'
  | 'grace_period'
  | 'read_only'
  | 'suspended'
  | 'revoked'
  | 'expired';

export interface SignedEntitlement {
  id: string;
  licenseKey?: string;
  customerId: string;
  customerEmail: string;
  shopId?: string;
  businessName?: string;
  subscriptionId: string;
  planId: string;
  planSlug?: string;
  planName: string;
  status: EntitlementStatus;
  features: string[];
  maxDevices: number;
  issuedAt: string;
  expiresAt: string;
  gracePeriodExpiresAt: string;
  offlineRefreshDeadline?: string;
  alg?: 'RS256' | 'HS256';
  keyId?: string;
  signature: string;
}

export interface ShopProfile {
  _id: string;
  ownerId: string;
  name: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  address?: {
    line1?: string;
    city?: string;
    state?: string;
    postalCode?: string;
    country?: string;
  };
  businessInfo?: {
    businessType?: string;
    gstNumber?: string;
    fssaiNumber?: string;
    notes?: string;
  };
  registrationDate: string;
  status: 'active' | 'suspended' | 'archived';
}

export interface ShopDeviceInfo {
  _id?: string;
  id?: string;
  deviceIdentifier: string;
  deviceName: string;
  platform: 'web' | 'android' | 'ios' | 'other';
  status: 'active' | 'deactivated' | 'revoked';
  activatedAt: string;
  lastVerifiedAt: string;
}

export interface SaaSSettings {
  saasName: string;
  supportEmail: string;
  currency: string;
  currencySymbol: string;
  defaultTrialDays: number;
  defaultGraceDays: number;
  timezone: string;
  razorpayKeyId?: string;
  razorpayEnabled: boolean;
}

