import { useState, useEffect } from 'react';
import { adminApi } from '../api';
import {
  ShieldCheck,
  Plus,
  RefreshCw,
  X,
  AlertTriangle,
  UserCheck,
} from 'lucide-react';
import { SaaSAdminUser } from '../../../shared/src/types';

interface Props {
  currentAdmin: SaaSAdminUser;
}

export function AdminsModule({ currentAdmin }: Props) {
  const [admins, setAdmins] = useState<SaaSAdminUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Add Admin Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('support_staff');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAdmins = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getAdmins();
      setAdmins(res.admins || []);
    } catch (err) {
      console.error('Failed to load admins:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !email || !password) {
      setError('Name, email, and password are required');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await adminApi.createAdmin({ name, email, password, role });
      setShowAddModal(false);
      setName('');
      setEmail('');
      setPassword('');
      await loadAdmins();
    } catch (err: any) {
      setError(err.message || 'Failed to add administrator');
    } finally {
      setSaving(false);
    }
  };

  const isSuperAdmin = currentAdmin.role === 'super_admin';

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck size={22} className="text-orange-500" />
            <span>Admin Users & Role Permissions (RBAC)</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Control platform administrative access with granular role permissions
          </p>
        </div>

        {isSuperAdmin && (
          <button
            onClick={() => setShowAddModal(true)}
            className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm self-start sm:self-auto"
          >
            <Plus size={15} />
            <span>Add Administrator</span>
          </button>
        )}
      </div>

      {/* Role Explanation Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { role: 'Super Admin', desc: 'Full unrestricted system & financial access', color: 'text-purple-500 border-purple-500/20 bg-purple-500/5' },
          { role: 'Admin', desc: 'Customer & subscription management', color: 'text-blue-500 border-blue-500/20 bg-blue-500/5' },
          { role: 'Finance Manager', desc: 'Payment recording, pricing & revenue', color: 'text-emerald-500 border-emerald-500/20 bg-emerald-500/5' },
          { role: 'Support Staff', desc: 'Customer support, notes & extensions', color: 'text-amber-500 border-amber-500/20 bg-amber-500/5' },
        ].map((item) => (
          <div key={item.role} className={`p-3 rounded-xl border ${item.color} text-xs space-y-1`}>
            <p className="font-bold">{item.role}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* Admins Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading administrator list...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Admin Name</th>
                  <th className="py-3 px-4">Email</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {admins.map((adm) => (
                  <tr key={adm.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                      <UserCheck size={15} className="text-orange-500" />
                      <span>{adm.name}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {adm.email}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold px-2 py-0.5 rounded text-[10px] uppercase bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                        {adm.role.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {adm.lastLoginAt ? new Date(adm.lastLoginAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold px-2 py-0.5 rounded text-[10px] uppercase bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                        {adm.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Add Admin Modal ──────────────────────────────────────────────── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100">
                Add Platform Administrator
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            {error && (
              <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl flex items-center gap-2">
                <AlertTriangle size={15} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleAddSubmit} className="space-y-3 text-xs">
              <div>
                <label className="label mb-1">Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Finance Officer"
                  className="input text-xs"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin-finance@chickenstall.com"
                  className="input text-xs"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="input text-xs"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">Role & Permissions</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="input text-xs uppercase font-bold"
                >
                  <option value="support_staff">Support Staff (Read/Notes/Extend)</option>
                  <option value="finance_manager">Finance Manager (Payments/Pricing)</option>
                  <option value="admin">Administrator (Customers/Plans)</option>
                  <option value="super_admin">Super Administrator (Full System)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="py-2.5 bg-orange-600 text-white rounded-xl font-bold"
                >
                  {saving ? 'Creating...' : 'Add Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

