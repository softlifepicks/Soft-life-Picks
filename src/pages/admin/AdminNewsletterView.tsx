import React, { useState } from 'react';
import { Download, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  createSubscriberByAdmin,
  deleteSubscriberById,
  updateSubscriberByAdmin,
  updateSubscriberStatus,
} from '../../lib/cmsService';
import type { Subscriber } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminNewsletterViewProps {
  subscribers: Subscriber[];
  onRefresh: () => Promise<void>;
}

export function AdminNewsletterView({ subscribers, onRefresh }: AdminNewsletterViewProps) {
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newSource, setNewSource] = useState('admin');
  const [newStatus, setNewStatus] = useState<'subscribed' | 'unsubscribed'>('subscribed');
  const [saving, setSaving] = useState(false);

  const [editing, setEditing] = useState<Subscriber | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Subscriber | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = subscribers.filter(
    (s) =>
      s.email.toLowerCase().includes(search.trim().toLowerCase()) ||
      s.source.toLowerCase().includes(search.trim().toLowerCase())
  );

  const handleExportCsv = () => {
    const header = 'email,status,source,consentGiven,consentTimestamp\n';
    const rows = filtered
      .map(
        (s) =>
          `"${s.email.replace(/"/g, '""')}","${s.status}","${s.source}","${
            s.consentGiven ? 'yes' : 'legacy'
          }","${s.consentTimestamp || ''}"`
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `softlifepicks-subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddSubscriber = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await createSubscriberByAdmin({
        email: newEmail,
        source: newSource,
        status: newStatus,
      });
      setNotice(`Added subscriber "${newEmail.trim().toLowerCase()}".`);
      setNewEmail('');
      setNewSource('admin');
      setNewStatus('subscribed');
      setShowAdd(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add subscriber.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await updateSubscriberByAdmin(editing.id, {
        email: editing.email,
        source: editing.source,
        status: editing.status,
      });
      setNotice(`Updated subscriber "${editing.email}".`);
      setEditing(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscriber.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (s: Subscriber) => {
    setError(null);
    setNotice(null);
    const next = s.status === 'subscribed' ? 'unsubscribed' : 'subscribed';
    try {
      await updateSubscriberStatus(s.id, next);
      await onRefresh();
      setNotice(`${s.email} marked as ${next}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscriber status.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const s = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteSubscriberById(s.id);
      if (editing?.id === s.id) {
        setEditing(null);
      }
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Removed subscriber ${s.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete subscriber.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Newsletter</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Add, edit, search, and export weekly email subscribers ({subscribers.length} total).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setShowAdd((v) => !v);
              setError(null);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-white border border-[#DFD5CA] text-[#34312F] text-sm font-medium rounded-lg hover:bg-[#FAF7F4] whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Subscriber</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>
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

      {showAdd && (
        <form onSubmit={handleAddSubscriber} className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold text-[#34312F]">Add Subscriber</h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="reader@example.com"
              className="sm:col-span-2 px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
            <input
              type="text"
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              placeholder="Source (e.g. admin)"
              className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
            <select
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as 'subscribed' | 'unsubscribed')}
              className="px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            >
              <option value="subscribed">Subscribed</option>
              <option value="unsubscribed">Unsubscribed</option>
            </select>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Subscriber'}
            </button>
          </div>
        </form>
      )}

      {editing && (
        <form onSubmit={handleSaveEdit} className="bg-white border border-[#EAE1D8] rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-semibold text-[#34312F]">Edit Subscriber</h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="email"
              required
              value={editing.email}
              onChange={(e) =>
                setEditing((prev) => (prev ? { ...prev, email: e.target.value } : prev))
              }
              className="sm:col-span-2 px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
            <input
              type="text"
              value={editing.source}
              onChange={(e) =>
                setEditing((prev) => (prev ? { ...prev, source: e.target.value } : prev))
              }
              className="px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
            <select
              value={editing.status}
              onChange={(e) =>
                setEditing((prev) =>
                  prev
                    ? { ...prev, status: e.target.value as 'subscribed' | 'unsubscribed' }
                    : prev
                )
              }
              className="px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            >
              <option value="subscribed">Subscribed</option>
              <option value="unsubscribed">Unsubscribed</option>
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Update Subscriber'}
            </button>
          </div>
        </form>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search subscriber email or source..."
          className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
        />
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3.5 font-medium">Email</th>
              <th className="text-left px-4 py-3.5 font-medium">Source</th>
              <th className="text-left px-4 py-3.5 font-medium">Consent</th>
              <th className="text-left px-4 py-3.5 font-medium">Status</th>
              <th className="text-right px-5 py-3.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {filtered.map((s) => (
              <tr key={s.id} className="hover:bg-[#FAF7F4]/60">
                <td className="px-5 py-3 font-medium text-[#34312F]">{s.email}</td>
                <td className="px-4 py-3 text-xs text-[#7B736C]">{s.source}</td>
                <td className="px-4 py-3 text-xs text-[#6B645E]">
                  {s.consentGiven ? (
                    <span title={s.consentText || 'Explicit editorial consent recorded'}>
                      Consented{s.consentTimestamp ? ` · ${s.consentTimestamp.slice(0, 10)}` : ''}
                    </span>
                  ) : (
                    <span className="text-[#9A9088]">Admin / Legacy</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className={s.status === 'subscribed' ? 'text-emerald-800 font-medium' : 'text-[#7B736C]'}>
                    {s.status}
                  </span>
                </td>
                <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setEditing({ ...s })}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggle(s)}
                    className="text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
                  >
                    {s.status === 'subscribed' ? 'Unsubscribe' : 'Reactivate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(s)}
                    aria-label={`Delete ${s.email}`}
                    className="text-xs text-red-700 hover:underline inline-flex items-center cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-sm text-[#7B736C]">
                  No newsletter subscribers match your search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Remove subscriber?"
        description={`Remove "${pendingDelete?.email || ''}" from the newsletter list?`}
        confirmLabel="Remove"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
