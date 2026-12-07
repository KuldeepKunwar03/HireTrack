import { Router } from 'express';
import { Job } from '../models/Job.js';
import { Candidate, STAGES } from '../models/Candidate.js';
import { User } from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { assertCan, jobPermissions } from '../permissions/policy.js';
import { jobCreate, jobUpdate, objectId } from '../validation/schemas.js';
import { badRequest, forbidden, notFound } from '../utils/httpError.js';
import { audit } from '../services/auditService.js';

export const jobsRouter = Router();
jobsRouter.use(requireAuth);

/** Candidate counts per stage for each job, e.g. { <jobId>: { applied: 3, interview: 1 } }. */
async function stageCounts(jobIds) {
  const rows = await Candidate.aggregate([
    { $match: { job: { $in: jobIds } } },
    { $group: { _id: { job: '$job', stage: '$stage' }, count: { $sum: 1 } } },
  ]);
  const counts = {};
  for (const { _id, count } of rows) {
    const key = String(_id.job);
    counts[key] ??= Object.fromEntries(STAGES.map((s) => [s, 0]));
    counts[key][_id.stage] = count;
  }
  return counts;
}

function present(user, job, counts) {
  const empty = Object.fromEntries(STAGES.map((s) => [s, 0]));
  return { ...job.toJSON(), stageCounts: counts?.[String(job._id)] ?? empty, can: jobPermissions(user, job) };
}

jobsRouter.get('/', async (req, res) => {
  const jobs = await Job.find().populate('owner', 'name email role').sort({ status: -1, title: 1 });
  const counts = await stageCounts(jobs.map((j) => j._id));
  res.json({ jobs: jobs.map((j) => present(req.user, j, counts)) });
});

jobsRouter.get('/:id', async (req, res) => {
  const job = await Job.findById(objectId.parse(req.params.id)).populate('owner', 'name email role');
  if (!job) throw notFound('Job');
  const counts = await stageCounts([job._id]);
  res.json({ job: present(req.user, job, counts) });
});

async function resolveOwner(user, requestedOwner) {
  if (!requestedOwner || String(requestedOwner) === String(user._id)) return user._id;
  if (user.role !== 'admin') throw forbidden('Only an admin can assign a job to someone else.');
  const owner = await User.findById(requestedOwner);
  if (!owner || owner.role === 'viewer') throw badRequest('A job owner must be an admin or recruiter.');
  return owner._id;
}

jobsRouter.post('/', async (req, res) => {
  const input = jobCreate.parse(req.body);
  assertCan(req.user, 'job:create');
  const owner = await resolveOwner(req.user, input.owner);
  const job = await Job.create({ ...input, owner });
  await audit(req.user, 'job.create', job, { entityType: 'job', summary: `Created job ${job.title}` });
  await job.populate('owner', 'name email role');
  res.status(201).json({ job: present(req.user, job) });
});

jobsRouter.patch('/:id', async (req, res) => {
  const patch = jobUpdate.parse(req.body);
  const job = await Job.findById(objectId.parse(req.params.id));
  if (!job) throw notFound('Job');
  assertCan(req.user, 'job:update', { job });
  if (patch.owner) patch.owner = await resolveOwner(req.user, patch.owner);

  const before = Object.fromEntries(Object.keys(patch).map((k) => [k, job.get(k)]));
  job.set(patch);
  await job.save();
  await audit(req.user, 'job.update', job, {
    entityType: 'job',
    summary: `Updated ${Object.keys(patch).join(', ')} on ${job.title}`,
    before,
    after: patch,
  });
  await job.populate('owner', 'name email role');
  const counts = await stageCounts([job._id]);
  res.json({ job: present(req.user, job, counts) });
});
