import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { Document, DocChunk } from '../models/Document.js';
import { requireAuth } from '../middleware/auth.js';
import { can } from '../permissions/policy.js';
import { deleteDocument, ingestDocument, searchDocuments } from '../services/docs/documentService.js';
import { objectId } from '../validation/schemas.js';
import { badRequest, notFound } from '../utils/httpError.js';

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

documentsRouter.get('/', async (req, res) => {
  const documents = await Document.find().sort({ createdAt: -1 });
  res.json({
    documents,
    can: { upload: can(req.user, 'document:upload').allowed, delete: can(req.user, 'document:delete').allowed },
  });
});

// Lets people see exactly what the assistant would retrieve for a question, with scores.
documentsRouter.get('/search', async (req, res) => {
  const { q } = z.object({ q: z.string().trim().min(2).max(300) }).parse(req.query);
  const passages = await searchDocuments(q, {
    embedder: req.app.locals.deps.embedder,
    k: 5,
    minScore: config.docMinScore,
  });
  res.json({ passages, minScore: config.docMinScore });
});

documentsRouter.get('/:id', async (req, res) => {
  const document = await Document.findById(objectId.parse(req.params.id));
  if (!document) throw notFound('Document');
  const chunks = await DocChunk.find({ document: document._id }, 'index heading text').sort({ index: 1 });
  res.json({ document, chunks });
});

documentsRouter.post('/', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Attach a file in the "file" field');
  const document = await ingestDocument({
    user: req.user,
    buffer: req.file.buffer,
    filename: req.file.originalname,
    mimeType: req.file.mimetype,
    embedder: req.app.locals.deps.embedder,
  });
  res.status(201).json({ document });
});

documentsRouter.delete('/:id', async (req, res) => {
  await deleteDocument(req.user, objectId.parse(req.params.id));
  res.status(204).end();
});
