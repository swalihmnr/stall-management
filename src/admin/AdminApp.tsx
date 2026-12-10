import { useState, useEffect } from 'react';
import { adminApi, getAdminToken, clearAdminToken } from './api';
import { AdminLogin } from './AdminLogin';
import { OverviewModule } from './modules/OverviewModule';
import { CustomersModule } from './modules/CustomersModule';
import { PlansModule } from './modules/PlansModule';
import { SubscriptionsModule } from './modules/SubscriptionsModule';
import { PaymentsModule } from './modules/PaymentsModule';
import { CouponsModule } from './modules/CouponsModule';
import { AdminsModule } from './modules/AdminsModule';
import { AuditLogsModule } from './modules/AuditLogsModule';
import { SettingsModule } from './modules/SettingsModule';
import { ShopsModule } from './modules/ShopsModule';
import { LicensesModule } from './modules/LicensesModule';
import { DevicesModule } from './modules/DevicesModule';
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Tag,
  DollarSign,
  Ticket,
  ShieldCheck,
  Activity,
  Settings,
  LogOut,
  Moon,
  Sun,
  Store,
  Menu,
  X,
  CalendarPlus,
  RefreshCw,
  KeyRound,
  Smartphone,
} from 'lucide-react';
import {
  SaaSAdminUser,
  SaaSPlan,
  SaaSCustomer,
  SaaSSubscription,
} from '../../shared/src/types';

interface Props {
  onBackToApp: () => void;
}

export function AdminApp({ onBackToApp }: Props) {
  const [currentAdmin, setCurrentAdmin] = useState<SaaSAdminUser | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeModule, setActiveModule] = useState<string>('overview');
  const [isDark, setIsDark] = useState<boolean>(() => {
    return localStorage.getItem('chicken_stall_theme') !== 'light';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global cached plans & customers for quick modals
  const [plans, setPlans] = useState<SaaSPlan[]>([]);
  const [customers, setCustomers] = useState<SaaSCustomer[]>([]);

  // Global Extend Subscription Modal
  const [extendingSub, setExtendingSub] = useState<SaaSSubscription | null>(null);
  const [extendDays, setExtendDays] = useState('14');
  const [extendReason, setExtendReason] = useState('Customer support extension');
  const [extendingLoading, setExtendingLoading] = useState(false);

  // Check existing session
  useEffect(() => {
    const token = getAdminToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }

    adminApi
      .getMe()
      .then((res) => {
        setCurrentAdmin(res.admin);
        loadGlobalCache();
      })
      .catch(() => {
        clearAdminToken();
      })
      .finally(() => {
        setCheckingAuth(false);
      });
  }, []);

  const loadGlobalCache = async () => {
    try {
      const [plansRes, custRes] = await Promise.all([
        adminApi.getPlans(),
        adminApi.getCustomers(),
      ]);
      setPlans(plansRes.plans || []);
      setCustomers(custRes.customers || []);
    } catch {
      // Handled silently
    }
  };

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    localStorage.setItem('chicken_stall_theme', next ? 'dark' : 'light');
    if (next) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const handleLogout = () => {
    clearAdminToken();
    setCurrentAdmin(null);
  };

  const handleExecuteExtend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendingSub) return;
    setExtendingLoading(true);
    try {
      await adminApi.extendSubscription(extendingSub.id, parseInt(extendDays, 10), extendReason);
      setExtendingSub(null);
      await loadGlobalCache();
      alert(`Extended ${extendingSub.customerName}'s subscription by ${extendDays} days!`);
    } catch (err: any) {
      alert(`Extension failed: ${err.message}`);
    } finally {
      setExtendingLoading(false);
    }
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-slate-400 text-xs">
        <RefreshCw size={24} className="animate-spin text-orange-500 mb-2" />
      </div>
    );
  }

  if (!currentAdmin) {
    return (
      <AdminLogin
        onSuccess={(admin) => {
          setCurrentAdmin(admin);
          loadGlobalCache();
        }}
        onBackToApp={onBackToApp}
      />
    );
  }

  const NAV_ITEMS = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'customers', label: 'Customers', icon: Users },
    { id: 'shops', label: 'Shops', icon: Store },
    { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
    { id: 'licenses', label: 'Licenses', icon: KeyRound },
    { id: 'devices', label: 'Devices', icon: Smartphone },
    { id: 'plans', label: 'Plans & Pricing', icon: Tag },
    { id: 'payments', label: 'Payments', icon: DollarSign },
    { id: 'coupons', label: 'Coupons', icon: Ticket },
    ...(currentAdmin.role === 'super_admin' ? [{ id: 'admins', label: 'Admin Roles', icon: ShieldCheck }] : []),
    { id: 'audit-logs', label: 'Audit Trail', icon: Activity },
    { id: 'settings', label: 'SaaS Settings', icon: Settings },
  ];

  return (
    <div className={`min-h-screen ${isDark ? 'dark bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'} flex transition-colors duration-200`}>
      {/* ── Left Sidebar ───────────────────────────────────────────────────── */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-6">
          {/* Brand */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-1 bg-orange-100 dark:bg-orange-500/20 rounded-xl border border-orange-300 dark:border-orange-500/30">
                🐔
              </span>
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-slate-100 leading-tight">
                  Chicken Stall
                </h2>
                <span className="text-[10px] text-orange-500 font-bold uppercase tracking-wider">
                  SaaS Admin Portal
                </span>
              </div>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden text-slate-400 hover:text-slate-200"
            >
              <X size={18} />
            </button>
          </div>

          {/* Navigation Items */}
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveModule(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
                    active
                      ? 'bg-orange-600 text-white shadow-sm shadow-orange-600/30'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Footer info & Return to Stall button */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <button
            onClick={onBackToApp}
            className="w-full py-2 px-3 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2"
          >
            <Store size={14} className="text-orange-500" />
            <span>Open POS Counter</span>
          </button>

          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-1 pt-1">
            <span className="font-mono">v2.5 SaaS</span>
            <span className="text-emerald-500 font-bold">● Production</span>
          </div>
        </div>
      </aside>

      {/* ── Main Layout Body ───────────────────────────────────────────────── */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              <Menu size={20} />
            </button>
            <span className="text-xs uppercase font-extrabold text-slate-400 tracking-wider hidden sm:inline">
              Module: <strong className="text-slate-900 dark:text-slate-100">{activeModule.toUpperCase()}</strong>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Theme Toggle */}
            <button
              onClick={toggleTheme}
              className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-90 transition shadow-sm"
              title="Toggle Dark / Light Theme"
            >
              {isDark ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} className="text-slate-700" />}
            </button>

            {/* Admin Profile Pill */}
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              <div className="text-right hidden sm:block">
                <p className="text-xs font-bold text-slate-900 dark:text-slate-100 leading-tight">
                  {currentAdmin.name}
                </p>
                <p className="text-[10px] text-orange-500 font-bold uppercase tracking-wider leading-tight">
                  {currentAdmin.role.replace(/_/g, ' ')}
                </p>
              </div>

              <button
                onClick={handleLogout}
                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition"
                title="Log Out of Admin Portal"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Module Content */}
        <main className="p-4 sm:p-6 flex-1 max-w-7xl w-full mx-auto">
          {activeModule === 'overview' && (
            <OverviewModule
              onNavigate={(mod) => setActiveModule(mod)}
              onExtendSubModal={(sub) => setExtendingSub(sub)}
            />
          )}
          {activeModule === 'customers' && (
            <CustomersModule
              plans={plans}
              onExtendSubModal={(sub) => setExtendingSub(sub)}
            />
          )}
          {activeModule === 'shops' && <ShopsModule />}
          {activeModule === 'subscriptions' && (
            <SubscriptionsModule
              onExtendSubModal={(sub) => setExtendingSub(sub)}
            />
          )}
          {activeModule === 'licenses' && <LicensesModule />}
          {activeModule === 'devices' && <DevicesModule />}
          {activeModule === 'plans' && (
            <PlansModule
              plans={plans}
              onRefresh={loadGlobalCache}
            />
          )}
          {activeModule === 'payments' && (
            <PaymentsModule
              plans={plans}
              customers={customers}
              onRefresh={loadGlobalCache}
            />
          )}
          {activeModule === 'coupons' && <CouponsModule />}
          {activeModule === 'admins' && <AdminsModule currentAdmin={currentAdmin} />}
          {activeModule === 'audit-logs' && <AuditLogsModule />}
          {activeModule === 'settings' && <SettingsModule />}
        </main>
      </div>

      {/* ── Global Extend Subscription Modal ──────────────────────────────── */}
      {extendingSub && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <CalendarPlus size={16} className="text-orange-500" />
                  <span>Extend Subscription</span>
                </h3>
                <p className="text-[11px] text-slate-400">{extendingSub.customerName} ({extendingSub.planName})</p>
              </div>
              <button
                onClick={() => setExtendingSub(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleExecuteExtend} className="space-y-3 text-xs">
              <div>
                <label className="label mb-1">Additional Days to Add</label>
                <input
                  type="number"
                  value={extendDays}
                  onChange={(e) => setExtendDays(e.target.value)}
                  min="1"
                  max="365"
                  className="input text-xs font-bold"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">Reason / Admin Note</label>
                <input
                  type="text"
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  placeholder="e.g. Courtesy grace extension / Bank transfer pending"
                  className="input text-xs"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setExtendingSub(null)}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={extendingLoading}
                  className="py-2.5 bg-orange-600 text-white rounded-xl font-bold"
                >
                  {extendingLoading ? 'Extending...' : `Extend +${extendDays} Days`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
