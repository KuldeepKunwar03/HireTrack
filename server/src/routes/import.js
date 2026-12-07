import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { Job } from '../models/Job.js';
import { Candidate } from '../models/Candidate.js';
import { requireAuth } from '../middleware/auth.js';
import { assertCan, can } from '../permissions/policy.js';
import { cleanCsv } from '../services/csvCleaner.js';
import { addNote, createCandidate } from '../services/candidateService.js';
import { importCommit, importRow } from '../validation/schemas.js';
import { badRequest } from '../utils/httpError.js';

export const importRouter = Router();
importRouter.use(requireAuth);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024 } });
const SAMPLE_CSV = fileURLToPath(new URL('../seed/data/messy_candidates.csv', import.meta.url));

// The deliberately messy sample file, so the import can be tried in one click.
importRouter.get('/sample', (req, res) => {
  res.download(SAMPLE_CSV, 'messy_candidates.csv');
});

/**
 * Step 1: clean the CSV and show what would happen. Nothing is saved.
 * Each row comes back with its cleaned data, every fix/assumption made, and a status.
 */
importRouter.post('/preview', upload.single('file'), async (req, res) => {
  assertCan(req.user, 'import:run');
  if (!req.file) throw badRequest('Attach a CSV file in the "file" field');
  if (!/\.csv$/i.test(req.file.originalname) && req.file.mimetype !== 'text/csv') {
    throw badRequest('Only .csv files can be imported');
  }

  const jobs = await Job.find({}, 'title owner status');
  const existingEmails = new Set(await Candidate.distinct('email'));
  const result = cleanCsv(req.file.buffer.toString('utf8'), {
    jobs,
    existingEmails,
    canAddToJob: (job) => can(req.user, 'candidate:create', { job }),
  });

  res.json({
    ...result,
    jobs: jobs.map((job) => ({
      _id: job._id,
      title: job.title,
      canAdd: can(req.user, 'candidate:create', { job }).allowed,
    })),
  });
});

function messageFor(err) {
  if (err instanceof ZodError) return err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
  if (err?.code === 11000) return 'A candidate with this email already exists';
  if (err?.status) return err.message;
  console.error(err);
  return 'Unexpected error';
}

/**
 * Step 2: import the rows the user accepted. Each row is validated and permission-checked again
 * on the server (the client could send anything), and goes through the normal candidate service.
 * One bad row doesn't stop the rest.
 */
importRouter.post('/commit', async (req, res) => {
  assertCan(req.user, 'import:run');
  const { rows } = importCommit.parse(req.body);

  const created = [];
  const failed = [];
  for (const { rowNumber, data } of rows) {
    try {
      const { note, ...fields } = importRow.parse(data);
      const candidate = await createCandidate(req.user, fields, { via: 'import' });
      if (note) await addNote(req.user, candidate._id, note, { via: 'import' });
      created.push({ rowNumber, _id: candidate._id, name: candidate.name });
    } catch (err) {
      failed.push({ rowNumber, name: data?.name ?? '', error: messageFor(err) });
    }
  }
  res.json({ created, failed });
});
