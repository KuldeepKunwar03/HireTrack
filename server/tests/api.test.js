import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Candidate } from '../src/models/Candidate.js';
import { auth, resetData, startDb, stopDb } from './helpers.js';

const app = createApp();
let users, jobs, candidates;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  ({ users, jobs, candidates } = await resetData());
});

describe('auth', () => {
  it('logs in with the demo password and returns a token without the password hash', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'RIYA@hiretrack.dev ', password: 'password123' });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).toMatchObject({ name: 'Riya Recruiter', role: 'recruiter' });
    expect(res.body.user.passwordHash).toBeUndefined();
  });

  it('rejects a wrong password with the same message as an unknown email', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: 'riya@hiretrack.dev', password: 'nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'x@y.z', password: 'nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  it('requires a token for API data', async () => {
    expect((await request(app).get('/api/candidates')).status).toBe(401);
    expect((await request(app).get('/api/candidates').set('Authorization', 'Bearer junk')).status).toBe(401);
  });
});

describe('jobs', () => {
  it('lists jobs with stage counts and what the current user may do', async () => {
    const res = await request(app).get('/api/jobs').set(auth(users.riya));
    expect(res.status).toBe(200);
    const fe = res.body.jobs.find((j) => j.title === 'Frontend Engineer');
    const be = res.body.jobs.find((j) => j.title === 'Backend Engineer');
    expect(fe.stageCounts).toMatchObject({ interview: 1, offer: 1, rejected: 1, screening: 1 });
    expect(fe.can).toEqual({ update: true, addCandidate: true });
    expect(be.can).toEqual({ update: false, addCandidate: false });
  });

  it('only lets an admin assign a job to someone else', async () => {
    const asRiya = await request(app)
      .post('/api/jobs')
      .set(auth(users.riya))
      .send({ title: 'QA Engineer', owner: String(users.arjun._id) });
    expect(asRiya.status).toBe(403);

    const asAdmin = await request(app)
      .post('/api/jobs')
      .set(auth(users.admin))
      .send({ title: 'QA Engineer', owner: String(users.arjun._id) });
    expect(asAdmin.status).toBe(201);
    expect(asAdmin.body.job.owner.name).toBe('Arjun Recruiter');
  });
});

describe('candidates', () => {
  it('filters by "available within N days", excluding hired and rejected people', async () => {
    const res = await request(app).get('/api/candidates?availableWithinDays=15').set(auth(users.viewer));
    const names = res.body.candidates.map((c) => c.name).sort();
    expect(names).toEqual(['Ananya Iyer', 'Karan Mehta', 'Mohammed Faiz', 'Vivek Joshi']);
  });

  it('searches by free text across name, company and skills', async () => {
    const res = await request(app).get('/api/candidates?q=tableau').set(auth(users.viewer));
    expect(res.body.candidates.map((c) => c.name)).toEqual(['Karan Mehta']);
  });

  it('lets a recruiter add a candidate to their own job only', async () => {
    const body = { name: 'New Person', email: 'new@example.com', noticePeriodDays: 10 };
    const own = await request(app).post('/api/candidates').set(auth(users.riya)).send({ ...body, job: String(jobs.fe._id) });
    expect(own.status).toBe(201);
    expect(own.body.candidate.availableFrom).toBeTruthy();
    expect(own.body.candidate.stageHistory).toHaveLength(1);

    const other = await request(app)
      .post('/api/candidates')
      .set(auth(users.riya))
      .send({ ...body, email: 'other@example.com', job: String(jobs.be._id) });
    expect(other.status).toBe(403);
    expect(other.body.error).toMatch(/owned by another recruiter/);
  });

  it('refuses every write from a viewer', async () => {
    const priya = candidates['Priya Sharma'];
    const asViewer = request(app);
    const results = await Promise.all([
      asViewer.post('/api/candidates').set(auth(users.viewer)).send({ name: 'X', job: String(jobs.fe._id) }),
      asViewer.patch(`/api/candidates/${priya._id}`).set(auth(users.viewer)).send({ location: 'Goa' }),
      asViewer.post(`/api/candidates/${priya._id}/stage`).set(auth(users.viewer)).send({ stage: 'offer' }),
      asViewer.post(`/api/candidates/${priya._id}/notes`).set(auth(users.viewer)).send({ text: 'hi' }),
      asViewer.delete(`/api/candidates/${priya._id}`).set(auth(users.viewer)),
    ]);
    for (const res of results) expect(res.status).toBe(403);
  });

  it('moves a stage, records history and writes an audit entry', async () => {
    const priya = candidates['Priya Sharma'];
    const res = await request(app)
      .post(`/api/candidates/${priya._id}/stage`)
      .set(auth(users.riya))
      .send({ stage: 'offer', reason: 'Strong interviews' });
    expect(res.status).toBe(200);
    expect(res.body.candidate.stage).toBe('offer');
    expect(res.body.candidate.stageHistory.at(-1)).toMatchObject({ from: 'interview', to: 'offer', byName: 'Riya Recruiter', via: 'ui' });

    const log = await AuditLog.findOne({ entityId: priya._id, action: 'candidate.stage' });
    expect(log.summary).toBe('Priya Sharma: interview → offer');
  });

  it("refuses a recruiter moving another recruiter's candidate", async () => {
    const res = await request(app)
      .post(`/api/candidates/${candidates['Rahul Verma']._id}/stage`)
      .set(auth(users.riya))
      .send({ stage: 'interview' });
    expect(res.status).toBe(403);
  });

  it('only lets an admin move someone out of hired', async () => {
    const aditya = candidates['Aditya Singh'];
    const asOwner = await request(app).post(`/api/candidates/${aditya._id}/stage`).set(auth(users.arjun)).send({ stage: 'offer' });
    expect(asOwner.status).toBe(403);
    expect(asOwner.body.error).toBe('Only an admin can move a candidate out of Hired.');

    const asAdmin = await request(app).post(`/api/candidates/${aditya._id}/stage`).set(auth(users.admin)).send({ stage: 'offer' });
    expect(asAdmin.status).toBe(200);
  });

  it('does not allow changing the stage through a plain edit', async () => {
    const res = await request(app)
      .patch(`/api/candidates/${candidates['Priya Sharma']._id}`)
      .set(auth(users.riya))
      .send({ stage: 'hired' });
    expect(res.status).toBe(400);
  });

  it('recomputes availability when the notice period changes', async () => {
    const priya = candidates['Priya Sharma'];
    const res = await request(app).patch(`/api/candidates/${priya._id}`).set(auth(users.riya)).send({ noticePeriodDays: 0 });
    expect(res.status).toBe(200);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    expect(new Date(res.body.candidate.availableFrom).getTime()).toBe(today.getTime());
  });

  it('reports duplicate emails as a conflict', async () => {
    const res = await request(app)
      .post('/api/candidates')
      .set(auth(users.riya))
      .send({ name: 'Copy', email: 'priya.sharma@example.com', job: String(jobs.fe._id) });
    expect(res.status).toBe(409);
  });

  it('only lets an admin delete', async () => {
    const id = candidates['Neha Kapoor']._id;
    expect((await request(app).delete(`/api/candidates/${id}`).set(auth(users.riya))).status).toBe(403);
    expect((await request(app).delete(`/api/candidates/${id}`).set(auth(users.admin))).status).toBe(204);
    expect(await Candidate.findById(id)).toBeNull();
  });

  it('returns 400 for a malformed id', async () => {
    const res = await request(app).get('/api/candidates/not-an-id').set(auth(users.viewer));
    expect(res.status).toBe(400);
  });
});
