import { useState } from 'react';
import { Shield, Users } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { DataTableShell } from '../components/DataTableShell';
import { updateUserRoleAndStatus } from '../services/firestoreService';
import type { UserProfile, UserRole, UserStatus } from '../types/models';
import { formatIndianDateTime } from '../utils/formatters';

export function UserManagementPage() {
  const { userProfile, users, auditLogs, isAdmin, isManagerOrAdmin, t, pushToast } = useApp();
  const [auditPage, setAuditPage] = useState(1);
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  const handleRoleChange = async (target: UserProfile, role: UserRole) => {
    if (!userProfile || !isAdmin) return;
    setUpdatingUid(target.uid);
    try {
      await updateUserRoleAndStatus(userProfile, target.uid, {
        displayName: target.displayName,
        phone: target.phone,
        role,
        status: target.status,
        department: target.department,
      });
      pushToast({ title: `Updated ${target.displayName} to ${role}`, variant: 'success' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleStatusChange = async (target: UserProfile, status: UserStatus) => {
    if (!userProfile || !isAdmin) return;
    setUpdatingUid(target.uid);
    try {
      await updateUserRoleAndStatus(userProfile, target.uid, {
        displayName: target.displayName,
        phone: target.phone,
        role: target.role,
        status,
        department: target.department,
      });
      pushToast({ title: `User marked ${status}`, variant: 'info' });
    } catch (err) {
      pushToast({ title: 'Update failed', description: err instanceof Error ? err.message : 'Error', variant: 'error' });
    } finally {
      setUpdatingUid(null);
    }
  };

  const pagedLogs = auditLogs.slice((auditPage - 1) * 12, auditPage * 12);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Users className="w-6 h-6 text-amber-600 dark:text-amber-400" />
          {t.nav.users}
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Role-based access control (Admin, Manager, Storekeeper, Department User) and immutable operational audit trail.
        </p>
      </div>

      {/* Role Matrix Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">Admin</p>
          <p className="text-slate-500 dark:text-slate-400">
            Full system control: assign staff roles, unlock confirmed daily closing registers, configure hotel settings, and manage all inventory &amp; suppliers.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">Manager</p>
          <p className="text-slate-500 dark:text-slate-400">
            Procurement &amp; WhatsApp ordering: review Storekeeper order lists, copy requirements to WhatsApp, purchase out-of-stock items, confirm invoices, and log price hikes.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">Storekeeper</p>
          <p className="text-slate-500 dark:text-slate-400">
            Daily kitchen store operations: issue items against indents, prepare vendor order lists with quantities, record Stock In/Out, and confirm Daily Stock Register.
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-slate-100">Department User</p>
          <p className="text-slate-500 dark:text-slate-400">
            Live stock status lookup &amp; indenting: check available store stock in real time and submit grocery requirement indents for kitchen/department prep.
          </p>
        </div>
      </div>

      {/* Staff Accounts Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-600" />
            Registered Hotel Staff ({users.length})
          </h2>
          {!isAdmin && (
            <span className="text-xs text-slate-500">Only Admins can modify staff roles and status.</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="px-4 py-3 font-semibold">Staff Member</th>
                <th className="px-4 py-3 font-semibold">Email</th>
                <th className="px-4 py-3 font-semibold">Department</th>
                <th className="px-4 py-3 font-semibold">Role</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.map((u) => {
                const isSelf = u.uid === userProfile?.uid;
                return (
                  <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium">
                      {u.displayName} {isSelf && <span className="text-[10px] text-amber-600 ml-1">(You)</span>}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{u.email}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{u.department || 'Store'}</td>
                    <td className="px-4 py-2.5">
                      {isAdmin && !isSelf ? (
                        <select
                          disabled={updatingUid === u.uid}
                          value={u.role}
                          onChange={(e) => void handleRoleChange(u, e.target.value as UserRole)}
                          className="px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded capitalize"
                        >
                          <option value="admin">Admin</option>
                          <option value="manager">Manager</option>
                          <option value="storekeeper">Storekeeper</option>
                          <option value="user">Department User</option>
                        </select>
                      ) : (
                        <span className="capitalize font-medium">{u.role}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {isAdmin && !isSelf ? (
                        <select
                          disabled={updatingUid === u.uid}
                          value={u.status}
                          onChange={(e) => void handleStatusChange(u, e.target.value as UserStatus)}
                          className="px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded capitalize"
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                        </select>
                      ) : (
                        <span className={u.status === 'active' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}>
                          {u.status}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                      {formatIndianDateTime(u.createdAt)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit History */}
      {isManagerOrAdmin && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            System Audit Trail ({auditLogs.length})
          </h2>
          <DataTableShell
            isEmpty={auditLogs.length === 0}
            emptyTitle="No audit events yet"
            emptyDescription="Every inventory update, purchase confirmation, and role change is logged automatically."
            page={auditPage}
            pageSize={12}
            totalItems={auditLogs.length}
            onPageChange={setAuditPage}
          >
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-4 py-3 font-semibold">Timestamp</th>
                  <th className="px-4 py-3 font-semibold">Actor</th>
                  <th className="px-4 py-3 font-semibold">Action</th>
                  <th className="px-4 py-3 font-semibold">Target</th>
                  <th className="px-4 py-3 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {pagedLogs.map((log) => (
                  <tr key={log.logId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatIndianDateTime(log.createdAt)}
                    </td>
                    <td className="px-4 py-2.5">
                      {log.actorName} <span className="text-slate-400">({log.actorRole})</span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[11px] font-medium">{log.action}</td>
                    <td className="px-4 py-2.5 text-slate-500">
                      {log.entityType} · {log.entityId}
                    </td>
                    <td className="px-4 py-2.5">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableShell>
        </div>
      )}
    </div>
  );
}
