import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { RefreshCw, Activity } from 'lucide-react';
import { SaaSAuditLog } from '../../../shared/src/types';
import { PaginationBar } from '../components/PaginationBar';

export function AuditLogsModule() {
  const [logs, setLogs] = useState<SaaSAuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');
  const [debouncedAction, setDebouncedAction] = useState('');
  const [targetFilter, setTargetFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState<10 | 25 | 50 | 100>(25);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedAction(actionFilter);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [actionFilter]);

  const loadLogs = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAuditLogs(debouncedAction, targetFilter, page, limit);
      setLogs(res.logs || []);
      if (res.pagination) setPagination(res.pagination);
    } catch (err) {
      console.error('Failed to load audit logs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs();
  }, [debouncedAction, targetFilter, page, limit]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Activity size={22} className="text-blue-500" />
            <span>Administrative Audit Trail</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Immutable log of all administrative actions, financial approvals, and plan changes
          </p>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Filter by action..."
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="input text-xs py-1.5 px-3 max-w-xs"
          />
          <button
            onClick={loadLogs}
            className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-600 shadow-sm"
            title="Refresh logs"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Target Filter Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { label: 'All Targets', value: '' },
          { label: 'Users', value: 'user' },
          { label: 'Subscriptions', value: 'subscription' },
          { label: 'Plans', value: 'plan' },
          { label: 'Payments', value: 'payment' },
          { label: 'Licenses', value: 'license' },
          { label: 'Devices', value: 'device' },
          { label: 'Coupons', value: 'coupon' },
          { label: 'Admins', value: 'admin' },
        ].map((item) => (
          <button
            key={item.label}
            onClick={() => {
              setTargetFilter(item.value);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
              targetFilter === item.value
                ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700/60 hover:border-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-blue-500 mx-auto mb-2" />
            Loading audit events...
          </div>
        ) : logs.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            No audit records logged yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20">
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100">
                      {log.action}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{log.adminName}</div>
                      <div className="text-[10px] uppercase font-semibold text-slate-400">{log.adminRole}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {log.targetLabel || log.targetId}
                      </span>
                      <span className="text-[10px] text-slate-400 block uppercase font-mono">
                        {log.targetType}
                      </span>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      {log.details ? (
                        <div
                          className="font-mono text-[11px] text-slate-600 dark:text-slate-300 truncate"
                          title={JSON.stringify(log.details, null, 2)}
                        >
                          {JSON.stringify(log.details)}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      {log.ipAddress || '127.0.0.1'}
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
    </div>
  );
}
