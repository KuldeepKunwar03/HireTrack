import path from 'node:path';
import { Document, DocChunk } from '../../models/Document.js';
import { badRequest, notFound } from '../../utils/httpError.js';
import { assertCan } from '../../permissions/policy.js';
import { audit } from '../auditService.js';
import { chunkText, embeddingText } from './chunker.js';

export const ALLOWED_EXTENSIONS = ['.pdf', '.md', '.markdown', '.txt'];

export async function extractText(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw badRequest(`Upload a PDF, Markdown or text file (got "${ext || 'no extension'}")`);
  }
  if (ext === '.pdf') {
    const { extractText: extractPdf } = await import('unpdf');
    try {
      const { text } = await extractPdf(new Uint8Array(buffer), { mergePages: false });
      // Keep page breaks as paragraph breaks so chunks don't run across pages.
      return text.join('\n\n');
    } catch {
      throw badRequest('Could not read this PDF. Is it password-protected or scanned?');
    }
  }
  return buffer.toString('utf8');
}

/** Extract → chunk → embed → store. Replaces an existing document with the same filename. */
export async function ingestDocument({ user, buffer, filename, mimeType, embedder }) {
  assertCan(user, 'document:upload');
  const text = (await extractText(buffer, filename)).trim();
  if (text.length < 20) throw badRequest('This document has no readable text');

  const chunks = chunkText(text);
  const vectors = await embedder.embed(chunks.map(embeddingText));

  const existing = await Document.findOne({ filename });
  if (existing) await deleteDocumentData(existing._id);

  const document = await Document.create({
    filename,
    mimeType,
    size: buffer.length,
    charCount: text.length,
    chunkCount: chunks.length,
    uploadedBy: user._id,
    uploadedByName: user.name,
  });
  await DocChunk.insertMany(chunks.map((c, i) => ({ ...c, document: document._id, embedding: vectors[i] })));
  await audit(user, existing ? 'document.replace' : 'document.upload', document, {
    entityType: 'document',
    summary: `${existing ? 'Replaced' : 'Uploaded'} ${filename} (${chunks.length} passages)`,
  });
  return document;
}

async function deleteDocumentData(documentId) {
  await DocChunk.deleteMany({ document: documentId });
  await Document.deleteOne({ _id: documentId });
}

export async function deleteDocument(user, id) {
  assertCan(user, 'document:delete');
  const document = await Document.findById(id);
  if (!document) throw notFound('Document');
  await deleteDocumentData(document._id);
  await audit(user, 'document.delete', document, { entityType: 'document', summary: `Deleted ${document.filename}` });
}

const dot = (a, b) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/**
 * Semantic search over every uploaded document. Vectors are normalised, so the dot product is
 * the cosine similarity. Passages under `minScore` are dropped: returning nothing is better
 * than returning something unrelated, because the assistant must then say it doesn't know.
 * A linear scan is fine at this scale (hundreds of passages); see README for scaling options.
 */
export async function searchDocuments(query, { embedder, k = 4, minScore = 0.3 }) {
  const [queryVector] = await embedder.embed([query]);
  const chunks = await DocChunk.find({}, 'document index heading text embedding').populate('document', 'filename');

  return chunks
    .filter((c) => c.document) // ignore orphans
    .map((c) => ({ chunk: c, score: dot(queryVector, c.embedding) }))
    .filter(({ score }) => score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map(({ chunk, score }) => ({
      sourceId: `doc:${chunk.document._id}#${chunk.index}`,
      documentId: String(chunk.document._id),
      filename: chunk.document.filename,
      heading: chunk.heading,
      index: chunk.index,
      text: chunk.text,
      score: Math.round(score * 1000) / 1000,
    }));
}
