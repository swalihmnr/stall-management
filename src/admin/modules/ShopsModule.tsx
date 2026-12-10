import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { Store, RefreshCw, Search, Smartphone, KeyRound } from 'lucide-react';

export function ShopsModule() {
  const [shops, setShops] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const loadShops = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getShops(search);
      setShops(res.shops || []);
    } catch (err) {
      console.error('Failed to load shops:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadShops, 250);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Store size={22} className="text-orange-500" />
            <span>Registered Shops &amp; Outlets</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Multi-shop ownership directory — each shop holds its own independent subscription and license
          </p>
        </div>
        <button onClick={loadShops} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs flex items-center gap-1 self-start">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="relative">
        <Search size={15} className="absolute left-3.5 top-3 text-slate-400" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search shop name..."
          className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-xl text-xs"
        />
      </div>

      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading shops...</div>
        ) : shops.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No shops registered yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase font-bold text-[10px]">
                <tr>
                  <th className="py-3 px-4">Shop</th>
                  <th className="py-3 px-4">Owner</th>
                  <th className="py-3 px-4">Plan &amp; Status</th>
                  <th className="py-3 px-4">License Key</th>
                  <th className="py-3 px-4">Active Devices</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {shops.map(({ shop, subscription, license, activeDeviceCount }) => (
                  <tr key={shop._id}>
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                      <div>{shop.name}</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        {shop.address?.city || 'Local Stall'} • {shop.status}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold">{shop.ownerId?.name}</div>
                      <div className="text-[10px] text-slate-400">{shop.ownerId?.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold text-orange-500">{subscription?.planName || 'Free Plan'}</span>
                      <div className="text-[10px] uppercase text-slate-400">{subscription?.status}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      <span className="inline-flex items-center gap-1">
                        <KeyRound size={12} className="text-emerald-500" />
                        {license?.licenseKey || '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1 font-bold">
                        <Smartphone size={13} className="text-blue-500" />
                        {activeDeviceCount} / {license?.maxDevices || 1}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

