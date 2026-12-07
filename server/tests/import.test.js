import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Candidate } from '../src/models/Candidate.js';
import { auth, resetData, startDb, stopDb } from './helpers.js';

const app = createApp();
const messyCsv = fs.readFileSync(new URL('../src/seed/data/messy_candidates.csv', import.meta.url));
let users;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  ({ users } = await resetData());
});

const preview = (user, buffer = messyCsv, filename = 'messy.csv') =>
  request(app).post('/api/import/preview').set(auth(user)).attach('file', buffer, filename);

describe('CSV import', () => {
  it('previews the cleaned rows without saving anything', async () => {
    const before = await Candidate.countDocuments();
    const res = await preview(users.admin);
    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({ totalRows: 35, exists: 2, duplicate: 2, empty: 2 });
    expect(res.body.jobs.every((j) => j.canAdd)).toBe(true);
    expect(await Candidate.countDocuments()).toBe(before);
  });

  it("flags rows for another recruiter's jobs when a recruiter imports", async () => {
    const res = await preview(users.riya);
    const deepak = res.body.rows.find((r) => r.data.name === 'Deepak Rao'); // Backend Engineer, owned by Arjun
    expect(deepak.status).toBe('error');
    expect(deepak.issues.at(-1).message).toMatch(/owned by another recruiter/);
    expect(res.body.jobs.find((j) => j.title === 'Backend Engineer').canAdd).toBe(false);
  });

  it('refuses viewers and non-CSV files', async () => {
    expect((await preview(users.viewer)).status).toBe(403);
    expect((await preview(users.admin, Buffer.from('hello'), 'notes.txt')).status).toBe(400);
  });

  it('commits accepted rows through the candidate service, with notes and history', async () => {
    const { body } = await preview(users.admin);
    const importable = body.rows.filter((r) => r.status === 'ready' || r.status === 'review');

    const res = await request(app)
      .post('/api/import/commit')
      .set(auth(users.admin))
      .send({ rows: importable.map(({ rowNumber, data }) => ({ rowNumber, data })) });

    expect(res.status).toBe(200);
    expect(res.body.failed).toEqual([]);
    expect(res.body.created).toHaveLength(importable.length);

    const kavya = await Candidate.findOne({ email: 'kavya.sharma@example.com' });
    expect(kavya).toMatchObject({ name: 'Kavya Sharma', stage: 'screening', noticePeriodDays: 0 });
    expect(kavya.notes[0]).toMatchObject({ text: 'Strong portfolio', via: 'import' });
    expect(kavya.stageHistory[0]).toMatchObject({ to: 'screening', via: 'import' });
  });

  it('re-checks every row on commit: a tampered row for a job the user does not own is refused', async () => {
    const { body } = await preview(users.admin);
    const deepak = body.rows.find((r) => r.data.name === 'Deepak Rao');
    const amit = body.rows.find((r) => r.data.name === 'Amit Kumar');

    const res = await request(app)
      .post('/api/import/commit')
      .set(auth(users.riya))
      .send({ rows: [deepak, amit].map(({ rowNumber, data }) => ({ rowNumber, data })) });

    expect(res.body.created.map((c) => c.name)).toEqual(['Amit Kumar']);
    expect(res.body.failed).toEqual([
      { rowNumber: deepak.rowNumber, name: 'Deepak Rao', error: expect.stringMatching(/owned by another recruiter/) },
    ]);
  });

  it('reports invalid rows individually instead of failing the whole import', async () => {
    const res = await request(app)
      .post('/api/import/commit')
      .set(auth(users.admin))
      .send({ rows: [{ rowNumber: 2, data: { name: '', job: 'nope' } }] });
    expect(res.status).toBe(200);
    expect(res.body.failed[0].error).toMatch(/name|job/);
  });
});
