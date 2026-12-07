import bcrypt from 'bcryptjs';
import { User } from '../models/User.js';
import { Job } from '../models/Job.js';
import { Candidate } from '../models/Candidate.js';
import { computeAvailableFrom } from '../services/candidateService.js';
import * as fixtures from './fixtures.js';

/**
 * Inserts the demo users, jobs and candidates. Shared by `npm run seed` and the tests.
 * Returns lookup maps keyed by the fixture `key` (e.g. users.riya, jobs.fe).
 */
export async function seedData({ bcryptRounds = 10 } = {}) {
  const passwordHash = await bcrypt.hash(fixtures.DEMO_PASSWORD, bcryptRounds);

  const users = {};
  for (const { key, ...u } of fixtures.users) {
    users[key] = await User.create({ ...u, passwordHash });
  }

  const jobs = {};
  for (const { key, owner, ...j } of fixtures.jobs) {
    jobs[key] = await Job.create({ ...j, owner: users[owner]._id });
  }

  const candidates = {};
  for (const { job, ...c } of fixtures.candidates) {
    const owner = users[fixtures.jobs.find((j) => j.key === job).owner];
    candidates[c.name] = await Candidate.create({
      ...c,
      job: jobs[job]._id,
      availableFrom: computeAvailableFrom(c),
      stageHistory: [{ from: null, to: c.stage, by: owner._id, byName: owner.name, via: 'seed' }],
    });
  }

  return { users, jobs, candidates };
}
