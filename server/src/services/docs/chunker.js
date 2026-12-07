/**
 * Splits a document into passages small enough to embed and cite precisely, without cutting
 * through the middle of a thought:
 *  - a Markdown heading always starts a new chunk, and every chunk remembers its heading
 *    (it is embedded with the text and shown next to the citation);
 *  - paragraphs are packed together up to ~`target` characters;
 *  - a paragraph longer than `max` is split on sentence boundaries;
 *  - consecutive chunks in the same section share one sentence of overlap, so a fact that
 *    straddles a boundary is still found.
 */

/** "## Notice periods" → "Notice periods"; anything else → null. */
function parseHeading(line) {
  const hashes = line.length - line.replace(/^#+/, '').length;
  if (hashes < 1 || hashes > 6 || line[hashes] !== ' ') return null;
  let end = line.length;
  while (end > hashes && line[end - 1] === '#') end--; // optional closing hashes: "## Title ##"
  const title = line.slice(hashes, end).trim();
  return title || null;
}

function splitSentences(text) {
  return text.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
}

function lastSentence(text) {
  const sentences = splitSentences(text);
  const last = sentences.at(-1);
  return last && last.length < 200 && sentences.length > 1 ? last : '';
}

export function chunkText(text, { target = 600, max = 900 } = {}) {
  const blocks = String(text)
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  const chunks = [];
  let heading = '';
  let parts = [];
  let length = 0;
  let hasNewText = false; // false while the chunk holds only the overlap carried from the last one

  const flush = ({ keepOverlap }) => {
    const body = parts.join('\n\n');
    if (hasNewText) chunks.push({ index: chunks.length, heading, text: body });
    const overlap = keepOverlap && hasNewText ? lastSentence(body) : '';
    parts = overlap ? [overlap] : [];
    length = overlap.length;
    hasNewText = false;
  };

  const add = (piece) => {
    if (hasNewText && length + piece.length > target) flush({ keepOverlap: true });
    parts.push(piece);
    length += piece.length + 2;
    hasNewText = true;
  };

  for (const block of blocks) {
    // A block may start with a heading line followed by text on the next lines.
    const lines = block.split('\n');
    const title = parseHeading(lines[0]);
    if (title) {
      flush({ keepOverlap: false });
      heading = title;
      const rest = lines.slice(1).join('\n').trim();
      if (!rest) continue;
      if (rest.length > max) splitSentences(rest).forEach(add);
      else add(rest);
      continue;
    }
    if (block.length > max) splitSentences(block).forEach(add);
    else add(block);
  }
  flush({ keepOverlap: false });
  return chunks;
}

/** What gets embedded: the heading gives short passages their context ("Referrals: ₹50,000 ..."). */
export const embeddingText = (chunk) => (chunk.heading ? `${chunk.heading}\n${chunk.text}` : chunk.text);
