import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Link2,
  Loader2,
  Lock,
  Unlink,
  Wand2,
  X,
} from 'lucide-react';
import {
  applyLinkFixPlan,
  type LinkFixApplyResult,
  type LinkFixCandidate,
  type LinkFixPlan,
  type LinkFixReason,
} from '../../lib/seoLinkAutoFix';
import type { Article, Product, RedirectRule } from '../../types/cms';

interface SeoLinkAutoFixPanelProps {
  plan: LinkFixPlan;
  articles: Article[];
  products: Product[];
  redirects: RedirectRule[];
  canCreateRedirects: boolean;
  onUpdateItems: (items: LinkFixCandidate[]) => void;
  onDismiss: () => void;
  onApplied: (result: LinkFixApplyResult) => Promise<void>;
}

function getReasonBadge(reason: LinkFixReason, action: LinkFixCandidate['action']): {
  cls: string;
  label: string;
} {
  if (action === 'unlink') {
    return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Unlink' };
  }
  if (action === 'clear_product_slug') {
    return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Clear Slug' };
  }
  switch (reason) {
    case 'redirect':
      return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Redirect' };
    case 'moved_article':
      return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Moved Article' };
    case 'moved_category':
      return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Moved Category' };
    case 'author_path':
      return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Author Path' };
    case 'normalize':
      return { cls: 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]', label: 'Path Cleanup' };
    case 'fuzzy_match':
      return { cls: 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]', label: 'Fuzzy Match' };
    case 'draft_target':
      return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Draft Target' };
    default:
      return { cls: 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]', label: 'Broken Path' };
  }
}

export function SeoLinkAutoFixPanel({
  plan,
  articles,
  products,
  redirects,
  canCreateRedirects,
  onUpdateItems,
  onDismiss,
  onApplied,
}: SeoLinkAutoFixPanelProps) {
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [createRedirects, setCreateRedirects] = useState(false);
  const runningRef = useRef(false);

  const groupedTargets = useMemo(() => {
    const groups = new Map<string, Array<{ path: string; label: string }>>();
    plan.validTargetOptions.forEach((opt) => {
      const list = groups.get(opt.group) || [];
      list.push({ path: opt.path, label: opt.label });
      groups.set(opt.group, list);
    });
    return Array.from(groups.entries());
  }, [plan.validTargetOptions]);

  const articleSlugOptions = useMemo(() => {
    return articles
      .filter((a) => a.status === 'published' && (a.slug || '').trim())
      .map((a) => ({
        slug: a.slug.trim().toLowerCase(),
        label: `${a.title || a.slug} (${a.slug})`,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [articles]);

  const selectedCount = useMemo(
    () =>
      plan.items.filter(
        (i) =>
          i.selected &&
          i.editable &&
          (i.action !== 'rewrite' || Boolean(i.toValue.trim()))
      ).length,
    [plan.items]
  );

  const safeCount = useMemo(
    () =>
      plan.items.filter(
        (i) =>
          i.editable &&
          i.confidence === 'high' &&
          i.action === 'rewrite' &&
          Boolean(i.toValue.trim())
      ).length,
    [plan.items]
  );

  const runApply = async (mode: 'selected' | 'safe') => {
    if (runningRef.current) return;
    const subset =
      mode === 'safe'
        ? plan.items.map((item) => ({
            ...item,
            selected:
              item.editable &&
              item.confidence === 'high' &&
              item.action === 'rewrite' &&
              Boolean(item.toValue.trim()),
          }))
        : plan.items;

    const runnableCount = subset.filter((i) => i.selected && i.editable).length;
    if (runnableCount === 0) return;

    runningRef.current = true;
    setApplying(true);
    setApplyError(null);
    try {
      const result = await applyLinkFixPlan({
        items: subset,
        articles,
        products,
        redirects,
        createRedirects: createRedirects && canCreateRedirects,
        canCreateRedirects,
      });
      await onApplied(result);
    } catch (err) {
      setApplyError(
        err instanceof Error ? err.message : 'Unable to apply automated link fixes.'
      );
    } finally {
      setApplying(false);
      runningRef.current = false;
    }
  };

  const handleToggleItem = (id: string, checked: boolean) => {
    onUpdateItems(
      plan.items.map((item) => (item.id === id ? { ...item, selected: checked } : item))
    );
  };

  const handleTargetChange = (item: LinkFixCandidate, nextVal: string) => {
    onUpdateItems(
      plan.items.map((cur) => {
        if (cur.id !== item.id) return cur;
        if (cur.entityType === 'product') {
          if (nextVal === '__CLEAR__') {
            return {
              ...cur,
              action: 'clear_product_slug',
              toValue: '',
              selected: cur.editable,
            };
          }
          return {
            ...cur,
            action: 'rewrite',
            toValue: nextVal,
            selected: cur.editable && Boolean(nextVal),
          };
        }
        if (nextVal === '__UNLINK__') {
          return {
            ...cur,
            action: 'unlink',
            toValue: '',
            selected: cur.editable,
          };
        }
        return {
          ...cur,
          action: 'rewrite',
          toValue: nextVal,
          selected: cur.editable && Boolean(nextVal),
        };
      })
    );
  };

  const handleSelectAllEditable = () => {
    onUpdateItems(
      plan.items.map((item) => ({
        ...item,
        selected: item.editable && (item.action !== 'rewrite' || Boolean(item.toValue.trim())),
      }))
    );
  };

  const handleDeselectAll = () => {
    onUpdateItems(plan.items.map((item) => ({ ...item, selected: false })));
  };

  return (
    <div className="rounded-2xl border border-[#DFD5CA] bg-[#FAF7F4] p-5 space-y-4">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-[#A56572]" />
            <h3 className="font-serif text-lg font-semibold text-[#34312F]">
              Automated Link Fixer ({selectedCount} / {plan.items.length} selected)
            </h3>
          </div>
          <p className="text-[11px] text-[#6B645E] mt-0.5 tabular-nums">
            {plan.items.length === 0 ? (
              'Every internal link and product review slug looks healthy.'
            ) : (
              <>
                {plan.counts.redirects > 0 && `${plan.counts.redirects} redirects · `}
                {plan.counts.movedOrNormalized > 0 && `${plan.counts.movedOrNormalized} moved/cleaned · `}
                {plan.counts.fuzzyMatches > 0 && `${plan.counts.fuzzyMatches} fuzzy matches · `}
                {plan.counts.unresolved > 0 && `${plan.counts.unresolved} unresolved · `}
                {plan.counts.productSlugs > 0 && `${plan.counts.productSlugs} product slugs · `}
                High-confidence fixes are pre-selected. Unlinking is off until you choose it.
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {plan.items.length > 0 && (
            <>
              <button
                type="button"
                onClick={selectedCount === plan.items.filter((i) => i.editable).length ? handleDeselectAll : handleSelectAllEditable}
                disabled={applying}
                className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer"
              >
                {selectedCount === plan.items.filter((i) => i.editable).length
                  ? 'Deselect All'
                  : 'Select All'}
              </button>
              {safeCount > 0 && (
                <button
                  type="button"
                  onClick={() => void runApply('safe')}
                  disabled={applying}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#2D5F36] hover:bg-[#234C2B] text-white text-xs font-medium disabled:opacity-60 cursor-pointer transition-colors"
                >
                  {applying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>One-Click Fix Safe ({safeCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void runApply('selected')}
                disabled={applying || selectedCount === 0}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer transition-colors"
              >
                {applying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{applying ? 'Applying...' : `Apply Selected (${selectedCount})`}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onDismiss}
            disabled={applying}
            className="px-3 py-1.5 rounded-full bg-white border border-[#DFD5CA] text-[11px] font-medium text-[#5E5751] hover:border-[#8C715B] disabled:opacity-50 cursor-pointer inline-flex items-center gap-1"
          >
            <X className="w-3 h-3" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {plan.items.length === 0 ? (
        <div className="rounded-xl border border-[#D4E4D4] bg-[#F4F8F4] px-4 py-3 text-xs text-[#2D5F36] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>No broken, redirected, or malformed internal paths were detected across your published content.</span>
        </div>
      ) : (
        <>
          {canCreateRedirects && plan.items.some((i) => i.canCreateRedirect) && (
            <label className="inline-flex items-center gap-2 text-xs text-[#5E5751] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={createRedirects}
                onChange={(e) => setCreateRedirects(e.target.checked)}
                className="accent-[#A56572] cursor-pointer"
              />
              <span>Also create 301 redirect rules for rewritten broken paths</span>
            </label>
          )}

          {plan.counts.permissionSkipped > 0 && (
            <div className="rounded-xl border border-[#EAD7B1] bg-[#FFFBF2] px-3.5 py-2.5 text-[11px] text-[#6B4F1D] flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>
                {plan.counts.permissionSkipped} item{plan.counts.permissionSkipped === 1 ? '' : 's'} require an Editor or Super Admin to edit and are locked.
              </span>
            </div>
          )}

          {applyError && (
            <div className="rounded-xl border border-[#F1D5D5] bg-[#FDF2F2] px-3.5 py-2.5 text-xs text-[#9E3535] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{applyError}</span>
            </div>
          )}

          <div className="max-h-96 overflow-y-auto space-y-2.5 pr-1">
            {plan.items.map((item) => {
              const badge = getReasonBadge(item.reason, item.action);
              const selectValue =
                item.entityType === 'product'
                  ? item.action === 'clear_product_slug'
                    ? '__CLEAR__'
                    : item.toValue
                  : item.action === 'unlink'
                    ? '__UNLINK__'
                    : item.toValue;

              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 bg-white transition-opacity ${
                    item.selected && item.editable ? 'border-[#EAE1D8]' : 'border-[#EAE1D8] opacity-70'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={item.selected && item.editable}
                      disabled={!item.editable || applying}
                      onChange={(e) => handleToggleItem(item.id, e.target.checked)}
                      className="mt-1 accent-[#A56572] cursor-pointer disabled:cursor-not-allowed"
                      aria-label={`Select link fix for ${item.entityLabel}`}
                    />
                    <div className="flex-1 min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          <span className="text-xs font-medium text-[#34312F] truncate max-w-[300px]" title={item.entityLabel}>
                            {item.entityLabel}
                          </span>
                          {item.occurrences > 1 && (
                            <span className="text-[10px] text-[#7B736C] tabular-nums">
                              ×{item.occurrences}
                            </span>
                          )}
                          {item.entityType === 'product' && (
                            <span className="text-[10px] text-[#7B736C]">(Product)</span>
                          )}
                        </div>
                        {!item.editable && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-[#7B736C]">
                            <Lock className="w-3 h-3" />
                            <span>Editor required</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col lg:flex-row lg:items-center gap-2 text-xs">
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] font-mono text-[11px] break-all max-w-full"
                          title={item.rawHref || item.fromValue}
                        >
                          {item.action === 'unlink' ? (
                            <Unlink className="w-3 h-3 shrink-0" />
                          ) : (
                            <Link2 className="w-3 h-3 shrink-0" />
                          )}
                          <span>{item.fromValue}</span>
                        </span>

                        <ArrowRight className="w-3.5 h-3.5 text-[#8C715B] shrink-0 hidden lg:block" />

                        {item.entityType === 'product' ? (
                          <select
                            value={selectValue}
                            disabled={!item.editable || applying}
                            onChange={(e) => handleTargetChange(item, e.target.value)}
                            className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg bg-[#FAF7F4] border border-[#DFD5CA] text-[11px] text-[#34312F] focus:outline-none focus:border-[#A56572]"
                            aria-label={`Choose replacement slug for ${item.entityLabel}`}
                          >
                            <option value="__CLEAR__">Clear broken related review slug</option>
                            {articleSlugOptions.map((opt) => (
                              <option key={opt.slug} value={opt.slug}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            value={selectValue}
                            disabled={!item.editable || applying}
                            onChange={(e) => handleTargetChange(item, e.target.value)}
                            className="flex-1 min-w-[220px] px-2.5 py-1.5 rounded-lg bg-[#FAF7F4] border border-[#DFD5CA] text-[11px] text-[#34312F] focus:outline-none focus:border-[#A56572]"
                            aria-label={`Choose destination URL for ${item.fromValue}`}
                          >
                            <option value="__UNLINK__">Unlink broken URL (keep text)</option>
                            {item.toValue &&
                              !plan.validTargetOptions.some((o) => o.path === item.toValue) && (
                                <option value={item.toValue}>
                                  Redirect target ({item.toValue})
                                </option>
                              )}
                            {groupedTargets.map(([group, opts]) => (
                              <optgroup key={group} label={group}>
                                {opts.map((opt) => (
                                  <option key={`${group}:${opt.path}`} value={opt.path}>
                                    {opt.label}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        )}
                      </div>

                      <p className="text-[11px] text-[#7B736C]">{item.explanation}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
