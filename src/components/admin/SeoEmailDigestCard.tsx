import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Mail,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import {
  fetchSeoDigestStatus,
  saveSeoDigestConfig,
  sendSeoDigestNow,
  type SeoDigestState,
} from '../../lib/seoDigest';

const DAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not scheduled';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getGradeBadgeClass(grade: string): string {
  if (grade.startsWith('A')) return 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]';
  if (grade.startsWith('B')) return 'bg-[#FAF7F4] border-[#E5DBD1] text-[#34312F]';
  if (grade.startsWith('C')) return 'bg-[#FFFBF2] border-[#EAD7B1] text-[#6B4F1D]';
  return 'bg-[#FDF2F2] border-[#F1D5D5] text-[#9E3535]';
}

export function SeoEmailDigestCard() {
  const [state, setState] = useState<SeoDigestState | null>(null);
  const [emailProviderConfigured, setEmailProviderConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable form state
  const [recipientEmail, setRecipientEmail] = useState('team.monirretoucher@gmail.com');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [hourUtc, setHourUtc] = useState(9);
  const [onlyWhenWarnings, setOnlyWhenWarnings] = useState(false);

  const syncFromState = (s: SeoDigestState) => {
    setState(s);
    setRecipientEmail(s.recipientEmail);
    setDayOfWeek(s.dayOfWeek);
    setHourUtc(s.hourUtc);
    setOnlyWhenWarnings(s.onlyWhenWarnings);
  };

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetchSeoDigestStatus();
      syncFromState(resp.state);
      setEmailProviderConfigured(resp.emailProviderConfigured);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load weekly email summary schedule.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSave = async (nextEnabled?: boolean) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const enabledValue = typeof nextEnabled === 'boolean' ? nextEnabled : Boolean(state?.enabled);
      const resp = await saveSeoDigestConfig({
        enabled: enabledValue,
        recipientEmail: recipientEmail.trim(),
        dayOfWeek,
        hourUtc,
        onlyWhenWarnings,
      });
      syncFromState(resp.state);
      setEmailProviderConfigured(resp.emailProviderConfigured);
      setNotice(
        enabledValue
          ? `Weekly SEO summary scheduled for ${DAY_LABELS[resp.state.dayOfWeek]}s at ${String(resp.state.hourUtc).padStart(2, '0')}:00 UTC.`
          : 'Weekly SEO email summary paused.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendNow = async () => {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await sendSeoDigestNow();
      syncFromState(resp.state);
      setEmailProviderConfigured(resp.emailProviderConfigured);
      if (resp.state.lastStatus === 'sent') {
        setNotice(`Test SEO summary emailed to ${resp.state.recipientEmail}.`);
      } else if (resp.state.lastStatus === 'logged') {
        setNotice(
          'Latest SEO summary generated and saved below. Add RESEND_API_KEY in Settings > Secrets to enable live email delivery.'
        );
      } else if (resp.state.lastStatus === 'error') {
        setError(resp.state.lastError || 'Failed to send summary email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send test summary.');
    } finally {
      setSending(false);
    }
  };

  const enabled = Boolean(state?.enabled);
  const summary = state?.lastSummary;

  return (
    <div className="bg-[#FAF7F4] border border-[#E5DBD1] rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-white border border-[#EAE1D8] flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4 text-[#A56572]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-serif text-lg font-semibold text-[#34312F]">
                Weekly Automated Email Summary
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                  enabled
                    ? 'bg-[#F4F8F4] border-[#D4E4D4] text-[#2D5F36]'
                    : 'bg-white border-[#EAE1D8] text-[#7B736C]'
                }`}
              >
                {enabled
                  ? `Active · ${DAY_LABELS[state?.dayOfWeek ?? 1].slice(0, 3)} ${String(state?.hourUtc ?? 9).padStart(2, '0')}:00 UTC`
                  : 'Paused'}
              </span>
            </div>
            <p className="text-xs text-[#7B736C] mt-0.5">
              Automatically emails a weekly snapshot of your overall SEO grade, broken internal links, missing meta descriptions, and alt text warnings.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={sending || loading}
            onClick={() => void handleSendNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#DFD5CA] text-xs font-medium text-[#34312F] hover:border-[#A56572] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {sending ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#A56572]" />
            ) : (
              <Send className="w-3.5 h-3.5 text-[#A56572]" />
            )}
            <span>{sending ? 'Sending…' : 'Send Test Summary'}</span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Toggle weekly automated SEO email summary"
            disabled={saving || loading}
            onClick={() => void handleSave(!enabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
              enabled
                ? 'bg-[#34312F] border-[#34312F]'
                : 'bg-[#EAE1D8] border-[#DFD5CA]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                enabled ? 'translate-x-5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Provider note when Resend key is not yet set */}
      {!loading && !emailProviderConfigured && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#FFFBF2] border border-[#EAD7B1] text-[11px] text-[#6B4F1D]">
          Email delivery is ready to activate: weekly summaries are calculated and saved below on schedule. Add <strong className="font-semibold">RESEND_API_KEY</strong> (and optional <strong className="font-semibold">SEO_DIGEST_FROM_EMAIL</strong>) in <strong className="font-semibold">Settings &gt; Secrets</strong> to deliver emails automatically to your inbox.
        </div>
      )}

      {error && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#FDF2F2] border border-[#F1D5D5] flex items-start justify-between gap-2 text-xs text-[#9E3535]">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#F4F8F4] border border-[#D4E4D4] flex items-start justify-between gap-2 text-xs text-[#2D5F36]">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer shrink-0">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Schedule Controls */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
        className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end pt-1"
      >
        <div className="md:col-span-5">
          <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
            Recipient Email
          </label>
          <input
            type="email"
            required
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            placeholder="you@softlifepicks.com"
            className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          />
        </div>

        <div className="md:col-span-3">
          <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
            Send Day
          </label>
          <select
            value={dayOfWeek}
            onChange={(e) => setDayOfWeek(Number(e.target.value))}
            className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          >
            {DAY_LABELS.map((label, idx) => (
              <option key={label} value={idx}>
                Every {label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-[#5E5751] mb-1">
            Time (UTC)
          </label>
          <select
            value={hourUtc}
            onChange={(e) => setHourUtc(Number(e.target.value))}
            className="w-full px-3 py-2 bg-white border border-[#DFD5CA] rounded-lg text-xs text-[#34312F] focus:outline-none focus:border-[#A56572]"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={saving || loading}
            className="w-full px-4 py-2 rounded-lg bg-[#34312F] hover:bg-[#4B4643] text-white text-xs font-medium disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>

        <div className="md:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-[#5E5751] cursor-pointer">
            <input
              type="checkbox"
              checked={onlyWhenWarnings}
              onChange={(e) => setOnlyWhenWarnings(e.target.checked)}
              className="accent-[#A56572]"
            />
            <span>Only send when broken links or SEO warnings exist</span>
          </label>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6B645E]">
            <span>
              <strong className="font-medium text-[#34312F]">Last run:</strong>{' '}
              {state?.lastSentAt ? formatDateTime(state.lastSentAt) : 'Never'}
            </span>
            <span>
              <strong className="font-medium text-[#34312F]">Next run:</strong>{' '}
              {enabled ? formatDateTime(state?.nextRunAt || null) : 'Paused'}
            </span>
          </div>
        </div>
      </form>

      {/* Latest Generated Summary Snapshot */}
      {summary && (
        <div className="pt-3 border-t border-[#EAE1D8] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className={`px-2.5 py-1 rounded-full border font-semibold tabular-nums ${getGradeBadgeClass(summary.grade)}`}>
              Grade {summary.grade} · {summary.score}/100
            </span>
            <span className="text-[#5E5751] tabular-nums">
              {summary.brokenLinks} broken {summary.brokenLinks === 1 ? 'link' : 'links'}
            </span>
            <span className="text-[#DFD5CA]">•</span>
            <span className="text-[#5E5751] tabular-nums">
              {summary.missingMetaDescriptions} missing meta
            </span>
            <span className="text-[#DFD5CA]">•</span>
            <span className="text-[#5E5751] tabular-nums">
              {summary.missingAltCount} missing alt
            </span>
          </div>
          <span className="text-[10px] text-[#7B736C] capitalize">
            Status: {state?.lastStatus || 'ready'}
          </span>
        </div>
      )}
    </div>
  );
}
