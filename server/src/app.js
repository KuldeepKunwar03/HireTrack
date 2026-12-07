import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { errorHandler } from './middleware/error.js';
import { authRouter, usersRouter } from './routes/auth.js';
import { jobsRouter } from './routes/jobs.js';
import { candidatesRouter } from './routes/candidates.js';
import { auditRouter } from './routes/audit.js';
import { importRouter } from './routes/import.js';
import { documentsRouter } from './routes/documents.js';
import { localEmbedder } from './services/docs/embedder.js';
import { createGeminiLlm } from './services/agent/llm.js';
import { chatRouter } from './routes/chat.js';
import { actionsRouter } from './routes/actions.js';

const CLIENT_INDEX = fileURLToPath(new URL('../../client/dist/index.html', import.meta.url));

/**
 * @param {object} [deps] swappable dependencies (tests pass fakes):
 *   embedder  { embed(texts) → number[][] }       used for document search
 *   llm       { name, generate({ system, history, tools }) }  the chat model
 */
export function createApp(deps = {}) {
  const app = express();
  app.locals.deps = {
    embedder: deps.embedder ?? localEmbedder,
    llm: deps.llm ?? createGeminiLlm(config.gemini),
  };

  app.use(cors({ origin: config.clientOrigin }));
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/candidates', candidatesRouter);
  app.use('/api/audit', auditRouter);
  app.use('/api/import', importRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/chat', chatRouter);
  app.use('/api/actions', actionsRouter);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // In production the API also serves the built React app (npm run build), so one process runs it all.
  if (fs.existsSync(CLIENT_INDEX)) {
    app.use(express.static(path.dirname(CLIENT_INDEX)));
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(CLIENT_INDEX) : next()));
  }

  app.use(errorHandler);
  return app;
}
