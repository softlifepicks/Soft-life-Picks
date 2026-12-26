import { auth } from './firebase';

export interface SeoDigestTopWarning {
  title: string;
  issue: string;
  category: 'links' | 'meta' | 'alt';
}

export interface SeoDigestSummary {
  grade: string;
  score: number;
  label: string;
  checkedArticles: number;
  brokenLinks: number;
  missingMetaDescriptions: number;
  missingAltCount: number;
  optimalDensityCount: number;
  topWarnings: SeoDigestTopWarning[];
  generatedAt: string;
}

export interface SeoDigestState {
  enabled: boolean;
  recipientEmail: string;
  dayOfWeek: number;
  hourUtc: number;
  onlyWhenWarnings: boolean;
  lastSentAt: string | null;
  nextRunAt: string | null;
  lastStatus: 'sent' | 'logged' | 'skipped' | 'error' | null;
  lastError: string | null;
  lastSummary: SeoDigestSummary | null;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface SeoDigestStatusResponse {
  state: SeoDigestState;
  running: boolean;
  emailProviderConfigured: boolean;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in again to manage weekly SEO email summaries.');
  }
  const idToken = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  };
}

async function parseErrorMessage(resp: Response, fallback: string): Promise<string> {
  try {
    const json = (await resp.json()) as { error?: string };
    if (json?.error) return json.error;
  } catch {
    // Use fallback message
  }
  return fallback;
}

export async function fetchSeoDigestStatus(): Promise<SeoDigestStatusResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/seo/digest/status', { headers });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, `Failed to load SEO email schedule (HTTP ${resp.status}).`));
  }
  return (await resp.json()) as SeoDigestStatusResponse;
}

export async function saveSeoDigestConfig(config: {
  enabled: boolean;
  recipientEmail: string;
  dayOfWeek: number;
  hourUtc: number;
  onlyWhenWarnings: boolean;
}): Promise<SeoDigestStatusResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/seo/digest/config', {
    method: 'POST',
    headers,
    body: JSON.stringify(config),
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, `Failed to save SEO email schedule (HTTP ${resp.status}).`));
  }
  return (await resp.json()) as SeoDigestStatusResponse;
}

export async function sendSeoDigestNow(): Promise<SeoDigestStatusResponse> {
  const headers = await getAuthHeaders();
  const resp = await fetch('/api/seo/digest/send-now', {
    method: 'POST',
    headers,
  });
  if (!resp.ok) {
    throw new Error(await parseErrorMessage(resp, `Failed to send SEO summary (HTTP ${resp.status}).`));
  }
  return (await resp.json()) as SeoDigestStatusResponse;
}
