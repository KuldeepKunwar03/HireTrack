// A tiny deterministic stand-in for the real embedding model: hashed bag of words, normalised.
// Texts that share words get similar vectors, which is all the retrieval tests need,
// and it avoids downloading and running a neural network in CI.
const DIMS = 256;
const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'and', 'or', 'is', 'are', 'for', 'in', 'on', 'our', 'we', 'what', 'how', 'do', 'does', 'it', 'be', 'by', 'with', 'can', 'up']);

function hash(word) {
  let h = 2166136261;
  for (const ch of word) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Math.abs(h) % DIMS;
}

function vectorize(text) {
  const v = new Array(DIMS).fill(0);
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (!STOP.has(word)) v[hash(word)] += 1;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export const fakeEmbedder = {
  async embed(texts) {
    return texts.map(vectorize);
  },
};
