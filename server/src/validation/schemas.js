import { z } from 'zod';
import { STAGES } from '../models/Candidate.js';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const optionalText = (max) => z.string().trim().max(max).optional();
const optionalNumber = (max) => z.number().min(0).max(max).nullable().optional();

const candidateFields = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  // '' means "no email" (forms send empty strings)
  email: z.union([z.literal(''), z.string().trim().toLowerCase().pipe(z.email())]).optional(),
  phone: optionalText(30),
  job: objectId,
  stage: z.enum(STAGES).optional(),
  noticePeriodDays: z.number().int().min(0).max(365).nullable().optional(),
  availableFrom: z.coerce.date().nullable().optional(),
  experienceYears: optionalNumber(60),
  expectedSalary: optionalNumber(1e9),
  currentCompany: optionalText(120),
  location: optionalText(120),
  skills: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  source: optionalText(60),
});

export const candidateCreate = candidateFields.strict();

// A cleaned CSV row sent back for import. Extra preview-only keys (like jobTitle) are dropped.
export const importRow = candidateFields.extend({
  note: z.string().trim().max(2000).optional(),
});

export const importCommit = z.object({
  rows: z
    .array(z.object({ rowNumber: z.number().int().min(1), data: z.record(z.string(), z.unknown()) }))
    .min(1, 'Nothing to import')
    .max(1000, 'Import at most 1000 rows at a time'),
});

// Stage is deliberately not editable here: moves go through POST /candidates/:id/stage
// so every move is recorded in the stage history and audit log.
export const candidateUpdate = candidateFields.omit({ stage: true }).partial().strict();

export const stageMove = z.object({
  stage: z.enum(STAGES),
  reason: optionalText(300),
}).strict();

export const noteCreate = z.object({ text: z.string().trim().min(1).max(2000) }).strict();

export const candidateQuery = z.object({
  stage: z.enum(STAGES).optional(),
  job: objectId.optional(),
  availableWithinDays: z.coerce.number().int().min(0).max(365).optional(),
  q: z.string().trim().max(100).optional(),
});

export const jobCreate = z.object({
  title: z.string().trim().min(1, 'Title is required').max(120),
  department: optionalText(80),
  location: optionalText(80),
  description: optionalText(4000),
  status: z.enum(['open', 'closed']).optional(),
  owner: objectId.optional(),
}).strict();

export const jobUpdate = jobCreate.partial().strict();

export const login = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Email is required'),
  password: z.string().min(1, 'Password is required'),
});
