import { forbidden } from '../utils/httpError.js';

/**
 * The single place that decides who may do what.
 *
 * Every write path asks `can()`: REST routes, CSV import, and changes the AI assistant
 * proposes (checked once when proposed and again when the user approves).
 * It returns a reason with every refusal so the UI and the assistant can explain it plainly.
 *
 *   admin      everything
 *   recruiter  reads everything; changes only candidates on jobs they own;
 *              cannot delete candidates, move anyone out of "hired", or manage policy documents
 *   viewer     read-only
 */

export const READ_ACTIONS = ['job:read', 'candidate:read', 'document:read', 'chat:use'];
export const WRITE_ACTIONS = [
  'job:create',
  'job:update',
  'candidate:create',
  'candidate:update',
  'candidate:moveStage',
  'candidate:addNote',
  'candidate:delete',
  'import:run',
  'document:upload',
  'document:delete',
];

const allow = Object.freeze({ allowed: true });
const deny = (reason) => ({ allowed: false, reason });

const idOf = (value) => String(value?._id ?? value ?? '');
const ownsJob = (user, job) => Boolean(job) && idOf(job.owner) === idOf(user);

function notYourJob(job) {
  const which = job?.title ? ` "${job.title}" is owned by another recruiter.` : '';
  return deny(`Recruiters can only change candidates on jobs they own.${which}`);
}

export function can(user, action, ctx = {}) {
  if (!user) return deny('You need to log in.');
  if (READ_ACTIONS.includes(action)) return allow;
  if (!WRITE_ACTIONS.includes(action)) return deny(`Unknown action "${action}".`);

  if (user.role === 'admin') return allow;
  if (user.role === 'viewer') return deny('Viewers have read-only access.');
  if (user.role !== 'recruiter') return deny('Your account has no role.');

  const { job, candidate } = ctx;
  switch (action) {
    case 'job:create':
      return allow; // the recruiter becomes the owner
    case 'job:update':
      return ownsJob(user, job) ? allow : deny('Recruiters can only edit jobs they own.');
    case 'candidate:create':
    case 'candidate:update':
    case 'candidate:addNote':
      return ownsJob(user, job) ? allow : notYourJob(job);
    case 'candidate:moveStage':
      if (!ownsJob(user, job)) return notYourJob(job);
      if (candidate?.stage === 'hired') return deny('Only an admin can move a candidate out of Hired.');
      return allow;
    case 'candidate:delete':
      return deny('Only an admin can delete candidates.');
    case 'import:run':
      return allow; // each imported row is still checked with candidate:create
    case 'document:upload':
    case 'document:delete':
      return deny('Only an admin can manage policy documents.');
    default:
      return deny('Not permitted.');
  }
}

/** Throws a 403 with the policy's reason when the action is not allowed. */
export function assertCan(user, action, ctx) {
  const result = can(user, action, ctx);
  if (!result.allowed) throw forbidden(result.reason);
}

/** What the current user may do with one candidate (its job must be populated). Used by the UI. */
export function candidatePermissions(user, candidate) {
  const ctx = { candidate, job: candidate.job };
  return {
    update: can(user, 'candidate:update', ctx).allowed,
    moveStage: can(user, 'candidate:moveStage', ctx).allowed,
    addNote: can(user, 'candidate:addNote', ctx).allowed,
    delete: can(user, 'candidate:delete', ctx).allowed,
  };
}

export function jobPermissions(user, job) {
  return {
    update: can(user, 'job:update', { job }).allowed,
    addCandidate: can(user, 'candidate:create', { job }).allowed,
  };
}
