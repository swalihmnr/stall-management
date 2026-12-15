import { useState, useEffect, useCallback } from 'react';
import { adminApi } from './api';
import { AdminLogin } from './AdminLogin';
import { OverviewModule } from './modules/OverviewModule';
import { CustomersModule } from './modules/CustomersModule';
import { PlansModule } from './modules/PlansModule';
import { SubscriptionsModule } from './modules/SubscriptionsModule';
import { PaymentsModule } from './modules/PaymentsModule';
import { DevicesLicensesModule } from './modules/DevicesLicensesModule';
import { EmailVerificationModule } from './modules/EmailVerificationModule';
import { AdminsModule } from './modules/AdminsModule';
import { AuditLogsModule } from './modules/AuditLogsModule';
import { SettingsModule } from './modules/SettingsModule';
import {
  LayoutDashboard,
  Users,
  Tag,
  CreditCard,
  DollarSign,
  ShieldAlert,
  FileText,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowLeft,
  CalendarPlus,
  KeyRound,
  MailCheck,
  RefreshCw,
} from 'lucide-react';
import {
  SaaSAdminUser,
  SaaSPlan,
  SaaSCustomer,
  SaaSSubscription,
} from '../../shared/src/types';

interface Props {
  onBackToApp?: () => void;
  onExitAdmin?: () => void;
}

type NavTab =
  | 'dashboard'
  | 'users'
  | 'subscriptions'
  | 'plans'
  | 'payments'
  | 'devices-licenses'
  | 'email-verification'
  | 'admins'
  | 'audit-logs'
  | 'settings';

export function AdminApp({ onBackToApp, onExitAdmin }: Props) {
  const handleExitApp = onBackToApp || onExitAdmin || (() => {});
  const [adminUser, setAdminUser] = useState<SaaSAdminUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Shared platform data
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [customers, setCustomers] = useState<SaaSCustomer[]>([]);
  const [pendingPaymentCount, setPendingPaymentCount] = useState(0);

  // Global extend subscription modal
  const [extendSub, setExtendSub] = useState<SaaSSubscription | null>(null);
  const [extendDays, setExtendDays] = useState('30');
  const [extendReason, setExtendReason] = useState('Manual subscription extension by administrator');
  const [extending, setExtending] = useState(false);
  const [extendError, setExtendError] = useState<string | null>(null);

  const fetchSharedData = useCallback(async () => {
    try {
      const [planRes, custRes, sumRes] = await Promise.all([
        adminApi.getPlans().catch(() => ({ plans: [] })),
        adminApi.getCustomers('', '', 1, 100).catch(() => ({ customers: [] })),
        adminApi.getDashboardSummary('30d').catch(() => null),
      ]);
      setPlans(planRes.plans || []);
      setCustomers(custRes.customers || []);
      setPendingPaymentCount(sumRes?.metrics?.pendingPayments || 0);
    } catch {
      // Non-fatal
    }
  }, []);

  // Hydrate cookie-based session securely on mount (zero localStorage tokens)
  useEffect(() => {
    let active = true;
    adminApi
      .getMe()
      .then((res) => {
        if (!active) return;
        setAdminUser(res.user);
      })
      .catch(() => {
        if (!active) return;
        setAdminUser(null);
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (adminUser) {
      fetchSharedData();
    }
  }, [adminUser, fetchSharedData]);

  const handleLogout = async () => {
    await adminApi.logout();
    setAdminUser(null);
  };

  const handleExtendSubmit = async () => {
    if (!extendSub) return;
    setExtending(true);
    setExtendError(null);
    try {
      await adminApi.extendSubscription(
        extendSub.id,
        parseInt(extendDays, 10),
        extendReason,
        (extendSub as any).updatedAt
      );
      setExtendSub(null);
      await fetchSharedData();
    } catch (err: any) {
      setExtendError(err.message || 'Failed to extend subscription');
    } finally {
      setExtending(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-xs">
        <div className="flex items-center gap-2">
          <RefreshCw size={16} className="animate-spin text-orange-500" />
          <span>Verifying secure admin session...</span>
        </div>
      </div>
    );
  }

  if (!adminUser) {
    return <AdminLogin onLoginSuccess={(u) => setAdminUser(u)} onExitAdmin={handleExitApp} />;
  }

  const isSuperAdmin = adminUser.role === 'super_admin';

  // Exact 10 sections requested in Admin Dashboard specification
  const navItems: {
    id: NavTab;
    label: string;
    icon: any;
    badge?: number;
    superOnly?: boolean;
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
    { id: 'plans', label: 'Plans', icon: Tag },
    { id: 'payments', label: 'Payments', icon: DollarSign, badge: pendingPaymentCount },
    { id: 'devices-licenses', label: 'Devices & Licenses', icon: KeyRound },
    { id: 'email-verification', label: 'Email Verification', icon: MailCheck },
    { id: 'admins', label: 'Admin Management', icon: ShieldAlert, superOnly: true },
    { id: 'audit-logs', label: 'Audit Logs', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings, superOnly: true },
  ];

  const visibleNav = navItems.filter((item) => !item.superOnly || isSuperAdmin);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Mobile Header */}
      <div className="lg:hidden flex items-center justify-between bg-slate-900 border-b border-slate-800 px-4 py-3 text-white">
        <button onClick={() => setSidebarOpen(true)} className="p-1.5 hover:bg-slate-800 rounded-lg">
          <Menu size={20} />
        </button>
        <div className="flex items-center gap-2 font-black tracking-tight text-sm">
          <span className="bg-orange-600 text-white w-6 h-6 rounded flex items-center justify-center text-xs">
            CS
          </span>
          <span>SaaS Control Tower</span>
        </div>
        <button onClick={handleExitApp} className="text-xs text-slate-400 hover:text-white flex items-center gap-1">
          <ArrowLeft size={14} /> App
        </button>
      </div>

      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-slate-900 border-r border-slate-800 text-slate-300 flex flex-col justify-between transition-transform duration-200 ease-in-out ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="p-4 space-y-5 overflow-y-auto">
          <div className="flex items-center justify-between px-2 pt-1">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-orange-600 text-white font-black flex items-center justify-center shadow-lg shadow-orange-600/30">
                CS
              </div>
              <div>
                <h2 className="font-black text-white text-sm leading-tight">SaaS Admin</h2>
                <span className="text-[10px] text-orange-400 font-bold uppercase tracking-wider">
                  {adminUser.role.replace(/_/g, ' ')}
                </span>
              </div>
            </div>
            <button onClick={() => setSidebarOpen(false)} className="lg:hidden text-slate-400 hover:text-white">
              <X size={18} />
            </button>
          </div>

          <nav className="space-y-1">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                    isActive
                      ? 'bg-orange-600 text-white shadow-md shadow-orange-600/20'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </div>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="bg-amber-500 text-slate-950 font-black px-1.5 py-0.5 rounded-full text-[9px]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-slate-800 space-y-2 text-xs">
          <div className="px-2 pb-1">
            <p className="font-bold text-slate-200 truncate">{adminUser.name}</p>
            <p className="text-[10px] text-slate-400 truncate">{adminUser.email}</p>
          </div>
          <button
            onClick={handleExitApp}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold transition"
          >
            <ArrowLeft size={14} />
            <span>Customer App</span>
          </button>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-red-400 hover:bg-red-500/10 font-bold transition"
          >
            <LogOut size={14} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto max-w-7xl mx-auto w-full">
        {activeTab === 'dashboard' && (
          <OverviewModule
            onNavigate={(tab) => setActiveTab(tab as NavTab)}
            onExtendSubModal={(sub) => {
              setExtendSub(sub);
              setExtendDays('30');
              setExtendReason('Manual subscription extension by administrator');
              setExtendError(null);
            }}
          />
        )}

        {activeTab === 'users' && (
          <CustomersModule
            plans={plans}
            onExtendSubModal={(sub) => {
              setExtendSub(sub);
              setExtendDays('30');
              setExtendReason('Manual subscription extension by administrator');
              setExtendError(null);
            }}
            onRefreshDashboard={fetchSharedData}
          />
        )}

        {activeTab === 'subscriptions' && (
          <SubscriptionsModule
            plans={plans}
            onExtendSubModal={(sub) => {
              setExtendSub(sub);
              setExtendDays('30');
              setExtendReason('Manual subscription extension by administrator');
              setExtendError(null);
            }}
          />
        )}

        {activeTab === 'plans' && <PlansModule plans={plans} onRefresh={fetchSharedData} />}

        {activeTab === 'payments' && (
          <PaymentsModule plans={plans} customers={customers} onRefresh={fetchSharedData} />
        )}

        {activeTab === 'devices-licenses' && (
          <DevicesLicensesModule onRefresh={fetchSharedData} />
        )}

        {activeTab === 'email-verification' && (
          <EmailVerificationModule onRefresh={fetchSharedData} />
        )}

        {activeTab === 'admins' && <AdminsModule />}

        {activeTab === 'audit-logs' && <AuditLogsModule />}

        {activeTab === 'settings' && <SettingsModule />}
      </main>

      {/* Extend Subscription Modal */}
      {extendSub && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base flex items-center gap-2">
                <CalendarPlus size={18} className="text-orange-500" />
                <span>Extend Subscription Expiry</span>
              </h3>
              <button onClick={() => setExtendSub(null)} className="text-slate-400">
                <X size={18} />
              </button>
            </div>

            {extendError && (
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs">
                {extendError}
              </div>
            )}

            <div className="text-xs space-y-3">
              <div>
                <p className="font-bold">{extendSub.customerName || extendSub.customerEmail}</p>
                <p className="text-slate-400">
                  {extendSub.planName} &bull; Expires:{' '}
                  {new Date(extendSub.currentPeriodEnd).toLocaleDateString()}
                </p>
              </div>

              <div>
                <label className="label mb-1">Additional Days (UTC)</label>
                <input
                  type="number"
                  min="1"
                  max="3650"
                  value={extendDays}
                  onChange={(e) => setExtendDays(e.target.value)}
                  className="input text-xs"
                  required
                />
                <div className="flex gap-1.5 mt-1.5">
                  {['7', '15', '30', '90', '365'].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setExtendDays(d)}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        extendDays === d
                          ? 'bg-orange-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="label mb-1">Mandatory Audit Reason</label>
                <input
                  type="text"
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  className="input text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setExtendSub(null)}
                  className="py-2 bg-slate-100 dark:bg-slate-700 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExtendSubmit}
                  disabled={extending || !extendDays || extendReason.trim().length < 3}
                  className="py-2 bg-orange-600 text-white rounded-xl font-bold disabled:opacity-50"
                >
                  {extending ? 'Extending...' : 'Confirm Extension'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
