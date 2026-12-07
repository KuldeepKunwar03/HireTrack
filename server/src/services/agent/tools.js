import { z } from 'zod';
import { config } from '../../config.js';
import { Candidate, STAGES } from '../../models/Candidate.js';
import { Job } from '../../models/Job.js';
import { Document } from '../../models/Document.js';
import { candidatePermissions } from '../../permissions/policy.js';
import { buildCandidateFilter } from '../candidateService.js';
import { searchDocuments } from '../docs/documentService.js';
import { proposeAction } from '../actionService.js';

/**
 * The assistant's tools. Read tools query live data through the same filters as the REST API.
 * Write tools only create proposals (see actionService); none of them changes data.
 *
 * Every handler returns { output, sources }:
 *   output   what the model sees (plain JSON, each record carrying a sourceId to cite)
 *   sources  what the UI can show for each sourceId (label + link or snippet)
 */

const isoDate = (d) => (d ? new Date(d).toISOString().slice(0, 10) : 'unknown');
const orUnknown = (v) => (v === null || v === undefined ? 'unknown' : v);
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stripPrefix = (id) => String(id).replace(/^cand:/, '');

function candidateSource(c) {
  return {
    id: `cand:${c._id}`,
    type: 'candidate',
    label: `${c.name}${c.job?.title ? ` · ${c.job.title}` : ''}`,
    candidateId: String(c._id),
  };
}

function candidateFacts(c) {
  return {
    sourceId: `cand:${c._id}`,
    id: String(c._id),
    name: c.name,
    job: c.job?.title ?? 'unknown',
    stage: c.stage,
    noticePeriodDays: orUnknown(c.noticePeriodDays),
    availableFrom: isoDate(c.availableFrom),
    experienceYears: orUnknown(c.experienceYears),
    expectedSalaryLakhsPerYear: c.expectedSalary != null ? c.expectedSalary / 1e5 : 'unknown',
    currentCompany: c.currentCompany || 'unknown',
    location: c.location || 'unknown',
    skills: c.skills ?? [],
  };
}

async function findJobByTitle(title) {
  const jobs = await Job.find({ title: new RegExp(escapeRegex(title.trim()), 'i') });
  return jobs.length === 1 ? jobs[0] : null;
}

const objectIdLike = z.string().transform(stripPrefix).pipe(z.string().regex(/^[a-f\d]{24}$/i, 'not a valid candidate id'));

export const TOOLS = [
  {
    name: 'search_candidates',
    kind: 'read',
    description:
      'Search candidates in the live database. All filters are optional and combined. Use availableWithinDays for questions like "who can join soon" (it excludes hired and rejected people). Returns up to 25 candidates, each with a sourceId to cite.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Free text matched against name, email, company, skills and city.' },
        stage: { type: 'string', enum: STAGES },
        jobTitle: { type: 'string', description: 'Job title, e.g. "Frontend Engineer". Use list_jobs to see titles.' },
        availableWithinDays: { type: 'integer', description: 'Only people who could join within this many days from today.' },
        skills: { type: 'array', items: { type: 'string' }, description: 'Candidates must have all of these skills.' },
        minExperienceYears: { type: 'number' },
      },
    },
    schema: z.object({
      text: z.string().max(100).optional(),
      stage: z.enum(STAGES).optional(),
      jobTitle: z.string().max(100).optional(),
      availableWithinDays: z.number().int().min(0).max(365).optional(),
      skills: z.array(z.string().max(40)).max(10).optional(),
      minExperienceYears: z.number().min(0).max(60).optional(),
    }),
    async run(args) {
      let job;
      if (args.jobTitle) {
        job = await findJobByTitle(args.jobTitle);
        if (!job) return { output: { count: 0, candidates: [], note: `No single job matches "${args.jobTitle}". Call list_jobs to see the exact titles.` }, sources: [] };
      }
      const filter = buildCandidateFilter({
        q: args.text,
        stage: args.stage,
        job: job?._id,
        availableWithinDays: args.availableWithinDays,
        skills: args.skills,
        minExperience: args.minExperienceYears,
      });
      const sort = args.availableWithinDays !== undefined ? { availableFrom: 1, name: 1 } : { name: 1 };
      const found = await Candidate.find(filter).populate('job', 'title').sort(sort).limit(25);
      return {
        output: {
          count: found.length,
          candidates: found.map(candidateFacts),
          ...(found.length === 0 && { note: 'No candidates match these filters.' }),
        },
        sources: found.map(candidateSource),
      };
    },
  },

  {
    name: 'get_candidate',
    kind: 'read',
    description:
      'Get one candidate in full (contact details, notes, stage history, and what the current user is allowed to change). Pass the id from a search, or a name.',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Candidate id (the "id" field, or a cand: sourceId).' },
        name: { type: 'string', description: 'Full or partial name, if you have no id.' },
      },
    },
    schema: z.object({ id: objectIdLike.optional(), name: z.string().max(100).optional() }).refine((a) => a.id || a.name, 'Give an id or a name'),
    async run(args, { user }) {
      let matches;
      if (args.id) {
        const one = await Candidate.findById(args.id).populate('job', 'title owner');
        matches = one ? [one] : [];
      } else {
        matches = await Candidate.find({ name: new RegExp(escapeRegex(args.name.trim()), 'i') }).populate('job', 'title owner').limit(10);
      }
      if (matches.length === 0) return { output: { found: false, note: 'No candidate found.' }, sources: [] };
      if (matches.length > 1) {
        return {
          output: { found: false, note: 'Several candidates match. Ask the user which one they mean.', matches: matches.map(candidateFacts) },
          sources: matches.map(candidateSource),
        };
      }
      const c = matches[0];
      const permissions = candidatePermissions(user, c);
      return {
        output: {
          found: true,
          candidate: {
            ...candidateFacts(c),
            email: c.email || 'unknown',
            phone: c.phone || 'unknown',
            source: c.source || 'unknown',
            notes: c.notes.slice(-5).map((n) => ({ text: n.text, by: n.authorName, on: isoDate(n.createdAt) })),
            stageHistory: c.stageHistory.map((h) => ({ from: h.from, to: h.to, by: h.byName, on: isoDate(h.at), reason: h.reason })),
            currentUserMay: { moveStage: permissions.moveStage, addNote: permissions.addNote },
          },
        },
        sources: [candidateSource(c)],
      };
    },
  },

  {
    name: 'list_jobs',
    kind: 'read',
    description: 'List every job with its owner, status and how many candidates are in each stage.',
    parameters: { type: 'object', properties: {} },
    schema: z.object({}),
    async run() {
      const jobs = await Job.find().populate('owner', 'name').sort({ title: 1 });
      const counts = await Candidate.aggregate([{ $group: { _id: { job: '$job', stage: '$stage' }, n: { $sum: 1 } } }]);
      const countsFor = (jobId) =>
        Object.fromEntries(STAGES.map((s) => [s, counts.find((c) => String(c._id.job) === String(jobId) && c._id.stage === s)?.n ?? 0]));
      return {
        output: {
          jobs: jobs.map((j) => ({
            sourceId: `job:${j._id}`,
            title: j.title,
            department: j.department,
            location: j.location,
            status: j.status,
            owner: j.owner?.name ?? 'unknown',
            candidatesByStage: countsFor(j._id),
          })),
        },
        sources: jobs.map((j) => ({ id: `job:${j._id}`, type: 'job', label: j.title, jobId: String(j._id) })),
      };
    },
  },

  {
    name: 'search_policy_documents',
    kind: 'read',
    description:
      "Semantic search over the company's uploaded hiring policy documents. Returns the most relevant passages with sourceIds. If it returns no passages, the policy doesn't cover the question: say you don't know.",
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'The policy question, in plain words.' } },
      required: ['query'],
    },
    schema: z.object({ query: z.string().min(2).max(300) }),
    async run({ query }, { embedder }) {
      if ((await Document.countDocuments()) === 0) {
        return { output: { passages: [], note: 'No policy documents have been uploaded yet.' }, sources: [] };
      }
      const passages = await searchDocuments(query, { embedder, k: 4, minScore: config.docMinScore });
      return {
        output: {
          passages: passages.map((p) => ({ sourceId: p.sourceId, document: p.filename, section: p.heading, text: p.text })),
          ...(passages.length === 0 && { note: 'No passage in the policy documents is relevant to this question.' }),
        },
        sources: passages.map((p) => ({
          id: p.sourceId,
          type: 'document',
          label: `${p.filename}${p.heading ? ` · ${p.heading}` : ''}`,
          documentId: p.documentId,
          index: p.index,
          snippet: p.text,
          score: p.score,
        })),
      };
    },
  },

  {
    name: 'propose_stage_change',
    kind: 'propose',
    description:
      'Propose moving a candidate to another stage. This does NOT change anything: it creates a proposal that the user must approve with a button. Returns not_permitted (with a reason) if the user may not make this change.',
    parameters: {
      type: 'object',
      properties: {
        candidateId: { type: 'string', description: 'The candidate id from a lookup.' },
        toStage: { type: 'string', enum: STAGES },
        reason: { type: 'string', description: 'Short reason, from what the user said.' },
      },
      required: ['candidateId', 'toStage'],
    },
    schema: z.object({ candidateId: objectIdLike, toStage: z.enum(STAGES), reason: z.string().max(300).optional() }),
    async run({ candidateId, toStage, reason }, { user }) {
      const result = await proposeAction(user, 'stage_change', candidateId, { toStage, ...(reason && { reason }) });
      return proposalResult(result);
    },
  },

  {
    name: 'propose_add_note',
    kind: 'propose',
    description:
      "Propose adding a note to a candidate's record. This does NOT change anything: the user must approve it with a button. Returns not_permitted (with a reason) if the user may not do this.",
    parameters: {
      type: 'object',
      properties: {
        candidateId: { type: 'string', description: 'The candidate id from a lookup.' },
        note: { type: 'string', description: 'The note text.' },
      },
      required: ['candidateId', 'note'],
    },
    schema: z.object({ candidateId: objectIdLike, note: z.string().trim().min(1).max(2000) }),
    async run({ candidateId, note }, { user }) {
      return proposalResult(await proposeAction(user, 'add_note', candidateId, { note }));
    },
  },
];

function proposalResult(result) {
  const { action, ...forModel } = result;
  return { output: forModel, sources: [], pendingAction: action };
}

export const TOOL_DECLARATIONS = TOOLS.map(({ name, description, parameters }) => ({ name, description, parameters }));
