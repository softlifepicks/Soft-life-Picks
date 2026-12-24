export type ReadingPaceId = 'mindful' | 'normal' | 'brisk';

export interface ReadingPaceOption {
  id: ReadingPaceId;
  label: string;
  shortLabel: string;
  wpm: number;
  description: string;
}

export const READING_PACE_OPTIONS: ReadingPaceOption[] = [
  {
    id: 'mindful',
    label: 'Slow & Mindful',
    shortLabel: 'Slow',
    wpm: 150,
    description: 'Unrushed reading for deeper reflection',
  },
  {
    id: 'normal',
    label: 'Comfortable',
    shortLabel: 'Normal',
    wpm: 200,
    description: 'Balanced editorial reading rhythm',
  },
  {
    id: 'brisk',
    label: 'Brisk Scan',
    shortLabel: 'Brisk',
    wpm: 275,
    description: 'Quick overview of key takeaways',
  },
];

export const READING_PACE_MAP: Record<ReadingPaceId, ReadingPaceOption> = {
  mindful: READING_PACE_OPTIONS[0],
  normal: READING_PACE_OPTIONS[1],
  brisk: READING_PACE_OPTIONS[2],
};

export const READING_PACE_STORAGE_KEY = 'slp_reading_pace_v1';
export const READING_PACE_CHANGED_EVENT = 'slp-reading-pace-changed';

export function isValidReadingPace(value: unknown): value is ReadingPaceId {
  return value === 'mindful' || value === 'normal' || value === 'brisk';
}

export function loadReadingPace(): ReadingPaceId {
  if (typeof window === 'undefined') return 'normal';
  try {
    const raw = window.localStorage.getItem(READING_PACE_STORAGE_KEY);
    return isValidReadingPace(raw) ? raw : 'normal';
  } catch {
    return 'normal';
  }
}

export function saveReadingPace(pace: ReadingPaceId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(READING_PACE_STORAGE_KEY, pace);
    window.dispatchEvent(new CustomEvent(READING_PACE_CHANGED_EVENT, { detail: pace }));
  } catch {
    // Ignore storage quota or restricted iframe errors
  }
}

export function calculateReadingMinutes(wordCount: number, pace: ReadingPaceId): number {
  const safeWords = Math.max(0, wordCount);
  if (safeWords === 0) return 1;
  const wpm = READING_PACE_MAP[pace]?.wpm || 200;
  return Math.max(1, Math.ceil(safeWords / wpm));
}

export function calculateRemainingMinutes(totalMinutes: number, ratio: number): number {
  const clamped = Math.min(1, Math.max(0, ratio));
  if (clamped >= 0.985) return 0;
  return Math.max(1, Math.ceil(Math.max(1, totalMinutes) * (1 - clamped)));
}

export function formatRemainingLabel(totalMinutes: number, ratio: number): string {
  const clamped = Math.min(1, Math.max(0, ratio));
  if (clamped >= 0.985) return 'Finished reading';
  const rem = calculateRemainingMinutes(totalMinutes, clamped);
  return rem === 1 ? '1 min left' : `${rem} min left`;
}
