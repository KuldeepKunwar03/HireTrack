/**
 * The model cites facts with source ids like [cand:<id>] or [doc:<id>#<n>]. This keeps only ids
 * that tools actually returned during this turn (a citation the model invented is removed, never
 * shown), numbers them in order of first use, and returns the matching source list.
 */

const ID = String.raw`(?:cand|job):[a-f\d]{24}|doc:[a-f\d]{24}#\d+`;
const BRACKETED = /\[([^\]\n]{1,400})\]/g; // bounded, so it stays linear on any input
const ID_IN_TEXT = new RegExp(String.raw`\b(?:${ID})`, 'g');
const LOOKS_LIKE_ID = /\b(?:cand|job|doc):/;

export function resolveCitations(text, knownSources) {
  const numberFor = new Map();
  let dropped = 0;

  const numberOf = (id) => {
    if (!knownSources.has(id)) {
      dropped += 1;
      return null;
    }
    if (!numberFor.has(id)) numberFor.set(id, numberFor.size + 1);
    return numberFor.get(id);
  };

  // 1. Bracketed citations, possibly several in one bracket: [cand:a, cand:b]
  let out = String(text ?? '').replace(BRACKETED, (whole, inner) => {
    if (!LOOKS_LIKE_ID.test(inner)) return whole; // an ordinary bracket, e.g. a Markdown link
    const ids = inner.match(ID_IN_TEXT) ?? [];
    const numbers = [...new Set(ids.map(numberOf).filter(Boolean))];
    if (!ids.length) dropped += 1; // malformed id
    return numbers.map((n) => `[${n}]`).join('');
  });

  // 2. Bare ids the model forgot to bracket.
  out = out.replace(ID_IN_TEXT, (id) => {
    const n = numberOf(id);
    return n ? `[${n}]` : '';
  });

  // Tidy spaces left behind by removed citations.
  out = out.replace(/(\S) {2,}/g, '$1 ').replace(/ +([.,;:!?])/g, '$1').trim();

  const sources = [...numberFor.entries()].map(([id, n]) => ({ n, ...knownSources.get(id) }));
  return { text: out, sources, droppedCitations: dropped };
}
