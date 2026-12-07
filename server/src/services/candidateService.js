import { Candidate, CLOSED_STAGES, STAGES } from '../models/Candidate.js';
import { Job } from '../models/Job.js';
import { assertCan } from '../permissions/policy.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { audit } from './auditService.js';

/**
 * The only code that writes candidates. REST routes, the CSV import and approved AI actions
 * all come through here, so permission checks, stage history and the audit log can't be skipped.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * The date a candidate could start. An explicit date wins; otherwise it is today + notice period
 * (i.e. "if we made an offer today"). Unknown notice period means unknown availability.
 */
export function computeAvailableFrom({ noticePeriodDays, availableFrom }, now = new Date()) {
  if (availableFrom) return startOfDay(availableFrom);
  if (noticePeriodDays === null || noticePeriodDays === undefined) return null;
  return startOfDay(now.getTime() + noticePeriodDays * DAY_MS);
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Shared by the REST list endpoint and the assistant's search tool, so both see the same data. */
export function buildCandidateFilter({ stage, job, availableWithinDays, q, skills, minExperience }) {
  const filter = {};
  if (stage) filter.stage = stage;
  if (job) filter.job = job;
  if (availableWithinDays !== undefined) {
    const cutoff = startOfDay(Date.now() + availableWithinDays * DAY_MS);
    filter.availableFrom = { $lte: cutoff };
    // Someone already hired or rejected isn't "available to join".
    filter.stage = stage ?? { $nin: CLOSED_STAGES };
  }
  if (minExperience !== undefined) filter.experienceYears = { $gte: minExperience };
  if (skills?.length) {
    filter.skills = { $all: skills.map((s) => new RegExp(`^${escapeRegex(s)}$`, 'i')) };
  }
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: re }, { email: re }, { currentCompany: re }, { skills: re }, { location: re }];
  }
  return filter;
}

export async function loadCandidate(id) {
  const candidate = await Candidate.findById(id).populate('job');
  if (!candidate) throw notFound('Candidate');
  if (!candidate.job) throw conflict('This candidate is attached to a job that no longer exists.');
  return candidate;
}

async function loadJob(id) {
  const job = await Job.findById(id);
  if (!job) throw notFound('Job');
  return job;
}

/** Guards against acting on stale data (used when an AI proposal is approved later). */
function assertUnchanged(candidate, expectedUpdatedAt) {
  if (!expectedUpdatedAt) return;
  if (candidate.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) {
    throw conflict(
      `${candidate.name} was changed after this was proposed. Ask again so the assistant sees the latest data.`,
    );
  }
}

const blankToUndefined = (value) => (value === '' || value === null ? undefined : value);

export async function createCandidate(user, input, { via = 'ui' } = {}) {
  const job = await loadJob(input.job);
  assertCan(user, 'candidate:create', { job });

  const stage = input.stage || 'applied';
  const candidate = await Candidate.create({
    ...input,
    email: blankToUndefined(input.email),
    availableFrom: computeAvailableFrom(input) ?? undefined,
    stage,
    stageHistory: [{ from: null, to: stage, by: user._id, byName: user.name, via }],
  });

  await audit(user, 'candidate.create', candidate, {
    via,
    summary: `Added ${candidate.name} to ${job.title} (${stage})`,
  });
  await candidate.populate('job');
  return candidate;
}

export async function updateCandidate(user, id, patch, { via = 'ui' } = {}) {
  const candidate = await loadCandidate(id);
  assertCan(user, 'candidate:update', { candidate, job: candidate.job });

  // Moving to another job needs permission on that job too.
  if (patch.job && String(patch.job) !== String(candidate.job._id)) {
    const newJob = await loadJob(patch.job);
    assertCan(user, 'candidate:update', { candidate, job: newJob });
  }

  const current = candidate.toObject({ depopulate: true });
  const before = {};
  for (const key of Object.keys(patch)) before[key] = current[key] ?? null;

  for (const [key, value] of Object.entries(patch)) {
    candidate.set(key, blankToUndefined(value));
  }
  // Keep availability consistent with the notice period unless a date was given explicitly
  // (a new notice period, or a cleared date, both mean "today + notice").
  if (('noticePeriodDays' in patch || 'availableFrom' in patch) && !patch.availableFrom) {
    candidate.availableFrom = computeAvailableFrom({ noticePeriodDays: candidate.noticePeriodDays }) ?? undefined;
  }

  await candidate.save();
  await audit(user, 'candidate.update', candidate, {
    via,
    summary: `Updated ${Object.keys(patch).join(', ')} for ${candidate.name}`,
    before,
    after: patch,
  });
  await candidate.populate('job');
  return candidate;
}

export async function moveStage(user, id, toStage, { via = 'ui', reason, expectedUpdatedAt } = {}) {
  if (!STAGES.includes(toStage)) throw badRequest(`Unknown stage "${toStage}"`);

  const candidate = await loadCandidate(id);
  assertCan(user, 'candidate:moveStage', { candidate, job: candidate.job, toStage });
  assertUnchanged(candidate, expectedUpdatedAt);
  if (candidate.stage === toStage) throw badRequest(`${candidate.name} is already in ${toStage}.`);

  const from = candidate.stage;
  candidate.stage = toStage;
  candidate.stageHistory.push({ from, to: toStage, by: user._id, byName: user.name, via, reason });
  await candidate.save();

  await audit(user, 'candidate.stage', candidate, {
    via,
    summary: `${candidate.name}: ${from} → ${toStage}`,
    before: { stage: from },
    after: { stage: toStage, reason },
  });
  return candidate;
}

export async function addNote(user, id, text, { via = 'ui', expectedUpdatedAt } = {}) {
  const candidate = await loadCandidate(id);
  assertCan(user, 'candidate:addNote', { candidate, job: candidate.job });
  assertUnchanged(candidate, expectedUpdatedAt);

  candidate.notes.push({ text, author: user._id, authorName: user.name, via });
  await candidate.save();

  await audit(user, 'candidate.note', candidate, {
    via,
    summary: `Note on ${candidate.name}: "${text.slice(0, 80)}"`,
    after: { note: text },
  });
  return candidate;
}

export async function deleteCandidate(user, id) {
  const candidate = await loadCandidate(id);
  assertCan(user, 'candidate:delete', { candidate, job: candidate.job });
  await candidate.deleteOne();
  await audit(user, 'candidate.delete', candidate, {
    summary: `Deleted ${candidate.name}`,
    before: { name: candidate.name, email: candidate.email, job: candidate.job.title },
  });
}
