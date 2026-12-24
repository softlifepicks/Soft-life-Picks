import React, { useMemo, useState } from 'react';
import { ExternalLink, Plus, Search, Trash2 } from 'lucide-react';
import { deleteAffiliateLinkById, makeId, saveAffiliateLink } from '../../lib/cmsService';
import type { AffiliateLink, Product } from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';

interface AdminAffiliateViewProps {
  links: AffiliateLink[];
  products: Product[];
  onRefresh: () => Promise<void>;
}

const emptyLink = (): AffiliateLink => ({
  id: makeId('aff'),
  label: '',
  destinationUrl: 'https://www.amazon.com/dp/?tag=softlifepicks-20',
  productId: '',
  productName: '',
  clicks: 0,
  active: true,
});

export function AdminAffiliateView({ links, products, onRefresh }: AdminAffiliateViewProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<AffiliateLink | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<AffiliateLink | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return links;
    return links.filter(
      (l) =>
        l.label.toLowerCase().includes(q) ||
        l.destinationUrl.toLowerCase().includes(q) ||
        (l.productName || '').toLowerCase().includes(q)
    );
  }, [links, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await saveAffiliateLink(editing, isNew);
      await onRefresh();
      setNotice(isNew ? `Created affiliate link "${editing.label}".` : `Updated "${editing.label}".`);
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save affiliate link.');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (link: AffiliateLink) => {
    setError(null);
    setNotice(null);
    try {
      await saveAffiliateLink({ ...link, active: !link.active }, false);
      await onRefresh();
      setNotice(`"${link.label}" is now ${!link.active ? 'active' : 'paused'}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update affiliate link status.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDelete) return;
    const link = pendingDelete;
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      await deleteAffiliateLinkById(link);
      if (editing?.id === link.id) {
        setEditing(null);
      }
      await onRefresh();
      setPendingDelete(null);
      setNotice(`Deleted affiliate link "${link.label}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete affiliate link.');
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const totalClicks = links.reduce((sum, l) => sum + (l.clicks || 0), 0);

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">Affiliate Links</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Manage Amazon affiliate URLs, product associations, and outbound click tracking ({totalClicks} total clicks).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(emptyLink());
            setIsNew(true);
            setError(null);
            setNotice(null);
          }}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Affiliate Link</span>
        </button>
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

      {editing && (
        <form onSubmit={handleSave} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              {isNew ? 'New Affiliate Link' : 'Edit Affiliate Link'}
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 border border-[#DFD5CA] rounded-lg text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Link'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Label *</label>
              <input
                type="text"
                required
                value={editing.label}
                onChange={(e) =>
                  setEditing((prev) => (prev ? { ...prev, label: e.target.value } : prev))
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Associated Product</label>
              <select
                value={editing.productId || ''}
                onChange={(e) => {
                  const p = products.find((item) => item.id === e.target.value);
                  setEditing((prev) =>
                    prev
                      ? {
                          ...prev,
                          productId: p?.id || '',
                          productName: p?.name || '',
                        }
                      : prev
                  );
                }}
                className="w-full px-3 py-2 border border-[#DFD5CA] rounded-lg text-sm"
              >
                <option value="">None</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">Click Count</label>
              <input
                type="number"
                min="0"
                value={editing.clicks}
                onChange={(e) =>
                  setEditing((prev) =>
                    prev ? { ...prev, clicks: Math.max(0, Number(e.target.value) || 0) } : prev
                  )
                }
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Destination URL *</label>
            <input
              type="url"
              required
              value={editing.destinationUrl}
              onChange={(e) =>
                setEditing((prev) =>
                  prev ? { ...prev, destinationUrl: e.target.value } : prev
                )
              }
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[#34312F]">
            <input
              type="checkbox"
              checked={editing.active}
              onChange={(e) =>
                setEditing((prev) => (prev ? { ...prev, active: e.target.checked } : prev))
              }
            />
            <span>Active Link</span>
          </label>
        </form>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#8C715B] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search links by label, product, or URL..."
          className="w-full pl-10 pr-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-sm"
        />
      </div>

      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3.5 font-medium">Label</th>
              <th className="text-left px-4 py-3.5 font-medium">Product</th>
              <th className="text-right px-4 py-3.5 font-medium">Clicks</th>
              <th className="text-left px-4 py-3.5 font-medium">Status</th>
              <th className="text-right px-5 py-3.5 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {filtered.map((link) => (
              <tr key={link.id} className="hover:bg-[#FAF7F4]/60">
                <td className="px-5 py-3">
                  <p className="font-medium text-[#34312F]">{link.label}</p>
                  <a
                    href={link.destinationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-[#8C715B] hover:underline truncate max-w-xs"
                  >
                    <span className="truncate">{link.destinationUrl}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </td>
                <td className="px-4 py-3 text-xs text-[#5E5751]">{link.productName || '—'}</td>
                <td className="px-4 py-3 text-right text-sm font-medium tabular-nums text-[#34312F]">
                  {link.clicks}
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className={link.active ? 'text-emerald-800 font-medium' : 'text-[#7B736C]'}>
                    {link.active ? 'Active' : 'Paused'}
                  </span>
                </td>
                <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => handleQuickToggle(link)}
                    className="text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
                  >
                    {link.active ? 'Pause' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing({ ...link });
                      setIsNew(false);
                      setError(null);
                      setNotice(null);
                    }}
                    className="text-xs font-medium text-[#34312F] hover:underline cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDelete(link)}
                    aria-label={`Delete ${link.label}`}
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
                  No affiliate links match your search.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete affiliate link?"
        description={`Remove "${pendingDelete?.label || ''}"? This cannot be undone.`}
        confirmLabel="Delete link"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
