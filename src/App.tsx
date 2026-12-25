import { useState, useEffect } from "react";
import { useStore } from "./hooks/useStore";
import { useTheme } from "./hooks/useTheme";
import { BottomNav } from "./components/BottomNav";
import { DailySalesBriefingModal } from "./components/DailySalesBriefingModal";
import { Dashboard } from "./pages/Dashboard";
import { Sales } from "./pages/Sales";
import { Expenses } from "./pages/Expenses";
import { Stock } from "./pages/Stock";
import { Reports } from "./pages/Reports";
import { DataManagement } from "./pages/DataManagement";
import { Subscription } from "./pages/Subscription";
import { AdminApp } from "./admin/AdminApp";
import { FirstLaunchAuth } from "./components/FirstLaunchAuth";
import {
  LS_ACCESS_TOKEN_KEY,
  LS_ACCOUNT_BLOCKED_KEY,
  notifySessionBlocked,
  subscribeSessionBlocked,
  syncCustomerSessionAndLicense,
} from "./services/subscriptionApi";
import { maybeRunWebAutoEmailBackup } from "./utils/autoEmailBackup";
import type { Tab } from "./types";
import { Sun, Moon, Wifi, WifiOff, Download, Smartphone, X, Share2, Plus, Home, ShieldAlert } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const VALID_TABS: Tab[] = ["dashboard", "sales", "expenses", "stock", "reports", "data", "subscription"];

function App() {
  const [isAdminMode, setIsAdminMode] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return (
        window.location.pathname.startsWith('/admin') ||
        window.location.search.includes('admin') ||
        window.location.hash === '#admin'
      );
    }
    return false;
  });

  // Remember and restore the user's active page across page refreshes (e.g. Sales)
  const [activeTab, setActiveTabState] = useState<Tab>(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("chicken_stall_active_tab") as Tab;
      if (VALID_TABS.includes(saved)) {
        return saved;
      }
    }
    return "dashboard";
  });

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [openBriefingManual, setOpenBriefingManual] = useState(false);

  // iOS-specific install prompt state
  const [showIOSInstall, setShowIOSInstall] = useState(false);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  const store = useStore();
  const { theme, toggleTheme } = useTheme();

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return Boolean(localStorage.getItem(LS_ACCESS_TOKEN_KEY));
    } catch {
      return false;
    }
  });
  const [blockedReason, setBlockedReason] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return localStorage.getItem(LS_ACCOUNT_BLOCKED_KEY);
    } catch {
      return null;
    }
  });
  const [licenseAlert, setLicenseAlert] = useState<string | null>(null);

  // Persist current tab to localStorage so refresh keeps user on the same page
  const setActiveTab = (tab: Tab) => {
    setActiveTabState(tab);
    if (typeof window !== "undefined") {
      localStorage.setItem("chicken_stall_active_tab", tab);
    }
  };

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowInstallBanner(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  // iOS install prompt: show once per session if not already installed and not dismissed
  useEffect(() => {
    const ua = navigator.userAgent;
    const isIOS =
      /iPhone|iPad|iPod/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isInStandaloneMode =
      ('standalone' in window.navigator && (window.navigator as any).standalone === true) ||
      window.matchMedia('(display-mode: standalone)').matches;
    const dismissed = localStorage.getItem('ios_install_banner_dismissed_v1');
    if (isIOS && !isInStandaloneMode && !dismissed) {
      // Delay slightly so app loads first
      const t = setTimeout(() => setShowIOSInstall(true), 2500);
      return () => clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeSessionBlocked((reason) => {
      if (reason) {
        setBlockedReason(reason);
        setIsAuthenticated(false);
      } else {
        setBlockedReason(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !store.isOnline) return;
    const runSync = async () => {
      const res = await syncCustomerSessionAndLicense();
      const st = res.entitlement?.status;
      if (st === 'suspended' || st === 'revoked') {
        setLicenseAlert(
          st === 'revoked'
            ? 'Your shop license was revoked by administration. Paid features are locked.'
            : 'Your shop subscription is currently suspended by administration.'
        );
      } else {
        setLicenseAlert(null);
      }
    };
    runSync().catch(() => {});
    const onFocus = () => runSync().catch(() => {});
    window.addEventListener('focus', onFocus);
    const interval = setInterval(() => runSync().catch(() => {}), 45000);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(interval);
    };
  }, [isAuthenticated, store.isOnline, activeTab]);

  useEffect(() => {
    if (!store.isInitialized || !isAuthenticated || !store.isOnline) return;
    const check = () => {
      maybeRunWebAutoEmailBackup({
        isAuthenticated,
        isOnline: store.isOnline,
        sales: store.sales,
        expenses: store.expenses,
        stock: store.stock,
        shopName: store.shopName,
        shopLogo: store.shopLogo,
      }).catch(() => {});
    };
    check();
    const timer = setInterval(check, 60000);
    return () => clearInterval(timer);
  }, [
    store.isInitialized,
    isAuthenticated,
    store.isOnline,
    store.sales,
    store.expenses,
    store.stock,
    store.shopName,
    store.shopLogo,
  ]);

  const dismissIOSBanner = () => {
    setShowIOSInstall(false);
    setShowIOSInstructions(false);
    localStorage.setItem('ios_install_banner_dismissed_v1', '1');
  };

  const handleInstallClick = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setShowInstallBanner(false);
    }
    setDeferredPrompt(null);
  };

  const renderPage = () => {
    switch (activeTab) {
      case "dashboard": return <Dashboard store={store} onNavigate={setActiveTab} onOpenBriefing={() => setOpenBriefingManual(true)} />;
      case "sales": return <Sales store={store} />;
      case "expenses": return <Expenses store={store} />;
      case "stock": return <Stock store={store} />;
      case "reports": return <Reports store={store} />;
      case "data": return <DataManagement store={store} onNavigate={setActiveTab} />;
      case "subscription": return <Subscription onSignedOut={() => setIsAuthenticated(false)} />;
      default: return <Dashboard store={store} onNavigate={setActiveTab} onOpenBriefing={() => setOpenBriefingManual(true)} />;
    }
  };

  if (isAdminMode) {
    return (
      <div className={theme === 'dark' ? 'dark' : ''}>
        <AdminApp
          onBackToApp={() => {
            setIsAdminMode(false);
            if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
              window.history.pushState(null, '', '/');
            }
          }}
        />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <FirstLaunchAuth
        theme={theme}
        blockedMessage={blockedReason}
        onComplete={async (shopNameFromAccount) => {
          notifySessionBlocked(null);
          setBlockedReason(null);
          if (shopNameFromAccount && (!store.shopName || store.shopName === 'Chicken Stall')) {
            await store.updateShopProfile(shopNameFromAccount, store.shopLogo || '🐓');
          }
          setIsAuthenticated(true);
        }}
      />
    );
  }

  return (
    <div className={`min-h-screen ${theme === 'dark' ? 'dark bg-slate-950 text-slate-100' : 'light bg-slate-50 text-slate-900'} flex flex-col transition-colors duration-200`}>
      {/* 1. Daily Sales Briefing Popup (Shows on opening every day) */}
      <DailySalesBriefingModal
        store={store}
        onNavigate={setActiveTab}
        isOpenManual={openBriefingManual}
        onCloseManual={() => setOpenBriefingManual(false)}
      />

      {/* 2. Header with Stall Logo, Name, Theme Toggle & Status */}
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 py-3 safe-pt shadow-sm transition-colors">
        <div className="max-w-md mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-2xl p-1 bg-orange-100 dark:bg-orange-500/20 rounded-xl border border-orange-300 dark:border-orange-500/30 flex items-center justify-center">
              {store.shopLogo || "🐓"}
            </span>
            <div>
              <h1 className="text-base font-bold text-slate-900 dark:text-slate-100 leading-tight">
                {store.shopName || "Chicken Stall"}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                Shop Manager
              </p>
            </div>
          </div>

          {/* Right Controls: Theme Toggle & Connectivity Status */}
          <div className="flex items-center gap-2">
            {/* Dark / Light Mode Toggle Button */}
            <button
              onClick={toggleTheme}
              aria-label="Toggle Dark and Light Mode"
              className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center active:scale-90 transition-transform shadow-sm"
              title={theme === 'dark' ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {theme === 'dark' ? <Sun size={16} className="text-amber-400" /> : <Moon size={16} className="text-slate-700" />}
            </button>

            {/* Online/Offline Status Indicator */}
            <div
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors ${
                store.isOnline
                  ? "bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-500/40 text-amber-700 dark:text-amber-300"
              }`}
            >
              {store.isOnline ? (
                <>
                  <Wifi size={13} className="text-emerald-600 dark:text-emerald-400" />
                  <span>Online</span>
                </>
              ) : (
                <>
                  <WifiOff size={13} className="text-amber-600 dark:text-amber-400" />
                  <span>Offline</span>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Admin License Suspension / Revocation Banner */}
      {licenseAlert && (
        <div className="bg-red-600 text-white px-4 py-2 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert size={15} className="shrink-0" />
            <span>{licenseAlert}</span>
          </div>
          <button
            onClick={() => setActiveTab('subscription')}
            className="bg-white/20 hover:bg-white/30 px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0"
          >
            View
          </button>
        </div>
      )}

      {/* Android/Desktop PWA Install Banner */}
      {showInstallBanner && (
        <div className="bg-gradient-to-r from-orange-600 to-amber-600 text-white px-4 py-2 text-xs flex items-center justify-between shadow-md">
          <div className="flex items-center gap-2">
            <Download size={15} />
            <span className="font-medium">Install app on your phone for offline use</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleInstallClick}
              className="bg-white text-slate-900 font-bold px-2.5 py-1 rounded-md text-[11px] shadow-sm active:scale-95"
            >
              Install
            </button>
            <button
              onClick={() => setShowInstallBanner(false)}
              className="text-white/80 hover:text-white px-1.5 py-1 text-sm"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      {/* iOS Install Banner */}
      {showIOSInstall && (
        <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-2.5 shadow-lg">
          <div className="max-w-md mx-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone size={15} className="shrink-0" />
                <span className="text-xs font-semibold">Install on iPhone / iPad</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  id="ios-install-how-btn"
                  onClick={() => setShowIOSInstructions(prev => !prev)}
                  className="bg-white/20 hover:bg-white/30 text-white font-bold px-2.5 py-1 rounded-md text-[11px] active:scale-95 transition"
                >
                  {showIOSInstructions ? 'Hide Steps' : 'How?'}
                </button>
                <button
                  id="ios-install-dismiss-btn"
                  onClick={dismissIOSBanner}
                  className="text-white/70 hover:text-white p-1 active:scale-90 transition"
                  aria-label="Dismiss iOS install prompt"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {showIOSInstructions && (
              <div className="mt-3 bg-white/10 backdrop-blur-sm rounded-xl p-3 space-y-2.5">
                <p className="text-[11px] text-white/80 font-medium">Follow these steps to install the app on your home screen:</p>
                <div className="space-y-2">
                  {[
                    { icon: <Share2 size={14} />, step: '1', text: 'Tap the Share button at the bottom of Safari (the box with an arrow)' },
                    { icon: <Plus size={14} />, step: '2', text: 'Scroll down and tap "Add to Home Screen"' },
                    { icon: <Home size={14} />, step: '3', text: 'Tap "Add" — the app icon will appear on your home screen' },
                  ].map(({ icon, step, text }) => (
                    <div key={step} className="flex items-start gap-2.5">
                      <div className="shrink-0 w-6 h-6 rounded-full bg-white/20 flex items-center justify-center text-white">
                        {icon}
                      </div>
                      <p className="text-[11px] text-white leading-snug pt-0.5">{text}</p>
                    </div>
                  ))}
                </div>
                <div className="pt-1 flex items-center gap-1.5 text-[10px] text-white/60">
                  <span>✓</span>
                  <span>Works offline · No App Store needed · Saves to home screen like a native app</span>
                </div>
                <button
                  onClick={dismissIOSBanner}
                  className="w-full bg-white/20 hover:bg-white/30 text-white text-xs font-bold py-2 rounded-lg active:scale-95 transition mt-1"
                >
                  Got it — Don't show again
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-md mx-auto w-full px-4 pt-4 pb-[calc(6rem+env(safe-area-inset-bottom))] flex-1">
        {renderPage()}
      </main>

      {/* Bottom Navigation */}
      <BottomNav activeTab={activeTab} onChange={setActiveTab} />
    </div>
  );
}

export default App;
