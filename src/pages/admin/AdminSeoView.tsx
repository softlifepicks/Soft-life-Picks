import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  deleteRedirectRuleById,
  fetchRedirects,
  makeId,
  saveRedirectRule,
  saveSiteSetting,
} from '../../lib/cmsService';
import type {
  Article,
  Category,
  GlobalSettingsData,
  Product,
  PublicAuthor,
  RedirectRule,
} from '../../types/cms';
import { ConfirmDialog } from '../../components/admin/ConfirmDialog';
import { SeoHealthAuditCard } from '../../components/admin/SeoHealthAuditCard';
import { SitemapViewerCard } from '../../components/admin/SitemapViewerCard';

interface AdminSeoViewProps {
  globalSettings: GlobalSettingsData;
  articles: Article[];
  categories?: Category[];
  products?: Product[];
  authors?: PublicAuthor[];
  canEditGlobal: boolean;
  onEditArticle: (articleId?: string) => void;
  onRefresh: () => Promise<void>;
}

export function AdminSeoView({
  globalSettings,
  articles,
  categories = [],
  products = [],
  authors = [],
  canEditGlobal,
  onEditArticle,
  onRefresh,
}: AdminSeoViewProps) {
  const [form, setForm] = useState<GlobalSettingsData>(globalSettings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Redirect Manager state
  const [redirects, setRedirects] = useState<RedirectRule[]>([]);
  const [editingRule, setEditingRule] = useState<RedirectRule | null>(null);
  const [isNewRule, setIsNewRule] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [ruleNotice, setRuleNotice] = useState<string | null>(null);
  const [pendingDeleteRule, setPendingDeleteRule] = useState<RedirectRule | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  const loadRedirects = useCallback(async () => {
    const list = await fetchRedirects();
    setRedirects(list);
  }, []);

  useEffect(() => {
    setForm(globalSettings);
  }, [globalSettings]);

  useEffect(() => {
    loadRedirects();
  }, [loadRedirects]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveSiteSetting('global', form);
      await onRefresh();
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save SEO defaults.');
    } finally {
      setSaving(false);
    }
  };

  const startCreateRule = () => {
    setEditingRule({
      id: makeId('redir'),
      fromPath: '/',
      toPath: '/',
      statusCode: 301,
      active: true,
    });
    setIsNewRule(true);
    setRuleError(null);
    setRuleNotice(null);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    if (!editingRule.fromPath.trim() || !editingRule.toPath.trim()) {
      setRuleError('Both source path and target destination are required.');
      return;
    }
    setSavingRule(true);
    setRuleError(null);
    setRuleNotice(null);
    try {
      await saveRedirectRule(editingRule, isNewRule);
      await Promise.all([loadRedirects(), onRefresh()]);
      setRuleNotice(
        `${editingRule.statusCode} redirect "${editingRule.fromPath}" → "${editingRule.toPath}" saved.`
      );
      setEditingRule(null);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to save redirect rule.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (rule: RedirectRule) => {
    setRuleError(null);
    try {
      await saveRedirectRule({ ...rule, active: !rule.active }, false);
      await Promise.all([loadRedirects(), onRefresh()]);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to toggle redirect.');
    }
  };

  const executeDeleteRule = async () => {
    if (!pendingDeleteRule) return;
    setDeletingRule(true);
    setRuleError(null);
    try {
      await deleteRedirectRuleById(pendingDeleteRule);
      await Promise.all([loadRedirects(), onRefresh()]);
      setRuleNotice(`Deleted redirect "${pendingDeleteRule.fromPath}".`);
      setPendingDeleteRule(null);
    } catch (err) {
      setRuleError(err instanceof Error ? err.message : 'Unable to delete redirect.');
      setPendingDeleteRule(null);
    } finally {
      setDeletingRule(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-[#34312F]">SEO Settings</h1>
          <p className="text-sm text-[#6B645E] mt-1">
            Configure default meta tags, Search Console verification, URL redirects, indexing rules, and inspect sitemaps.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#F8F4F0]"
          >
            <span>sitemap.xml</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#DFD5CA] rounded-lg text-[#34312F] hover:bg-[#F8F4F0]"
          >
            <span>robots.txt</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {canEditGlobal && (
        <form onSubmit={handleSave} className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Global Search, Verification &amp; Indexing
            </h2>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-[#34312F] text-white text-sm font-medium rounded-lg hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save SEO Defaults'}
            </button>
          </div>

          {error && (
            <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
              {error}
            </div>
          )}
          {saved && (
            <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
              Global SEO defaults updated.
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Default SEO Title</label>
            <input
              type="text"
              value={form.seoDefaultTitle}
              onChange={(e) => setForm((prev) => ({ ...prev, seoDefaultTitle: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5751] mb-1">Default Meta Description</label>
            <textarea
              rows={2}
              value={form.seoDefaultDescription}
              onChange={(e) => setForm((prev) => ({ ...prev, seoDefaultDescription: e.target.value }))}
              className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Default Open Graph Image URL
              </label>
              <input
                type="text"
                value={form.seoOgImage}
                onChange={(e) => setForm((prev) => ({ ...prev, seoOgImage: e.target.value }))}
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5751] mb-1">
                Google Search Console Verification Token
              </label>
              <input
                type="text"
                value={form.googleSiteVerification || ''}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, googleSiteVerification: e.target.value }))
                }
                placeholder="Paste meta content verification code..."
                className="w-full px-3.5 py-2 border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-[#34312F] pt-1">
            <input
              type="checkbox"
              checked={form.robotsAllowIndexing}
              onChange={(e) => setForm((prev) => ({ ...prev, robotsAllowIndexing: e.target.checked }))}
            />
            <span>Allow search engines to index public pages (robots.txt)</span>
          </label>
        </form>
      )}

      {/* Redirect Manager */}
      <section className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">Redirect Manager</h2>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Manage permanent (301) and temporary (302) redirects enforced across server and client routing.
            </p>
          </div>
          <button
            type="button"
            onClick={startCreateRule}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#34312F] text-white text-xs font-medium rounded-lg hover:bg-[#4B4643] cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Redirect</span>
          </button>
        </div>

        {ruleError && (
          <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
            {ruleError}
          </div>
        )}
        {ruleNotice && (
          <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
            {ruleNotice}
          </div>
        )}

        {editingRule && (
          <form onSubmit={handleSaveRule} className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#34312F]">
                {isNewRule ? 'New Redirect Rule' : 'Edit Redirect Rule'}
              </span>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="p-1 text-[#7B736C] hover:text-[#34312F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
              <input
                type="text"
                required
                value={editingRule.fromPath}
                onChange={(e) =>
                  setEditingRule((prev) => (prev ? { ...prev, fromPath: e.target.value } : prev))
                }
                placeholder="/old-path"
                className="sm:col-span-4 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
              <input
                type="text"
                required
                value={editingRule.toPath}
                onChange={(e) =>
                  setEditingRule((prev) => (prev ? { ...prev, toPath: e.target.value } : prev))
                }
                placeholder="/new-destination or https://..."
                className="sm:col-span-5 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs font-mono"
              />
              <select
                value={editingRule.statusCode}
                onChange={(e) =>
                  setEditingRule((prev) =>
                    prev
                      ? { ...prev, statusCode: Number(e.target.value) === 302 ? 302 : 301 }
                      : prev
                  )
                }
                className="sm:col-span-3 px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs"
              >
                <option value={301}>301 Permanent</option>
                <option value={302}>302 Temporary</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-[#34312F]">
                <input
                  type="checkbox"
                  checked={editingRule.active}
                  onChange={(e) =>
                    setEditingRule((prev) =>
                      prev ? { ...prev, active: e.target.checked } : prev
                    )
                  }
                />
                <span>Active rule</span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className="px-3.5 py-1.5 border border-[#DFD5CA] bg-white rounded-lg text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-1.5 bg-[#34312F] text-white rounded-lg text-xs font-medium hover:bg-[#4B4643] disabled:opacity-60 cursor-pointer"
                >
                  {savingRule ? 'Saving...' : 'Save Redirect'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="border border-[#EAE1D8] rounded-xl overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] uppercase tracking-wider text-[#7B736C]">
              <tr>
                <th className="text-left px-4 py-2.5 font-medium">From</th>
                <th className="text-left px-4 py-2.5 font-medium">To</th>
                <th className="text-left px-4 py-2.5 font-medium">Type</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-right px-4 py-2.5 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3ECE6]">
              {redirects.map((rule) => (
                <tr key={rule.id} className="hover:bg-[#FAF7F4]/60">
                  <td className="px-4 py-2.5 font-mono text-[#34312F]">{rule.fromPath}</td>
                  <td className="px-4 py-2.5 font-mono text-[#5E5751]">
                    <span className="inline-flex items-center gap-1.5">
                      <ArrowRight className="w-3 h-3 text-[#A56572]" />
                      {rule.toPath}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 tabular-nums font-medium">{rule.statusCode}</td>
                  <td className="px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => handleToggleRule(rule)}
                      className={`font-medium cursor-pointer ${
                        rule.active ? 'text-emerald-800' : 'text-[#8A8078]'
                      }`}
                    >
                      {rule.active ? 'Active' : 'Paused'}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right space-x-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingRule({ ...rule });
                        setIsNewRule(false);
                        setRuleError(null);
                      }}
                      className="text-[#34312F] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteRule(rule)}
                      aria-label={`Delete redirect ${rule.fromPath}`}
                      className="text-red-700 hover:underline inline-flex items-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {redirects.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#7B736C]">
                    No redirect rules configured yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* SEO Health Check Audit */}
      <SeoHealthAuditCard
        globalSettings={form}
        articles={articles}
        categories={categories}
        products={products}
        authors={authors}
        redirects={redirects}
        canEditGlobal={canEditGlobal}
        onEditArticle={onEditArticle}
        onRefresh={onRefresh}
      />

      {/* Live XML Sitemap Viewer */}
      <SitemapViewerCard articles={articles} />

      {/* Article SEO Audit */}
      <div className="bg-white border border-[#EAE1D8] rounded-xl overflow-x-auto">
        <div className="px-6 py-4 border-b border-[#EFE8E1] flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold text-[#34312F]">Article SEO Audit</h2>
          <button
            type="button"
            onClick={() => onEditArticle()}
            className="text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
          >
            All Posts
          </button>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-[#FAF7F4] border-b border-[#EAE1D8] text-xs uppercase tracking-wider text-[#7B736C]">
            <tr>
              <th className="text-left px-5 py-3 font-medium">Article</th>
              <th className="text-left px-4 py-3 font-medium">SEO Title</th>
              <th className="text-left px-4 py-3 font-medium">Focus Keywords</th>
              <th className="text-left px-4 py-3 font-medium">Indexing</th>
              <th className="text-right px-5 py-3 font-medium">Edit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3ECE6]">
            {articles.map((art) => (
              <tr key={art.id} className="hover:bg-[#FAF7F4]/60">
                <td className="px-5 py-3 text-xs font-medium text-[#34312F] max-w-xs truncate">
                  {art.title}
                </td>
                <td className="px-4 py-3 text-xs text-[#5E5751] max-w-xs truncate">
                  {art.seoTitle || 'Using article title'}
                </td>
                <td className="px-4 py-3 text-xs text-[#7B736C] max-w-xs truncate">
                  {art.focusKeywords || '—'}
                </td>
                <td className="px-4 py-3 text-xs">
                  {art.noIndex ? 'noindex' : 'Indexable'}
                </td>
                <td className="px-5 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => onEditArticle(art.id)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#8C6A50] hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit SEO</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDeleteRule)}
        title="Delete redirect rule?"
        description={`Remove redirect from "${pendingDeleteRule?.fromPath || ''}"?`}
        confirmLabel="Delete"
        busy={deletingRule}
        onConfirm={executeDeleteRule}
        onCancel={() => setPendingDeleteRule(null)}
      />
    </div>
  );
}
