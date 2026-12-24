const EM_DASH_ENTITY_TEST_RE = /&mdash;|&#8212;|&#x2014;/i;
const EM_DASH_ENTITY_REPLACE_RE = /&mdash;|&#8212;|&#x2014;/gi;

/**
 * Replaces em dashes (U+2014 and HTML entities) in prose copy with natural punctuation.
 * Safe to call repeatedly; returns the original string unchanged when no em dash is present.
 */
export function stripEmDashes(input: string): string {
  if (!input) return input;
  if (!input.includes('\u2014') && !EM_DASH_ENTITY_TEST_RE.test(input)) {
    return input;
  }
  return input
    .replace(EM_DASH_ENTITY_REPLACE_RE, '\u2014')
    .replace(/([.!?;:,])\s*\u2014\s*/g, '$1 ')
    .replace(/^\s*\u2014\s*/g, '')
    .replace(/\s*\u2014\s*$/g, '')
    .replace(/\s*\u2014\s*/g, ', ');
}

export function stripEmDashesFromList(items?: string[]): string[] | undefined {
  if (!items) return items;
  let changed = false;
  const next = items.map((item) => {
    const cleaned = stripEmDashes(item);
    if (cleaned !== item) changed = true;
    return cleaned;
  });
  return changed ? next : items;
}
