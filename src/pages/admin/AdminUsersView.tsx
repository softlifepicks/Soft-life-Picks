import React, { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  deleteCmsUserById,
  deleteRoleAssignment,
  saveRoleAssignment,
  updateCmsUserProfile,
  updateCmsUserRole,
} from '../../lib/cmsService';
import type { CmsUser, RoleAssignment, UserRole, UserStatus } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminUsersViewProps {
  users: CmsUser[];
  assignments: RoleAssignment[];
  currentUserId: string;
  onRefresh: () => Promise<void>;
}

export function AdminUsersView({
  users,
  assignments,
  currentUserId,
  onRefresh,
}: AdminUsersViewProps) {
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<UserRole>('editor');
  const [saving, setSaving] = useState(false);

  const [editingUser, setEditingUser] = useState<CmsUser | null>(null);
  const [savingUser, setSavingUser] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<
    | { type: 'user'; user: CmsUser }
    | { type: 'invite'; emailKey: string }
    | null
  >(null);
  const [deleting, setDeleting] = useState(false);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !displayName.trim()) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await saveRoleAssignment({
        email: normalizedEmail,
        displayName: displayName.trim(),
        role,
        status: 'active',
      });
      setNotice(`Saved role assignment for ${normalizedEmail}.`);
      setEmail('');
      setDisplayName('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save team authorization.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (user: CmsUser, nextRole: UserRole, nextStatus: UserStatus) => {
    setError(null);
    setNotice(null);
    try {
      await updateCmsUserRole(user, nextRole, nextStatus);
      await onRefresh();
      setNotice(`Updated ${user.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user role.');
    }
  };

  const handleSaveUserEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError(null);
    setNotice(null);
    setSavingUser(true);
    try {
      await updateCmsUserProfile(editingUser, {
        displayName: editingUser.displayName,
        bio: editingUser.bio,
        avatarUrl: editingUser.avatarUrl,
        role: editingUser.role,
        status: editingUser.status,
      });
      setNotice(`Updated profile for ${editingUser.email}.`);
      setEditingUser(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user profile.');
    } finally {
      setSavingUser(false);
    }
  };

  const executePendingAction = async () => {
    if (!pendingAction) return;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      if (pendingAction.type === 'user') {
        const user = pendingAction.user;
        await deleteCmsUserById(user);
        if (editingUser?.uid === user.uid) {
          setEditingUser(null);
        }
        await onRefresh();
        setNotice(`Removed user account ${user.email}.`);
      } else {
        const emailKey = pendingAction.emailKey;
        await deleteRoleAssignment(emailKey);
        await onRefresh();
        setNotice(`Removed pre-authorized email ${emailKey}.`);
      }
      setPendingAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete removal.');
      setPendingAction(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8 max-w-5xl">
      <div>
        <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Users & Roles</h1>
        <p className="text-sm text-[#6B645E] mt-1">
          Super Admins have full control; Editors manage articles, products, categories, and media; Authors create and edit their own articles.
        </p>
      </div>

      {error && (
        <div className="p-3.5 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* Invite / Assign Role */}
      <form onSubmit={handleInvite} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <h2 className="font-serif text-xl font-semibold text-[#34312F]">Authorize Editorial Team Member</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Full name"
            className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
          >
            <option value="super_admin">Super Admin</option>
            <option value="editor">Editor</option>
            <option value="author">Author</option>
          </select>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Saving...' : 'Authorize Email'}</span>
          </button>
        </div>
      </form>

      {/* Edit Active User Modal / Panel */}
      {editingUser && (
        <form onSubmit={handleSaveUserEdit} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Edit Account: {editingUser.email}
            </h2>
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Display Name</label>
              <input
                type="text"
                required
                value={editingUser.displayName}
                onChange={(e) =>
                  setEditingUser((prev) =>
                    prev ? { ...prev, displayName: e.target.value } : prev
                  )
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Role</label>
              <select
                disabled={editingUser.uid === currentUserId}
                value={editingUser.role}
                onChange={(e) =>
                  setEditingUser((prev) =>
                    prev ? { ...prev, role: e.target.value as UserRole } : prev
                  )
                }
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm disabled:opacity-60"
              >
                <option value="super_admin">Super Admin</option>
                <option value="editor">Editor</option>
                <option value="author">Author</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Status</label>
              <select
                disabled={editingUser.uid === currentUserId}
                value={editingUser.status}
                onChange={(e) =>
                  setEditingUser((prev) =>
                    prev ? { ...prev, status: e.target.value as UserStatus } : prev
                  )
                }
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm disabled:opacity-60"
              >
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Author Avatar URL (optional)</label>
              <input
                type="text"
                value={editingUser.avatarUrl || ''}
                onChange={(e) =>
                  setEditingUser((prev) => (prev ? { ...prev, avatarUrl: e.target.value } : prev))
                }
                placeholder="/uploads/... or https://..."
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Author Bio (optional)</label>
              <textarea
                rows={2}
                value={editingUser.bio || ''}
                onChange={(e) =>
                  setEditingUser((prev) => (prev ? { ...prev, bio: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingUser(null)}
              className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingUser}
              className="px-5 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {savingUser ? 'Saving...' : 'Save Account'}
            </button>
          </div>
        </form>
      )}

      {/* Active CMS Users */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <div className="px-6 py-4 border-b border-[#EFE8E1]">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">Active Team Accounts</h2>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3 font-medium">Name</th>
              <th className="text-left px-4 py-3 font-medium">Email</th>
              <th className="text-left px-4 py-3 font-medium">Role</th>
              <th className="text-left px-4 py-3 font-medium">Status</th>
              <th className="text-right px-5 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {users.map((u) => {
              const isSelf = u.uid === currentUserId;
              return (
                <tr key={u.uid} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-5 py-3 font-medium text-[#34312F]">
                    {u.displayName} {isSelf ? <span className="text-xs text-[#8C715B]">(You)</span> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#5E5751]">{u.email}</td>
                  <td className="px-4 py-3">
                    <select
                      disabled={isSelf}
                      value={u.role}
                      onChange={(e) => handleRoleChange(u, e.target.value as UserRole, u.status)}
                      className="px-2.5 py-1 border border-[#DFD5CA] rounded text-xs disabled:opacity-60"
                    >
                      <option value="super_admin">Super Admin</option>
                      <option value="editor">Editor</option>
                      <option value="author">Author</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      disabled={isSelf}
                      value={u.status}
                      onChange={(e) => handleRoleChange(u, u.role, e.target.value as UserStatus)}
                      className="px-2.5 py-1 border border-[#DFD5CA] rounded text-xs disabled:opacity-60"
                    >
                      <option value="active">Active</option>
                      <option value="disabled">Disabled</option>
                    </select>
                  </td>
                  <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUser({ ...u });
                        setError(null);
                        setNotice(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => setPendingAction({ type: 'user', user: u })}
                        aria-label={`Delete ${u.email}`}
                        className="text-red-700 hover:underline inline-flex items-center text-xs cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Role Assignments / Invitations */}
      {assignments.length > 0 && (
        <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
          <div className="px-6 py-4 border-b border-[#EFE8E1]">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Pre-Authorized Emails</h2>
          </div>
          <table className="w-full text-sm">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-5 py-3 font-medium">Name</th>
                <th className="text-left px-4 py-3 font-medium">Email</th>
                <th className="text-left px-4 py-3 font-medium">Assigned Role</th>
                <th className="text-right px-5 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {assignments.map((a) => (
                <tr key={a.email} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-5 py-3 font-medium text-[#34312F]">{a.displayName}</td>
                  <td className="px-4 py-3 text-xs text-[#5E5751]">{a.email}</td>
                  <td className="px-4 py-3 text-xs text-[#8C715B]">{a.role}</td>
                  <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEmail(a.email);
                        setDisplayName(a.displayName);
                        setRole(a.role);
                      }}
                      className="text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingAction({ type: 'invite', emailKey: a.email })}
                      aria-label={`Remove ${a.email}`}
                      className="text-red-700 hover:underline inline-flex items-center text-xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.type === 'user' ? 'Remove team account?' : 'Remove authorization?'}
        description={
          pendingAction?.type === 'user'
            ? `Remove user account "${pendingAction.user.displayName}" (${pendingAction.user.email})?`
            : `Remove pre-authorized email "${pendingAction?.emailKey || ''}"?`
        }
        confirmLabel="Remove"
        busy={deleting}
        onConfirm={executePendingAction}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
