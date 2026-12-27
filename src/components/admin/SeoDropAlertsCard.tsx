import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  Settings2,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { fetchSeoMonthlyTrends } from '../../lib/seoMonthlyTrends';
import {
  createSeoDropAlert,
  DEFAULT_ALERT_CONFIG,
  deleteSeoDropAlert,
  detectSeoDropCandidates,
  fetchAlertEmailStatus,
  fetchSeoAlertConfig,
  fetchSeoDropAlerts,
  markSeoDropAlertEmailed,
  saveSeoAlertConfig,
  sendDropAlertsEmail,
  updateSeoDropAlertStatus,
  type SeoAlertConfig,
  type SeoAlertStatus,
  type SeoDropAlert,
} from '../../lib/seoDropAlerts';
import type { Article } from '../../types/cms';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoDropAlertsCardProps {
  articles: Article[];
  onOpenArticleEditor: (articleId: string) => void;
  onActiveCountChange?: (activeCount: number, criticalCount: number) => void;
}

type FilterStatus = 'active' | 'acknowledged' | 'resolved' | 'all';

export function SeoDropAlertsCard({
  articles,
  onOpenArticleEditor,
  onActiveCountChange,
}: SeoDropAlertsCardProps) {
  const { authReady, isAuthorizedTeamMember, role } = useAuth();
  const canWrite = role === 'super_admin' || role === 'editor';
  const canDelete = role === 'super_admin';

  const [alerts, setAlerts] = useState<SeoDropAlert[]>([]);
  const [config, setConfig] = useState<SeoAlertConfig>(DEFAULT_ALERT_CONFIG);
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [checking, setChecking] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('active');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const syncParentCount = useCallback(
    (list: SeoDropAlert[]) => {
      if (!onActiveCountChange) return;
      const active = list.filter((a) => a.status === 'active');
      const critical = active.filter((a) => a.severity === 'critical');
      onActiveCountChange(active.length, critical.length);
    },
    [onActiveCountChange]
  );

  const loadAll = useCallback(async () => {
    if (!authReady || !isAuthorizedTeamMember) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [alertList, cfg, emailReady] = await Promise.all([
        fetchSeoDropAlerts(80),
        fetchSeoAlertConfig(),
        fetchAlertEmailStatus(),
      ]);
      setAlerts(alertList);
      setConfig(cfg);
      setEmailConfigured(emailReady);
      syncParentCount(alertList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load SEO drop alerts.');
    } finally {
      setLoading(false);
    }
  }, [authReady, isAuthorizedTeamMember, syncParentCount]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const activeAlerts = useMemo(() => alerts.filter((a) => a.status === 'active'), [alerts]);
  const criticalCount = useMemo(
    () => activeAlerts.filter((a) => a.severity === 'critical').length,
    [activeAlerts]
  );
  const warningCount = useMemo(
    () => activeAlerts.filter((a) => a.severity === 'warning').length,
    [activeAlerts]
  );
  const acknowledgedCount = useMemo(
    () => alerts.filter((a) => a.status === 'acknowledged').length,
    [alerts]
  );

  const visibleAlerts = useMemo(() => {
    if (statusFilter === 'all') return alerts;
    return alerts.filter((a) => a.status === statusFilter);
  }, [alerts, statusFilter]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveSeoAlertConfig(config);
      setConfig(saved);
      setShowSettings(false);
      setNotice('SEO drop alert thresholds and notification preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save alert settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunDropCheck = async () => {
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      const trends = await fetchSeoMonthlyTrends(60);
      const candidates = detectSeoDropCandidates(trends, articles, config);
      const existingKeys = new Set(alerts.map((a) => a.dedupeKey));
      const fresh = candidates.filter((c) => !existingKeys.has(c.dedupeKey));

      const created: SeoDropAlert[] = [];
      for (const candidate of fresh) {
        const saved = await createSeoDropAlert(candidate);
        created.push(saved);
      }

      const nextList = [...created, ...alerts];
      if (created.length > 0) {
        setAlerts(nextList);
        syncParentCount(nextList);
      }

      if (created.length === 0) {
        setNotice(
          trends.length < 2
            ? 'Baseline updated. Log at least 2 monthly records in Historical Trends to detect ranking or traffic drops.'
            : 'Drop check complete — no new ranking or traffic drops exceeded your alert thresholds.'
        );
        return;
      }

      // Optionally trigger automated email notification if configured & enabled
      if (config.emailAlertsEnabled && config.recipientEmail && emailConfigured) {
        try {
          const emailResult = await sendDropAlertsEmail(config.recipientEmail, created);
          await Promise.all(
            created.map((a) => markSeoDropAlertEmailed(a.id, emailResult.sentAt))
          );
          setAlerts((prev) =>
            prev.map((a) =>
              created.some((c) => c.id === a.id) ? { ...a, emailSentAt: emailResult.sentAt } : a
            )
          );
          setNotice(
            `Detected ${created.length} new drop alert${created.length === 1 ? '' : 's'} and emailed ${config.recipientEmail}.`
          );
          return;
        } catch (emailErr) {
          setNotice(
            `Saved ${created.length} in-dashboard drop alert${created.length === 1 ? '' : 's'}. Email notification could not be sent: ${
              emailErr instanceof Error ? emailErr.message : 'email error'
            }`
          );
          return;
        }
      }

      setNotice(
        `Detected ${created.length} new in-dashboard drop alert${created.length === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Drop check failed.');
    } finally {
      setChecking(false);
    }
  };

  const handleSendActiveEmail = async () => {
    if (!config.recipientEmail) {
      setShowSettings(true);
      setError('Enter a recipient email address in Alert Settings first.');
      return;
    }
    if (activeAlerts.length === 0) {
      setError('There are no active drop alerts to email.');
      return;
    }
    setSendingEmail(true);
    setError(null);
    setNotice(null);
    try {
      const result = await sendDropAlertsEmail(config.recipientEmail, activeAlerts);
      await Promise.all(
        activeAlerts.map((a) => markSeoDropAlertEmailed(a.id, result.sentAt))
      );
      setAlerts((prev) =>
        prev.map((a) => (a.status === 'active' ? { ...a, emailSentAt: result.sentAt } : a))
      );
      setNotice(`Sent ${result.alertCount} active alert(s) to ${config.recipientEmail}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send alert email.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleUpdateStatus = async (alertId: string, nextStatus: SeoAlertStatus) => {
    setError(null);
    try {
      await updateSeoDropAlertStatus(alertId, nextStatus);
      setAlerts((prev) => {
        const next = prev.map((a) => (a.id === alertId ? { ...a, status: nextStatus } : a));
        syncParentCount(next);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update alert status.');
    }
  };

  const executeDelete = async () => {
    if (!pendingDeleteId) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteSeoDropAlert(pendingDeleteId);
      setAlerts((prev) => {
        const next = prev.filter((a) => a.id !== pendingDeleteId);
        syncParentCount(next);
        return next;
      });
      setPendingDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete alert.');
      setPendingDeleteId(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section
      id="seo-drop-alerts"
      className="bg-white border border-[#EAE1D8] rounded-xl p-6 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#A56572]" />
            <h2 className="font-serif text-xl font-semibold text-[#34312F]">
              Ranking &amp; Traffic Drop Alerts
            </h2>
            {activeAlerts.length > 0 && (
              <span className="px-2 py-0.5 rounded bg-[#FDF2F2] border border-[#F1D5D5] text-[#9E3535] text-[11px] font-semibold tabular-nums">
                {activeAlerts.length} Active
              </span>
            )}
          </div>
          <p className="text-xs text-[#7B736C]">
            Monitors monthly Search Console trends and review SEO baselines to alert your team when
            organic clicks, impressions, keyword tiers, or average positions slip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canWrite && (
            <>
              <button
                type="button"
                onClick={handleRunDropCheck}
                disabled={checking || loading}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                {checking ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>{checking ? 'Checking...' : 'Run Drop Check'}</span>
              </button>
              <button
                type="button"
                onClick={handleSendActiveEmail}
                disabled={sendingEmail || activeAlerts.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
              >
                {sendingEmail ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mail className="w-3.5 h-3.5" />
                )}
                <span>Email Active Alerts</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSettings((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs font-medium text-[#34312F] cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>Thresholds &amp; Email</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Email Setup Notice */}
      {emailConfigured === false && (
        <div className="p-3 bg-[#FFFBF2] border border-[#EAD7B1] rounded-lg text-xs text-[#6B4F1D]">
          In-dashboard alerts are active right now. To enable automated email delivery, add{' '}
          <span className="font-mono font-semibold">RESEND_API_KEY</span> in Settings &gt; Secrets
          (and optionally <span className="font-mono font-semibold">SEO_DIGEST_FROM_EMAIL</span>).
        </div>
      )}

      {error && (
        <div className="p-3 bg-[#FDF2F2] border border-[#F1D5D5] rounded-lg text-xs text-[#9E3535]">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 bg-[#F4F8F4] border border-[#D4E4D4] rounded-lg text-xs text-[#2D5F36]">
          {notice}
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Critical Alerts</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              criticalCount > 0 ? 'text-[#9E3535]' : 'text-[#2D5F36]'
            }`}
          >
            {criticalCount}
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Warning Alerts</p>
          <p
            className={`font-serif text-2xl font-semibold mt-0.5 tabular-nums ${
              warningCount > 0 ? 'text-[#6B4F1D]' : 'text-[#2D5F36]'
            }`}
          >
            {warningCount}
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Acknowledged</p>
          <p className="font-serif text-2xl font-semibold text-[#34312F] mt-0.5 tabular-nums">
            {acknowledgedCount}
          </p>
        </div>
        <div className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl px-4 py-3">
          <p className="text-[11px] uppercase tracking-wider text-[#7B736C]">Email Alerts</p>
          <p className="text-sm font-semibold text-[#34312F] mt-1.5">
            {!emailConfigured
              ? 'Needs API Key'
              : config.emailAlertsEnabled && config.recipientEmail
              ? 'Auto-Send On'
              : 'Manual Only'}
          </p>
        </div>
      </div>

      {/* Collapsible Thresholds & Email Settings */}
      {showSettings && canWrite && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-[#FAF7F4] border border-[#EAE1D8] rounded-xl p-4 space-y-3"
        >
          <p className="text-xs font-semibold text-[#34312F]">Alert Thresholds &amp; Email Settings</p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Traffic / Imp. Drop (%)</span>
              <input
                type="number"
                min={5}
                max={90}
                value={config.trafficDropPct}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, trafficDropPct: Number(e.target.value || 20) }))
                }
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Rank Drop (positions)</span>
              <input
                type="number"
                min={1}
                max={50}
                step="0.5"
                value={config.rankDropPositions}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, rankDropPositions: Number(e.target.value || 3) }))
                }
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Top 10 Loss (keywords)</span>
              <input
                type="number"
                min={1}
                max={100}
                value={config.top10DropCount}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, top10DropCount: Number(e.target.value || 1) }))
                }
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#5E5751] font-medium block">Recipient Email</span>
              <input
                type="email"
                value={config.recipientEmail}
                onChange={(e) => setConfig((p) => ({ ...p, recipientEmail: e.target.value }))}
                placeholder="you@softlifepicks.com"
                className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-[#34312F] cursor-pointer">
              <input
                type="checkbox"
                checked={config.emailAlertsEnabled}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, emailAlertsEnabled: e.target.checked }))
                }
              />
              <span>Automatically email new drop alerts after each check</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="px-3.5 py-1.5 bg-white border border-[#DFD5CA] rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingConfig}
                className="px-4 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium disabled:opacity-60 cursor-pointer"
              >
                {savingConfig ? 'Saving...' : 'Save Preferences'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'active', label: `Active (${activeAlerts.length})` },
            { id: 'acknowledged', label: `Acknowledged (${acknowledgedCount})` },
            {
              id: 'resolved',
              label: `Resolved (${alerts.filter((a) => a.status === 'resolved').length})`,
            },
            { id: 'all', label: `All (${alerts.length})` },
          ] as Array<{ id: FilterStatus; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              statusFilter === tab.id
                ? 'bg-[#34312F] border-[#34312F] text-white'
                : 'bg-white border-[#DFD5CA] text-[#5E5751] hover:bg-[#FAF7F4]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Alert List */}
      {loading ? (
        <div className="py-10 flex items-center justify-center text-xs text-[#7B736C] gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#A56572]" />
          <span>Loading drop alerts...</span>
        </div>
      ) : visibleAlerts.length === 0 ? (
        <div className="bg-[#FAF7F4] border border-dashed border-[#DFD5CA] rounded-xl py-8 px-6 text-center space-y-1.5">
          <CheckCircle2 className="w-5 h-5 text-[#2D5F36] mx-auto" />
          <p className="font-serif text-base text-[#34312F]">
            No {statusFilter === 'all' ? '' : statusFilter} drop alerts
          </p>
          <p className="text-xs text-[#7B736C]">
            Click “Run Drop Check” after logging new monthly trends or editing reviews to scan for
            declines.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleAlerts.map((alert) => {
            const isCritical = alert.severity === 'critical';
            return (
              <li
                key={alert.id}
                className={`border rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                  isCritical
                    ? 'bg-[#FDF2F2]/60 border-[#F1D5D5]'
                    : 'bg-[#FFFBF2]/70 border-[#EAD7B1]'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <AlertTriangle
                      className={`w-4 h-4 shrink-0 ${
                        isCritical ? 'text-[#9E3535]' : 'text-[#6B4F1D]'
                      }`}
                    />
                    <span className="text-sm font-semibold text-[#34312F]">{alert.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        isCritical
                          ? 'bg-white border border-[#F1D5D5] text-[#9E3535]'
                          : 'bg-white border border-[#EAD7B1] text-[#6B4F1D]'
                      }`}
                    >
                      {alert.deltaLabel}
                    </span>
                    {alert.periodLabel && (
                      <span className="text-[11px] text-[#7B736C]">{alert.periodLabel}</span>
                    )}
                    {alert.emailSentAt && (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#2D5F36]">
                        <Mail className="w-3 h-3" />
                        Emailed
                      </span>
                    )}
                  </div>
                  {alert.articleTitle && (
                    <p className="text-xs font-medium text-[#5E5751]">
                      Review: {alert.articleTitle}
                    </p>
                  )}
                  <p className="text-xs text-[#6B645E] leading-relaxed">{alert.message}</p>
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {alert.articleId && (
                      <button
                        type="button"
                        onClick={() => onOpenArticleEditor(alert.articleId)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs text-[#34312F] cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                    {alert.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(alert.id, 'acknowledged')}
                        className="px-2.5 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#FAF7F4] rounded-lg text-xs text-[#34312F] cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                    {alert.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(alert.id, 'resolved')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#34312F] hover:bg-[#4B4643] text-white rounded-lg text-xs font-medium cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Resolve</span>
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setPendingDeleteId(alert.id)}
                        aria-label={`Delete alert ${alert.title}`}
                        className="p-1.5 text-red-700 hover:bg-white rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteId)}
        title="Delete drop alert?"
        description="Remove this alert record permanently from your SEO history?"
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={executeDelete}
        onCancel={() => setPendingDeleteId(null)}
      />
    </section>
  );
}
