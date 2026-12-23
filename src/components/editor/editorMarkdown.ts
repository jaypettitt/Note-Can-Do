/**
 * Shared inline trigger matchers used by the Note title input and Folio adapter
 * for `#tag` autocomplete and `[[` internal wiki-link suggestions.
 */

export function getInlineTagQuery(
  text: string,
): { match: string; query: string } | null {
  const m = text.match(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]*)$/);
  if (!m) return null;
  return { match: `#${m[1]}`, query: m[1].toLowerCase() };
}

export function getInlineWikiQuery(text: string): { query: string } | null {
  const m = text.match(/\[\[([^\]\n]*)$/);
  if (!m) return null;
  return { query: m[1] };
}
