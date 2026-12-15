import React, { useState, useEffect } from 'react';
import { adminApi } from '../api';
import { AppDialog } from '../../components/AppDialog';
import { ShieldAlert, Plus, RefreshCw, X, AlertTriangle, Mail, ShieldOff, ShieldCheck } from 'lucide-react';
import { SaaSAdminUser } from '../../../shared/src/types';

export function AdminsModule() {
  const [admins, setAdmins] = useState<Array<SaaSAdminUser & { verificationStatus?: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [showInviteModal, setShowInviteModal] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('support_admin');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [dialog, setDialog] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({ visible: false, title: '', message: '' });

  const loadAdmins = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getAdmins();
      setAdmins(res.admins || []);
    } catch (err: any) {
      setError(err.message || 'Requires Super Admin permissions to view administrators.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await adminApi.inviteAdmin({ name, email, role });
      setShowInviteModal(false);
      setName('');
      setEmail('');
      setRole('support_admin');
      setNotice(
        res.emailSent
          ? `Invitation email sent to ${res.admin.email}. They can now sign in via Email OTP.`
          : `Admin account created for ${res.admin.email}. They can now sign in via Email OTP.`
      );
      await loadAdmins();
    } catch (err: any) {
      setError(err.message || 'Failed to invite administrator');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAdminStatus = (adm: SaaSAdminUser) => {
    const nextStatus = adm.status === 'active' ? 'suspended' : 'active';
    setDialog({
      visible: true,
      title: `${nextStatus === 'suspended' ? 'Suspend' : 'Reactivate'} Administrator`,
      message: `${
        nextStatus === 'suspended'
          ? `Revoke active sessions and block dashboard access for ${adm.email}?`
          : `Restore admin dashboard access for ${adm.email}?`
      }`,
      onConfirm: async () => {
        setDialog((d) => ({ ...d, visible: false }));
        try {
          await adminApi.updateAdminStatus(adm.id, {
            accountStatus: nextStatus,
            reason: `Changed status to ${nextStatus}`,
          });
          setNotice(`${adm.email} status updated to ${nextStatus}.`);
          await loadAdmins();
        } catch (err: any) {
          setError(err.message || 'Failed to update admin status');
        }
      },
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldAlert size={22} className="text-orange-500" />
            <span>Admin &amp; RBAC Management</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Invite-only administrators using email OTP verification and least-privilege role-based access control.
          </p>
        </div>

        <button
          onClick={() => {
            setError(null);
            setShowInviteModal(true);
          }}
          className="px-3.5 py-2 bg-orange-600 hover:bg-orange-500 active:scale-95 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm self-start sm:self-auto"
        >
          <Plus size={15} />
          <span>Invite Admin</span>
        </button>
      </div>

      {notice && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs">
          {notice}
        </div>
      )}

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/30 text-red-400 text-xs rounded-xl flex items-center gap-2">
          <AlertTriangle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* RBAC Matrix Legend */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        {[
          {
            role: 'Super Admin',
            desc: 'Full platform control: Admins, Settings, Plans, Payments, Licenses, Audit Logs.',
          },
          {
            role: 'Admin',
            desc: 'Manage users, subscriptions, plans, payments, licenses, devices & verification.',
          },
          {
            role: 'Finance Manager',
            desc: 'Review & approve payments, adjust pricing plans, view subscriptions & logs.',
          },
          {
            role: 'Support Admin',
            desc: 'Read users/subscriptions, add notes & resend verification emails only.',
          },
        ].map((item) => (
          <div
            key={item.role}
            className="bg-white dark:bg-slate-800/70 p-3 rounded-xl border border-slate-200 dark:border-slate-700/60"
          >
            <p className="font-bold text-slate-900 dark:text-slate-100">{item.role}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</p>
          </div>
        ))}
      </div>

      {/* Admins Table */}
      <div className="bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-sm overflow-hidden">
        {loading ? (
          <div className="py-16 text-center text-slate-400 text-xs">
            <RefreshCw size={20} className="animate-spin text-orange-500 mx-auto mb-2" />
            Loading platform administrators...
          </div>
        ) : admins.length === 0 ? (
          <div className="py-16 text-center text-slate-400 text-xs">No administrator accounts loaded.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-700/60 text-slate-500 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Administrator</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Email Verification</th>
                  <th className="py-3 px-4">Last Login</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {admins.map((adm) => (
                  <tr key={adm.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-700/20 transition">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{adm.name}</div>
                      <div className="text-[11px] text-slate-400">{adm.email}</div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-bold px-2 py-0.5 rounded text-[10px] uppercase bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                        {adm.role.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          adm.verificationStatus === 'verified'
                            ? 'bg-emerald-500/10 text-emerald-500'
                            : 'bg-amber-500/10 text-amber-500'
                        }`}
                      >
                        {adm.verificationStatus || 'verified'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {adm.lastLoginAt ? new Date(adm.lastLoginAt).toLocaleString() : 'Never'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-bold px-2 py-0.5 rounded text-[10px] uppercase ${
                          adm.status === 'active'
                            ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20'
                            : 'bg-red-500/10 text-red-500 border border-red-500/20'
                        }`}
                      >
                        {adm.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleToggleAdminStatus(adm)}
                        className={`p-1.5 rounded-lg transition inline-flex items-center gap-1 text-[11px] font-bold ${
                          adm.status === 'active'
                            ? 'text-red-500 hover:bg-red-500/10'
                            : 'text-emerald-500 hover:bg-emerald-500/10'
                        }`}
                        title={adm.status === 'active' ? 'Suspend Admin' : 'Reactivate Admin'}
                      >
                        {adm.status === 'active' ? <ShieldOff size={14} /> : <ShieldCheck size={14} />}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invite Admin Modal */}
      {showInviteModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 pb-3">
              <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Mail size={16} className="text-orange-500" />
                <span>Invite Administrator</span>
              </h3>
              <button
                onClick={() => setShowInviteModal(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleInviteSubmit} className="space-y-3 text-xs">
              <div>
                <label className="label mb-1">Full Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Operations Support"
                  className="input text-xs"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">Authorized Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="support@chickenstall.com"
                  className="input text-xs"
                  required
                />
              </div>

              <div>
                <label className="label mb-1">RBAC Role</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="input text-xs font-bold"
                >
                  <option value="support_admin">Support Admin (Read + Resend OTP)</option>
                  <option value="finance_manager">Finance Manager (Payments &amp; Plans)</option>
                  <option value="admin">Admin (Users, Subscriptions &amp; Plans)</option>
                  <option value="super_admin">Super Admin (Full System Access)</option>
                </select>
              </div>

              <p className="text-[11px] text-slate-400">
                No password required: invited administrators authenticate via one-time email OTP verification.
              </p>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(false)}
                  className="py-2.5 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="py-2.5 bg-orange-600 text-white rounded-xl font-bold"
                >
                  {saving ? 'Inviting...' : 'Send Invite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AppDialog
        visible={dialog.visible}
        type="confirm"
        title={dialog.title}
        message={dialog.message}
        onConfirm={dialog.onConfirm || (() => setDialog((d) => ({ ...d, visible: false })))}
        onCancel={() => setDialog((d) => ({ ...d, visible: false }))}
      />
    </div>
  );
}
