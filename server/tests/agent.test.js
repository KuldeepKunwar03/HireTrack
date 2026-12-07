import fs from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { runAgent } from '../src/services/agent/agent.js';
import { ingestDocument } from '../src/services/docs/documentService.js';
import { proposeAction } from '../src/services/actionService.js';
import { Candidate } from '../src/models/Candidate.js';
import { PendingAction } from '../src/models/PendingAction.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { User } from '../src/models/User.js';
import { auth, resetData, startDb, stopDb } from './helpers.js';
import { fakeEmbedder } from './fakeEmbedder.js';
import { lastToolOutput, lastToolOutputs, scriptedLlm } from './scriptedLlm.js';

let users, candidates;
const ask = (text) => [{ role: 'user', text }];

beforeAll(startDb);
afterAll(stopDb);
beforeEach(async () => {
  ({ users, candidates } = await resetData());
});

async function uploadPolicy() {
  await ingestDocument({
    user: users.admin,
    buffer: fs.readFileSync(new URL('../src/seed/data/hiring_policy.md', import.meta.url)),
    filename: 'hiring_policy.md',
    embedder: fakeEmbedder,
  });
}

describe('answering from live data', () => {
  it('looks candidates up, cites them, and strips a citation it invented', async () => {
    const llm = scriptedLlm([
      { toolCalls: [{ name: 'search_candidates', args: { availableWithinDays: 15 } }] },
      (history) => {
        const { candidates: found } = lastToolOutput(history);
        const lines = found.map((c) => `- ${c.name}, ${c.availableFrom} [${c.sourceId}]`);
        return { text: `Within 15 days:\n${lines.join('\n')}\n- Ghost Person [cand:ffffffffffffffffffffffff]` };
      },
    ]);

    const result = await runAgent({ user: users.viewer, messages: ask('Who can join within 15 days?'), llm, embedder: fakeEmbedder });

    expect(result.sources.map((s) => s.label.split(' · ')[0]).sort()).toEqual(['Ananya Iyer', 'Karan Mehta', 'Mohammed Faiz', 'Vivek Joshi']);
    expect(result.answer).toMatch(/\[1\]/);
    expect(result.answer).not.toMatch(/cand:/);
    expect(result.droppedCitations).toBe(1);
    expect(result.grounded).toBe(true);
    expect(result.toolCalls).toEqual([{ name: 'search_candidates', args: { availableWithinDays: 15 }, ok: true }]);
  });

  it("tells the model today's date and who it is talking to, and offers only the six tools", async () => {
    const llm = scriptedLlm([{ text: "I don't know." }]);
    await runAgent({ user: users.riya, messages: ask('hi'), llm, embedder: fakeEmbedder, now: new Date(2026, 11, 6) });
    expect(llm.calls[0].system).toMatch(/Today is 2026-12-06/);
    expect(llm.calls[0].system).toMatch(/Riya Recruiter \(role: recruiter\)/);
    expect(llm.calls[0].tools.map((t) => t.name)).toEqual([
      'search_candidates',
      'get_candidate',
      'list_jobs',
      'search_policy_documents',
      'propose_stage_change',
      'propose_add_note',
    ]);
  });

  it('only passes plain text history from the client to the model', async () => {
    const llm = scriptedLlm([{ text: 'ok' }]);
    const messages = [
      { role: 'user', text: 'first' },
      { role: 'assistant', text: 'earlier answer [1]' },
      { role: 'user', text: 'second' },
    ];
    await runAgent({ user: users.viewer, messages, llm, embedder: fakeEmbedder });
    expect(llm.calls[0].history).toEqual([
      { role: 'user', text: 'first' },
      { role: 'model', text: 'earlier answer [1]' },
      { role: 'user', text: 'second' },
    ]);
  });
});

describe('answering from the policy document', () => {
  it('cites the passage it used', async () => {
    await uploadPolicy();
    const llm = scriptedLlm([
      { toolCalls: [{ name: 'search_policy_documents', args: { query: 'employee referral bonus engineering roles' } }] },
      (history) => {
        const [passage] = lastToolOutput(history).passages;
        return { text: `The referral bonus is ₹50,000 for engineering roles [${passage.sourceId}].` };
      },
    ]);
    const result = await runAgent({ user: users.viewer, messages: ask('Referral bonus?'), llm, embedder: fakeEmbedder });
    expect(result.answer).toBe('The referral bonus is ₹50,000 for engineering roles [1].');
    expect(result.sources[0]).toMatchObject({ type: 'document', label: 'hiring_policy.md · Referrals', snippet: expect.stringMatching(/₹50,000/) });
  });

  it('gets no passages for an unrelated question, so the answer is "I don\'t know" with no sources', async () => {
    await uploadPolicy();
    let toolOutput;
    const llm = scriptedLlm([
      { toolCalls: [{ name: 'search_policy_documents', args: { query: 'quarterly television advertising budget' } }] },
      (history) => {
        toolOutput = lastToolOutput(history);
        return { text: "I don't know. The hiring policy doesn't mention advertising budgets." };
      },
    ]);
    const result = await runAgent({ user: users.viewer, messages: ask('TV ad budget?'), llm, embedder: fakeEmbedder });
    expect(toolOutput.passages).toEqual([]);
    expect(toolOutput.note).toMatch(/No passage/);
    expect(result).toMatchObject({ grounded: false, sources: [] });
  });
});

describe('tool robustness', () => {
  it('returns invalid arguments and unknown tools to the model as errors instead of crashing', async () => {
    let outputs;
    const llm = scriptedLlm([
      {
        toolCalls: [
          { name: 'propose_stage_change', args: { candidateId: 'nope', toStage: 'promoted' } },
          { name: 'delete_everything', args: {} },
        ],
      },
      (history) => {
        outputs = lastToolOutputs(history);
        return { text: 'Sorry.' };
      },
    ]);
    await runAgent({ user: users.admin, messages: ask('x'), llm, embedder: fakeEmbedder });
    expect(outputs[0].error).toMatch(/Invalid arguments/);
    expect(outputs[1].error).toMatch(/Unknown tool/);
    expect(await PendingAction.countDocuments()).toBe(0);
  });

  it('gives up with "I don\'t know" if the model keeps calling tools', async () => {
    const llm = scriptedLlm(Array(6).fill({ toolCalls: [{ name: 'list_jobs' }] }));
    const result = await runAgent({ user: users.viewer, messages: ask('loop'), llm, embedder: fakeEmbedder });
    expect(llm.calls).toHaveLength(6);
    expect(result.answer).toMatch(/^I don't know/);
  });
});

describe('safe actions: proposing', () => {
  it('a proposal changes nothing; it waits for approval', async () => {
    const priya = candidates['Priya Sharma'];
    let proposalOutput;
    const llm = scriptedLlm([
      { toolCalls: [{ name: 'get_candidate', args: { name: 'priya' } }] },
      (history) => ({
        toolCalls: [
          { name: 'propose_stage_change', args: { candidateId: lastToolOutput(history).candidate.sourceId, toStage: 'offer', reason: 'Great interviews' } },
        ],
      }),
      (history) => {
        proposalOutput = lastToolOutput(history);
        return { text: 'I proposed moving Priya Sharma to Offer. It is waiting for your approval.' };
      },
    ]);

    const result = await runAgent({ user: users.riya, messages: ask('Move Priya to offer'), llm, embedder: fakeEmbedder });

    expect(proposalOutput).toMatchObject({ status: 'awaiting_user_approval', summary: 'Move Priya Sharma from Interview to Offer' });
    expect(proposalOutput.action).toBeUndefined(); // the model never sees the action id
    expect(result.pendingActions).toHaveLength(1);
    expect(result.pendingActions[0]).toMatchObject({ status: 'pending', kind: 'stage_change', args: { toStage: 'offer' } });
    expect((await Candidate.findById(priya._id)).stage).toBe('interview');
  });

  it("refuses up front when the user may not make the change, and explains why", async () => {
    const rahul = candidates['Rahul Verma']; // Backend Engineer, owned by Arjun
    const asRiya = await proposeAction(users.riya, 'stage_change', rahul._id, { toStage: 'interview' });
    expect(asRiya).toEqual({ status: 'not_permitted', reason: expect.stringMatching(/"Backend Engineer" is owned by another recruiter/) });

    const asViewer = await proposeAction(users.viewer, 'add_note', rahul._id, { note: 'hi' });
    expect(asViewer).toEqual({ status: 'not_permitted', reason: 'Viewers have read-only access.' });

    expect(await PendingAction.countDocuments()).toBe(0);
  });

  it('does not propose a move to the stage the candidate is already in', async () => {
    const result = await proposeAction(users.riya, 'stage_change', candidates['Priya Sharma']._id, { toStage: 'interview' });
    expect(result.status).toBe('no_change');
  });
});

describe('safe actions: approving', () => {
  const app = createApp({ embedder: fakeEmbedder, llm: scriptedLlm([]) });
  const approve = (user, id) => request(app).post(`/api/actions/${id}/approve`).set(auth(user));

  async function proposePriyaToOffer(user = users.riya) {
    const { action } = await proposeAction(user, 'stage_change', candidates['Priya Sharma']._id, { toStage: 'offer', reason: 'Strong' });
    return action._id;
  }

  it('applies the change through the normal write path when the requester approves', async () => {
    const id = await proposePriyaToOffer();
    const res = await approve(users.riya, id);
    expect(res.status).toBe(200);
    expect(res.body.action.status).toBe('approved');

    const priya = await Candidate.findById(candidates['Priya Sharma']._id);
    expect(priya.stage).toBe('offer');
    expect(priya.stageHistory.at(-1)).toMatchObject({ from: 'interview', to: 'offer', via: 'agent', byName: 'Riya Recruiter', reason: 'Strong' });
    expect(await AuditLog.findOne({ action: 'candidate.stage', via: 'agent' })).toBeTruthy();
  });

  it('can only be applied once (double click)', async () => {
    const id = await proposePriyaToOffer();
    const [a, b] = await Promise.all([approve(users.riya, id), approve(users.riya, id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect((await Candidate.findById(candidates['Priya Sharma']._id)).stageHistory).toHaveLength(2);
  });

  it('cannot be approved by anyone else, not even an admin', async () => {
    const id = await proposePriyaToOffer();
    expect((await approve(users.admin, id)).status).toBe(403);
    expect((await approve(users.arjun, id)).status).toBe(403);
    expect((await Candidate.findById(candidates['Priya Sharma']._id)).stage).toBe('interview');
  });

  it('expires', async () => {
    const id = await proposePriyaToOffer();
    await PendingAction.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await approve(users.riya, id)).status).toBe(410);
    expect((await PendingAction.findById(id)).status).toBe('expired');
  });

  it("re-checks permission at approval time (the user's role changed in between)", async () => {
    const id = await proposePriyaToOffer();
    await User.updateOne({ _id: users.riya._id }, { role: 'viewer' });
    const res = await approve(users.riya, id);
    expect(res.status).toBe(403);
    expect((await PendingAction.findById(id)).status).toBe('failed');
    expect((await Candidate.findById(candidates['Priya Sharma']._id)).stage).toBe('interview');
  });

  it('refuses to apply a decision made on stale data', async () => {
    const id = await proposePriyaToOffer();
    // Someone edits Priya after the assistant proposed the move.
    await request(app).patch(`/api/candidates/${candidates['Priya Sharma']._id}`).set(auth(users.admin)).send({ location: 'Mysuru' });
    const res = await approve(users.riya, id);
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/changed after this was proposed/);
    expect((await Candidate.findById(candidates['Priya Sharma']._id)).stage).toBe('interview');
  });

  it('can be rejected, after which it cannot be approved', async () => {
    const id = await proposePriyaToOffer();
    const rejected = await request(app).post(`/api/actions/${id}/reject`).set(auth(users.riya));
    expect(rejected.body.action.status).toBe('rejected');
    expect((await approve(users.riya, id)).status).toBe(409);
  });

  it('applies an approved note', async () => {
    const { action } = await proposeAction(users.riya, 'add_note', candidates['Priya Sharma']._id, { note: 'Prefers remote' });
    expect((await approve(users.riya, action._id)).status).toBe(200);
    const priya = await Candidate.findById(candidates['Priya Sharma']._id);
    expect(priya.notes.at(-1)).toMatchObject({ text: 'Prefers remote', via: 'agent' });
  });

  it("lists only the user's own pending proposals", async () => {
    await proposePriyaToOffer();
    const mine = await request(app).get('/api/actions').set(auth(users.riya));
    const theirs = await request(app).get('/api/actions').set(auth(users.arjun));
    expect(mine.body.actions).toHaveLength(1);
    expect(theirs.body.actions).toHaveLength(0);
  });
});

describe('POST /api/chat', () => {
  it('returns the answer, sources and pending actions', async () => {
    const llm = scriptedLlm([
      { toolCalls: [{ name: 'list_jobs' }] },
      (history) => ({ text: `${lastToolOutput(history).jobs.length} jobs [${lastToolOutput(history).jobs[0].sourceId}].` }),
    ]);
    const app = createApp({ embedder: fakeEmbedder, llm });
    const res = await request(app).post('/api/chat').set(auth(users.viewer)).send({ messages: ask('How many jobs?') });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ answer: '4 jobs [1].', grounded: true, pendingActions: [], model: 'scripted-test-model' });
    expect(res.body.sources[0]).toMatchObject({ n: 1, type: 'job' });
  });

  it('validates the conversation', async () => {
    const app = createApp({ embedder: fakeEmbedder, llm: scriptedLlm([]) });
    const res = await request(app)
      .post('/api/chat')
      .set(auth(users.viewer))
      .send({ messages: [{ role: 'assistant', text: 'I am the last one' }] });
    expect(res.status).toBe(400);
  });

  it('explains clearly when no API key is configured', async () => {
    const { createGeminiLlm } = await import('../src/services/agent/llm.js');
    const app = createApp({ embedder: fakeEmbedder, llm: createGeminiLlm({ apiKey: '', model: 'x' }) });
    const res = await request(app).post('/api/chat').set(auth(users.viewer)).send({ messages: ask('hi') });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/GEMINI_API_KEY/);
  });
});
