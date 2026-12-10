import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { Smartphone, RefreshCw, PowerOff } from 'lucide-react';

export function DevicesModule() {
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDevices = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getDevices();
      setDevices(res.devices || []);
    } catch (err) {
      console.error('Failed to load devices:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDevices();
  }, []);

  const handleDeactivate = async (id: string) => {
    try {
      await adminApi.deactivateDevice(id, 'Deactivated from Admin Portal');
      await loadDevices();
    } catch (err) {
      console.error('Deactivation failed:', err);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Smartphone size={22} className="text-blue-500" />
            <span>Activated Client Devices</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Inspect active Android, iOS, and Web installations and enforce device seat limits
          </p>
        </div>
        <button onClick={loadDevices} className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs flex items-center gap-1">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading devices...</div>
        ) : devices.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No devices activated yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase font-bold text-[10px]">
                <tr>
                  <th className="py-3 px-4">Device Name / ID</th>
                  <th className="py-3 px-4">Platform</th>
                  <th className="py-3 px-4">Shop / Owner</th>
                  <th className="py-3 px-4">Last Verified</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {devices.map((d) => (
                  <tr key={d._id}>
                    <td className="py-3 px-4">
                      <div className="font-bold">{d.deviceName}</div>
                      <div className="text-[10px] font-mono text-slate-400">{d.deviceIdentifier}</div>
                    </td>
                    <td className="py-3 px-4 uppercase font-bold text-[10px]">{d.platform}</td>
                    <td className="py-3 px-4">
                      <div className="font-bold">{d.shopId?.name}</div>
                      <div className="text-[10px] text-slate-400">{d.userId?.email}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-500">{new Date(d.lastVerifiedAt).toLocaleString()}</td>
                    <td className="py-3 px-4">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${d.status === 'active' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-slate-500/10 text-slate-400'}`}>
                        {d.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {d.status === 'active' && (
                        <button
                          onClick={() => handleDeactivate(d._id)}
                          className="px-2.5 py-1 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-lg font-bold inline-flex items-center gap-1"
                        >
                          <PowerOff size={12} />
                          <span>Deactivate</span>
                        </button>
                      )}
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

