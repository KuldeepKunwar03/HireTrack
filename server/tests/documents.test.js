import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { DocChunk } from '../src/models/Document.js';
import { chunkText } from '../src/services/docs/chunker.js';
import { searchDocuments } from '../src/services/docs/documentService.js';
import { auth, resetData, startDb, stopDb } from './helpers.js';
import { fakeEmbedder } from './fakeEmbedder.js';

const policy = fs.readFileSync(new URL('../src/seed/data/hiring_policy.md', import.meta.url));

describe('chunkText', () => {
  it('starts a new chunk at every heading and remembers the heading', () => {
    const chunks = chunkText('# Title\n\nIntro.\n\n## Leave\n\nTen days.\n\n## Pay\n\nMonthly.');
    expect(chunks.map((c) => [c.heading, c.text])).toEqual([
      ['Title', 'Intro.'],
      ['Leave', 'Ten days.'],
      ['Pay', 'Monthly.'],
    ]);
  });

  it('packs paragraphs up to the target size and overlaps one sentence between chunks', () => {
    const para = (n) => `Paragraph ${n} has some words in it. It ends with sentence ${n}.`;
    const text = Array.from({ length: 12 }, (_, i) => para(i)).join('\n\n');
    const chunks = chunkText(text, { target: 200 });
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.text.length).toBeLessThan(320);
    // The last sentence of one chunk starts the next one.
    expect(chunks[1].text.startsWith('It ends with sentence')).toBe(true);
  });

  it('splits an oversized paragraph on sentence boundaries', () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
    const chunks = chunkText(long, { target: 300, max: 400 });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.text).toMatch(/\.$/);
  });

  it('keeps every paragraph of the sample policy', () => {
    const text = policy.toString();
    const chunks = chunkText(text);
    const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !p.startsWith('#'));
    for (const p of paragraphs) expect(chunks.some((c) => c.text.includes(p))).toBe(true);
  });

  it('does not emit a chunk that is only the carried-over overlap', () => {
    const text = `${'Filler sentence one. '.repeat(30)}Last bit.\n\n## Next\n\nNew section.`;
    const chunks = chunkText(text, { target: 200 });
    expect(chunks.every((c) => c.text !== 'Last bit.')).toBe(true);
  });
});

describe('documents API and search', () => {
  const app = createApp({ embedder: fakeEmbedder });
  let users;

  beforeAll(startDb);
  afterAll(stopDb);
  beforeEach(async () => {
    ({ users } = await resetData());
  });

  const uploadPolicy = (user, name = 'hiring_policy.md', body = policy) =>
    request(app).post('/api/documents').set(auth(user)).attach('file', body, name);

  it('lets an admin upload a policy, which is chunked and embedded', async () => {
    const res = await uploadPolicy(users.admin);
    expect(res.status).toBe(201);
    expect(res.body.document).toMatchObject({ filename: 'hiring_policy.md', chunkCount: 9, uploadedByName: 'Asha Admin' });
    expect(await DocChunk.countDocuments()).toBe(9);
  });

  it('refuses uploads from recruiters and viewers, and unsupported file types', async () => {
    expect((await uploadPolicy(users.riya)).status).toBe(403);
    expect((await uploadPolicy(users.viewer)).status).toBe(403);
    expect((await uploadPolicy(users.admin, 'policy.docx')).status).toBe(400);
  });

  it('replaces a document uploaded again under the same name instead of duplicating it', async () => {
    await uploadPolicy(users.admin);
    await uploadPolicy(users.admin);
    const list = await request(app).get('/api/documents').set(auth(users.viewer));
    expect(list.body.documents).toHaveLength(1);
    expect(await DocChunk.countDocuments()).toBe(9);
  });

  it('finds the relevant passage with a citable source id', async () => {
    await uploadPolicy(users.admin);
    const [best] = await searchDocuments('referral bonus for engineering roles', { embedder: fakeEmbedder, minScore: 0.2 });
    expect(best.heading).toBe('Referrals');
    expect(best.text).toMatch(/₹50,000/);
    expect(best.sourceId).toMatch(/^doc:[a-f\d]{24}#5$/);
  });

  it('returns nothing (not the least-bad match) for unrelated questions', async () => {
    await uploadPolicy(users.admin);
    const passages = await searchDocuments('quarterly marketing budget for television ads', { embedder: fakeEmbedder, minScore: 0.2 });
    expect(passages).toEqual([]);
  });

  it('exposes search and passages to every logged-in user, and deletes documents with their passages', async () => {
    const { body } = await uploadPolicy(users.admin);
    const search = await request(app).get('/api/documents/search?q=relocation support').set(auth(users.viewer));
    expect(search.body.passages[0].heading).toBe('Relocation');

    const detail = await request(app).get(`/api/documents/${body.document._id}`).set(auth(users.viewer));
    expect(detail.body.chunks).toHaveLength(9);
    expect(detail.body.chunks[0].embedding).toBeUndefined();

    expect((await request(app).delete(`/api/documents/${body.document._id}`).set(auth(users.riya))).status).toBe(403);
    expect((await request(app).delete(`/api/documents/${body.document._id}`).set(auth(users.admin))).status).toBe(204);
    expect(await DocChunk.countDocuments()).toBe(0);
  });
});
