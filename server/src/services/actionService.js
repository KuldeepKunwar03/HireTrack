import { config } from '../config.js';
import { Candidate } from '../models/Candidate.js';
import { PendingAction } from '../models/PendingAction.js';
import { can } from '../permissions/policy.js';
import { conflict, forbidden, HttpError, notFound } from '../utils/httpError.js';
import { addNote, moveStage } from './candidateService.js';

/**
 * Safe actions: the assistant can only *propose* a change. A proposal is checked against the
 * permission policy when it is made (so the assistant can explain a refusal straight away) and
 * again when the user approves it (permissions or data may have changed in between).
 * Approval is an authenticated HTTP call from a button click; the assistant has no tool for it.
 */

const STAGE_LABEL = {
  applied: 'Applied',
  screening: 'Screening',
  interview: 'Interview',
  offer: 'Offer',
  hired: 'Hired',
  rejected: 'Rejected',
};

const PERMISSION_FOR = { stage_change: 'candidate:moveStage', add_note: 'candidate:addNote' };

export function presentAction(action) {
  const { _id, kind, candidate, candidateName, args, summary, status, expiresAt, error, createdAt, decidedAt } = action;
  return { _id, kind, candidate, candidateName, args, summary, status, expiresAt, error, createdAt, decidedAt };
}

/** Called by the assistant's propose_* tools. Returns a plain result the model can read. */
export async function proposeAction(user, kind, candidateId, args) {
  const candidate = await Candidate.findById(candidateId).populate('job');
  if (!candidate) return { status: 'error', message: 'No candidate has that id. Look the candidate up first.' };

  const permission = can(user, PERMISSION_FOR[kind], { candidate, job: candidate.job });
  if (!permission.allowed) return { status: 'not_permitted', reason: permission.reason };

  let summary;
  if (kind === 'stage_change') {
    if (candidate.stage === args.toStage) {
      return { status: 'no_change', message: `${candidate.name} is already in ${STAGE_LABEL[args.toStage]}.` };
    }
    summary = `Move ${candidate.name} from ${STAGE_LABEL[candidate.stage]} to ${STAGE_LABEL[args.toStage]}`;
  } else {
    summary = `Add a note to ${candidate.name}: “${args.note}”`;
  }

  const action = await PendingAction.create({
    user: user._id,
    kind,
    candidate: candidate._id,
    candidateName: candidate.name,
    args,
    summary,
    snapshot: { updatedAt: candidate.updatedAt, stage: candidate.stage },
    expiresAt: new Date(Date.now() + config.actionTtlMinutes * 60 * 1000),
  });

  return {
    status: 'awaiting_user_approval',
    summary,
    message: 'Nothing has changed yet. The user must click Approve on this proposal.',
    action: presentAction(action),
  };
}

async function loadOwnPending(user, id) {
  const action = await PendingAction.findById(id);
  if (!action) throw notFound('Proposed action');
  if (String(action.user) !== String(user._id)) {
    throw forbidden('Only the person who asked for this change can approve or reject it.');
  }
  if (action.status !== 'pending') throw conflict(`This proposal was already ${action.status}.`);
  if (action.expiresAt < new Date()) {
    action.status = 'expired';
    await action.save();
    throw new HttpError(410, 'This proposal has expired. Ask the assistant again.');
  }
  return action;
}

export async function approveAction(user, id) {
  await loadOwnPending(user, id);

  // Claim it atomically, so a double click (or two tabs) can't apply it twice.
  const action = await PendingAction.findOneAndUpdate(
    { _id: id, status: 'pending' },
    { $set: { status: 'executing' } },
    { returnDocument: 'after' },
  );
  if (!action) throw conflict('This proposal is already being processed.');

  try {
    // The normal write path: re-checks permission with the user's *current* role, refuses if the
    // candidate changed since the proposal, and records stage history + audit log with via: 'agent'.
    const options = { via: 'agent', expectedUpdatedAt: action.snapshot.updatedAt };
    if (action.kind === 'stage_change') {
      await moveStage(user, action.candidate, action.args.toStage, { ...options, reason: action.args.reason });
    } else {
      await addNote(user, action.candidate, action.args.note, options);
    }
    action.status = 'approved';
  } catch (err) {
    action.status = 'failed';
    action.error = err.message;
    throw err;
  } finally {
    action.decidedAt = new Date();
    await action.save();
  }
  return action;
}

export async function rejectAction(user, id) {
  const action = await loadOwnPending(user, id);
  action.status = 'rejected';
  action.decidedAt = new Date();
  await action.save();
  return action;
}

export function listPendingActions(user) {
  return PendingAction.find({ user: user._id, status: 'pending', expiresAt: { $gt: new Date() } }).sort({ createdAt: -1 });
}
