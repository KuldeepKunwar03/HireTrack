import { describe, expect, it } from 'vitest';
import { can, READ_ACTIONS, WRITE_ACTIONS } from '../src/permissions/policy.js';

const admin = { _id: 'u-admin', role: 'admin' };
const riya = { _id: 'u-riya', role: 'recruiter' };
const viewer = { _id: 'u-viewer', role: 'viewer' };

const riyasJob = { _id: 'j1', title: 'Frontend Engineer', owner: 'u-riya' };
const arjunsJob = { _id: 'j2', title: 'Backend Engineer', owner: { _id: 'u-arjun' } }; // populated owner

const allowed = (user, action, ctx) => can(user, action, ctx).allowed;

describe('policy: who may do what', () => {
  it('lets everyone who is logged in read and chat', () => {
    for (const user of [admin, riya, viewer]) {
      for (const action of READ_ACTIONS) expect(allowed(user, action)).toBe(true);
    }
  });

  it('refuses anonymous users and unknown actions', () => {
    expect(allowed(null, 'candidate:read')).toBe(false);
    expect(can(admin, 'candidate:launchRocket').reason).toMatch(/Unknown action/);
  });

  it('lets admins do every write action', () => {
    for (const action of WRITE_ACTIONS) {
      expect(allowed(admin, action, { job: arjunsJob, candidate: { stage: 'hired' } })).toBe(true);
    }
  });

  it('makes viewers read-only', () => {
    for (const action of WRITE_ACTIONS) {
      const result = can(viewer, action, { job: riyasJob });
      expect(result.allowed).toBe(false);
      expect(result.reason).toMatch(/read-only/);
    }
  });

  describe('recruiters', () => {
    it.each(['candidate:create', 'candidate:update', 'candidate:addNote', 'candidate:moveStage'])(
      '%s: allowed on own job, refused on another recruiter\'s job',
      (action) => {
        expect(allowed(riya, action, { job: riyasJob, candidate: { stage: 'interview' } })).toBe(true);
        const refused = can(riya, action, { job: arjunsJob, candidate: { stage: 'interview' } });
        expect(refused.allowed).toBe(false);
        expect(refused.reason).toMatch(/"Backend Engineer" is owned by another recruiter/);
      },
    );

    it('cannot move a candidate out of hired, even on their own job', () => {
      const result = can(riya, 'candidate:moveStage', { job: riyasJob, candidate: { stage: 'hired' } });
      expect(result).toEqual({ allowed: false, reason: 'Only an admin can move a candidate out of Hired.' });
    });

    it('can create jobs and edit only their own', () => {
      expect(allowed(riya, 'job:create')).toBe(true);
      expect(allowed(riya, 'job:update', { job: riyasJob })).toBe(true);
      expect(allowed(riya, 'job:update', { job: arjunsJob })).toBe(false);
    });

    it('cannot delete candidates or manage policy documents', () => {
      expect(allowed(riya, 'candidate:delete', { job: riyasJob })).toBe(false);
      expect(allowed(riya, 'document:upload')).toBe(false);
      expect(allowed(riya, 'document:delete')).toBe(false);
    });

    it('may start an import (rows are checked one by one)', () => {
      expect(allowed(riya, 'import:run')).toBe(true);
    });

    it('is refused when there is no job to check ownership against', () => {
      expect(allowed(riya, 'candidate:update', {})).toBe(false);
    });
  });
});
