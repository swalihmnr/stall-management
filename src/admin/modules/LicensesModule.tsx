import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { KeyRound, RefreshCw, Ban, RotateCcw, Search } from 'lucide-react';
import { AppDialog, DialogType } from '../../components/AppDialog';
import { PaginationBar } from '../components/PaginationBar';

export function LicensesModule() {
  const [licenses, setLicenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });

  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [dialog, setDialog] = useState<{ visible: boolean; type?: DialogType; title: string; message: string }>({
    visible: false,
    title: '',
    message: '',
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadLicenses = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getLicenses({
        page,
        limit,
        search: debouncedSearch,
        status: statusFilter,
      });
      setLicenses(res.licenses || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      console.error('Failed to load licenses:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLicenses();
  }, [page, limit, debouncedSearch, statusFilter]);

  const handleRevoke = async () => {
    if (!revokeTarget || revokeReason.trim().length < 5) return;
    try {
      await adminApi.revokeLicense(revokeTarget.id, revokeReason.trim());
      setRevokeTarget(null);
      setRevokeReason('');
      await loadLicenses();
      setDialog({
        visible: true,
        type: 'success',
        title: 'License Revoked',
        message: 'Offline devices revert to Free tier on next check.',
      });
    } catch (err: any) {
      setDialog({ visible: true, type: 'error', title: 'Revoke Failed', message: err.message });
    }
  };

  const handleReinstate = async (licenseId: string) => {
    try {
      await adminApi.reinstateLicense(licenseId);
      await loadLicenses();
    } catch (err: any) {
      setDialog({ visible: true, type: 'error', title: 'Reinstate Failed', message: err.message });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <KeyRound size={22} className="text-emerald-500" />
            <span>Cryptographic Licenses (RS256)</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage asymmetric RSA-2048 signed shop licenses, expiry dates, and revocation controls
          </p>
        </div>
        <button
          onClick={loadLicenses}
          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs flex items-center gap-1 self-start sm:self-auto"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 text-xs">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3.5 top-2.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by license key, email, shop, or plan..."
            className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="expired">Expired</option>
          <option value="suspended">Suspended</option>
          <option value="revoked">Revoked</option>
        </select>
      </div>

      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">Loading licenses...</div>
        ) : licenses.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No licenses matching filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 uppercase font-bold text-[10px]">
                <tr>
                  <th className="py-3 px-4">License Key</th>
                  <th className="py-3 px-4">Shop / Owner</th>
                  <th className="py-3 px-4">Plan &amp; Limit</th>
                  <th className="py-3 px-4">Expires At</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {licenses.map((lic) => (
                  <tr key={lic.id}>
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                      {lic.licenseKey}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold">{lic.shopName || 'Shop'}</div>
                      <div className="text-[10px] text-slate-400">{lic.customerEmail || '—'}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold">{lic.planName || lic.planSlug}</span>
                      <div className="text-[10px] text-slate-400">{lic.maxDevices} device(s)</div>
                    </td>
                    <td className="py-3 px-4 text-slate-500">
                      {new Date(lic.expiresAt).getFullYear() > 2050
                        ? 'Perpetual (Free)'
                        : new Date(lic.expiresAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          lic.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-red-500/10 text-red-500'
                        }`}
                      >
                        {lic.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {lic.status !== 'revoked' ? (
                        <button
                          onClick={() => setRevokeTarget(lic)}
                          className="px-2.5 py-1 bg-red-600/10 text-red-500 hover:bg-red-600/20 rounded-lg font-bold inline-flex items-center gap-1"
                        >
                          <Ban size={12} />
                          <span>Revoke</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => handleReinstate(lic.id)}
                          className="px-2.5 py-1 bg-emerald-600/10 text-emerald-500 hover:bg-emerald-600/20 rounded-lg font-bold inline-flex items-center gap-1"
                        >
                          <RotateCcw size={12} />
                          <span>Reinstate</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={pagination.page}
          limit={limit}
          total={pagination.total}
          totalPages={pagination.totalPages}
          onPageChange={setPage}
          onLimitChange={(next) => {
            setLimit(next);
            setPage(1);
          }}
        />
      </div>

      {revokeTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-3 border border-slate-700">
            <h3 className="font-bold text-sm">Revoke License {revokeTarget.licenseKey}</h3>
            <textarea
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="Enter mandatory revocation reason (min 5 chars)..."
              className="input text-xs"
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setRevokeTarget(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleRevoke}
                disabled={revokeReason.trim().length < 5}
                className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold disabled:opacity-50"
              >
                Confirm Revoke
              </button>
            </div>
          </div>
        </div>
      )}

      <AppDialog
        visible={dialog.visible}
        type={dialog.type}
        title={dialog.title}
        message={dialog.message}
        confirmLabel="OK"
        onConfirm={() => setDialog((p) => ({ ...p, visible: false }))}
      />
    </div>
  );
}
