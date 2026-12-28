import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  buildOverallHealthAlertCandidate,
  createSeoDropAlert,
  DEFAULT_ALERT_CONFIG,
  deleteSeoDropAlert,
  detectSeoDropCandidates,
  fetchAlertEmailStatus,
  fetchSeoAlertConfig,
  fetchSeoDropAlerts,
  markSeoDropAlertEmailed,
  parseEditorRecipientEmails,
  saveSeoAlertConfig,
  sendDropAlertsEmail,
  sendOverallHealthAlertEmail,
  updateSeoDropAlertStatus,
  type SeoAlertConfig,
  type SeoAlertStatus,
  type SeoDropAlert,
  type SeoHealthSnapshot,
} from '../../lib/seoDropAlerts';
import type { Article } from '../../types/cms';
import { ConfirmDialog } from './ConfirmDialog';

interface SeoDropAlertsCardProps {
  articles: Article[];
  healthSnapshot?: SeoHealthSnapshot | null;
  onConfigChange?: (config: SeoAlertConfig) => void;
  onOpenArticleEditor: (articleId: string) => void;
  onActiveCountChange?: (activeCount: number, criticalCount: number) => void;
}

type FilterStatus = 'active' | 'acknowledged' | 'resolved' | 'all';

export function SeoDropAlertsCard({
  articles,
  healthSnapshot = null,
  onConfigChange,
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
  const [sendingTestHealth, setSendingTestHealth] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const autoCheckedKeysRef = useRef<Set<string>>(new Set());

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
      onConfigChange?.(cfg);
      syncParentCount(alertList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load SEO drop alerts.');
    } finally {
      setLoading(false);
    }
  }, [authReady, isAuthorizedTeamMember, syncParentCount, onConfigChange]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Automated daily threshold check for overall SEO health score (default < 85)
  useEffect(() => {
    if (loading || !canWrite || !healthSnapshot?.isReady) return;
    if (!config.healthScoreEmailEnabled) return;

    const candidate = buildOverallHealthAlertCandidate(
      healthSnapshot,
      config.healthScoreThreshold
    );
    if (!candidate) return;
    if (autoCheckedKeysRef.current.has(candidate.dedupeKey)) return;
    if (alerts.some((a) => a.dedupeKey === candidate.dedupeKey)) {
      autoCheckedKeysRef.current.add(candidate.dedupeKey);
      return;
    }

    autoCheckedKeysRef.current.add(candidate.dedupeKey);
    let cancelled = false;

    const runAutoHealthAlert = async () => {
      try {
        const created = await createSeoDropAlert(candidate);
        if (cancelled) return;
        setAlerts((prev) => {
          const next = [created, ...prev];
          syncParentCount(next);
          return next;
        });

        const recipients = parseEditorRecipientEmails(config);
        if (emailConfigured && recipients.length > 0) {
          try {
            const emailRes = await sendOverallHealthAlertEmail(
              recipients,
              healthSnapshot,
              config.healthScoreThreshold,
              false
            );
            await markSeoDropAlertEmailed(created.id, emailRes.sentAt);
            if (!cancelled) {
              setAlerts((prev) =>
                prev.map((a) =>
                  a.id === created.id ? { ...a, emailSentAt: emailRes.sentAt } : a
                )
              );
              setNotice(
                `Overall SEO health score (${healthSnapshot.overallScore}/100) dropped below ${config.healthScoreThreshold}. Emailed ${recipients.length} editor${recipients.length === 1 ? '' : 's'}.`
              );
            }
          } catch (emailErr) {
            if (!cancelled) {
              setNotice(
                `Overall SEO health alert saved in-dashboard (${healthSnapshot.overallScore}/100 < ${config.healthScoreThreshold}). Email could not be sent: ${
                  emailErr instanceof Error ? emailErr.message : 'email error'
                }`
              );
            }
          }
        } else if (!cancelled) {
          setNotice(
            `Overall SEO health alert created (${healthSnapshot.overallScore}/100 is below ${config.healthScoreThreshold}). ${
              !emailConfigured
                ? 'Add RESEND_API_KEY in Settings > Secrets to auto-email editors.'
                : 'Add editor email addresses in Thresholds & Email to auto-notify.'
            }`
          );
        }
      } catch {
        // Leave error silent on background auto-check to avoid disrupting admin load
      }
    };

    void runAutoHealthAlert();
    return () => {
      cancelled = true;
    };
  }, [loading, canWrite, healthSnapshot, config, alerts, emailConfigured, syncParentCount]);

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
      onConfigChange?.(saved);
      setShowSettings(false);
      setNotice('SEO health threshold and alert preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save alert settings.');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSendTestHealthEmail = async () => {
    const recipients = parseEditorRecipientEmails(config);
    if (recipients.length === 0) {
      setError('Enter at least one valid editor email address before sending a test alert.');
      return;
    }
    if (!healthSnapshot) {
      setError('Overall SEO health score is still calculating. Try again in a moment.');
      return;
    }
    setSendingTestHealth(true);
    setError(null);
    setNotice(null);
    try {
      const res = await sendOverallHealthAlertEmail(
        recipients,
        healthSnapshot,
        config.healthScoreThreshold,
        true
      );
      setNotice(
        `Sent test SEO health score email (${healthSnapshot.overallScore}/100 vs. ${config.healthScoreThreshold} threshold) to ${res.recipients.join(', ')}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send test health alert email.');
    } finally {
      setSendingTestHealth(false);
    }
  };

  const handleRunDropCheck = async () => {
    setChecking(true);
    setError(null);
    setNotice(null);
    try {
      const trends = await fetchSeoMonthlyTrends(60);
      const candidates = detectSeoDropCandidates(trends, articles, config);
      if (healthSnapshot?.isReady) {
        const healthCandidate = buildOverallHealthAlertCandidate(
          healthSnapshot,
          config.healthScoreThreshold
        );
        if (healthCandidate) candidates.unshift(healthCandidate);
      }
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
      const editorRecipients = parseEditorRecipientEmails(config);
      const healthAlertsCreated = created.filter(
        (a) => a.dedupeKey.startsWith('site:overall-health:')
      );
      const otherAlertsCreated = created.filter(
        (a) => !a.dedupeKey.startsWith('site:overall-health:')
      );

      if (emailConfigured && editorRecipients.length > 0) {
        const messages: string[] = [];
        if (config.healthScoreEmailEnabled && healthAlertsCreated.length > 0 && healthSnapshot) {
          try {
            const hRes = await sendOverallHealthAlertEmail(
              editorRecipients,
              healthSnapshot,
              config.healthScoreThreshold,
              false
            );
            await Promise.all(
              healthAlertsCreated.map((a) => markSeoDropAlertEmailed(a.id, hRes.sentAt))
            );
            setAlerts((prev) =>
              prev.map((a) =>
                healthAlertsCreated.some((c) => c.id === a.id)
                  ? { ...a, emailSentAt: hRes.sentAt }
                  : a
              )
            );
            messages.push(
              `emailed ${editorRecipients.length} editor${editorRecipients.length === 1 ? '' : 's'} for health score below ${config.healthScoreThreshold}`
            );
          } catch (emailErr) {
            messages.push(
              `health email failed (${emailErr instanceof Error ? emailErr.message : 'error'})`
            );
          }
        }
        if (config.emailAlertsEnabled && config.recipientEmail && otherAlertsCreated.length > 0) {
          try {
            const emailResult = await sendDropAlertsEmail(config.recipientEmail, otherAlertsCreated);
            await Promise.all(
              otherAlertsCreated.map((a) => markSeoDropAlertEmailed(a.id, emailResult.sentAt))
            );
            setAlerts((prev) =>
              prev.map((a) =>
                otherAlertsCreated.some((c) => c.id === a.id)
                  ? { ...a, emailSentAt: emailResult.sentAt }
                  : a
              )
            );
            messages.push(`emailed ${config.recipientEmail} for drop alerts`);
          } catch (emailErr) {
            messages.push(
              `drop alert email failed (${emailErr instanceof Error ? emailErr.message : 'error'})`
            );
          }
        }
        if (messages.length > 0) {
          setNotice(
            `Detected ${created.length} new alert${created.length === 1 ? '' : 's'} and ${messages.join('; ')}.`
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
              : config.healthScoreEmailEnabled && parseEditorRecipientEmails(config).length > 0
              ? `Auto (<${config.healthScoreThreshold})`
              : config.emailAlertsEnabled && config.recipientEmail
              ? 'Drop Auto-Send'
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
          {/* Overall SEO Health Score Threshold Section */}
          <div className="pt-3 border-t border-[#EAE1D8] space-y-3">
            <p className="text-xs font-semibold text-[#34312F]">
              Overall SEO Health Score Alert (Default: Below 85)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
              <label className="sm:col-span-3 space-y-1">
                <span className="text-[#5E5751] font-medium block">Health Score Threshold</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={config.healthScoreThreshold}
                  onChange={(e) =>
                    setConfig((p) => ({
                      ...p,
                      healthScoreThreshold: Math.max(1, Math.min(100, Number(e.target.value || 85))),
                    }))
                  }
                  className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg tabular-nums"
                />
              </label>
              <label className="sm:col-span-9 space-y-1">
                <span className="text-[#5E5751] font-medium block">
                  Editor Recipient Emails (comma-separated, up to 10)
                </span>
                <input
                  type="text"
                  value={config.editorEmails}
                  onChange={(e) => setConfig((p) => ({ ...p, editorEmails: e.target.value }))}
                  placeholder="editor1@softlifepicks.com, editor2@softlifepicks.com (also includes Recipient Email above)"
                  className="w-full px-3 py-1.5 bg-white border border-[#DFD5CA] rounded-lg"
                />
              </label>
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#34312F] cursor-pointer">
              <input
                type="checkbox"
                checked={config.healthScoreEmailEnabled}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, healthScoreEmailEnabled: e.target.checked }))
                }
              />
              <span>
                Automatically email editors once per day when overall SEO health score drops below{' '}
                {config.healthScoreThreshold}/100
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EAE1D8]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#34312F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.emailAlertsEnabled}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, emailAlertsEnabled: e.target.checked }))
                  }
                />
                <span>Auto-email monthly drop alerts after each check</span>
              </label>
              <button
                type="button"
                disabled={sendingTestHealth}
                onClick={handleSendTestHealthEmail}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-[#DFD5CA] hover:bg-[#F3ECE6] rounded-lg text-xs font-medium text-[#34312F] disabled:opacity-50 cursor-pointer"
              >
                {sendingTestHealth ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mail className="w-3.5 h-3.5 text-[#A56572]" />
                )}
                <span>Send Test Health Email</span>
              </button>
            </div>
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
