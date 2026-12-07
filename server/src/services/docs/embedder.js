/**
 * Local sentence embeddings with transformers.js (all-MiniLM-L6-v2, 384 dimensions).
 * Runs on the CPU inside Node, so document search needs no extra API key or service.
 * The model (~23 MB) is downloaded once on first use and cached.
 *
 * Anything with the same `embed(texts) → number[][]` shape can be swapped in (tests use a fake).
 */
const MODEL = 'Xenova/all-MiniLM-L6-v2';
let extractorPromise;

function getExtractor() {
  // Imported lazily so the API starts instantly and tests never load the ONNX runtime.
  extractorPromise ??= import('@huggingface/transformers').then(({ pipeline }) =>
    pipeline('feature-extraction', MODEL, { dtype: 'fp32' }),
  );
  return extractorPromise;
}

export const localEmbedder = {
  model: MODEL,
  async embed(texts) {
    if (!texts.length) return [];
    const extractor = await getExtractor();
    const vectors = [];
    // Small batches keep memory flat for long documents.
    for (let i = 0; i < texts.length; i += 16) {
      const output = await extractor(texts.slice(i, i + 16), { pooling: 'mean', normalize: true });
      vectors.push(...output.tolist());
    }
    return vectors;
  },
};
