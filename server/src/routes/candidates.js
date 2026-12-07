import { Router } from 'express';
import { Candidate } from '../models/Candidate.js';
import { requireAuth } from '../middleware/auth.js';
import { candidatePermissions } from '../permissions/policy.js';
import {
  candidateCreate,
  candidateQuery,
  candidateUpdate,
  noteCreate,
  objectId,
  stageMove,
} from '../validation/schemas.js';
import * as candidates from '../services/candidateService.js';

export const candidatesRouter = Router();
candidatesRouter.use(requireAuth);

const present = (user, candidate) => ({ ...candidate.toJSON(), can: candidatePermissions(user, candidate) });

candidatesRouter.get('/', async (req, res) => {
  const query = candidateQuery.parse(req.query);
  const list = await Candidate.find(candidates.buildCandidateFilter(query))
    .populate('job', 'title owner status')
    .sort({ updatedAt: -1 })
    .limit(500);
  res.json({ candidates: list.map((c) => present(req.user, c)) });
});

candidatesRouter.post('/', async (req, res) => {
  const candidate = await candidates.createCandidate(req.user, candidateCreate.parse(req.body));
  res.status(201).json({ candidate: present(req.user, candidate) });
});

candidatesRouter.get('/:id', async (req, res) => {
  const candidate = await candidates.loadCandidate(objectId.parse(req.params.id));
  res.json({ candidate: present(req.user, candidate) });
});

candidatesRouter.patch('/:id', async (req, res) => {
  const patch = candidateUpdate.parse(req.body);
  const candidate = await candidates.updateCandidate(req.user, objectId.parse(req.params.id), patch);
  res.json({ candidate: present(req.user, candidate) });
});

candidatesRouter.post('/:id/stage', async (req, res) => {
  const { stage, reason } = stageMove.parse(req.body);
  const candidate = await candidates.moveStage(req.user, objectId.parse(req.params.id), stage, { reason });
  res.json({ candidate: present(req.user, candidate) });
});

candidatesRouter.post('/:id/notes', async (req, res) => {
  const { text } = noteCreate.parse(req.body);
  const candidate = await candidates.addNote(req.user, objectId.parse(req.params.id), text);
  res.status(201).json({ candidate: present(req.user, candidate) });
});

candidatesRouter.delete('/:id', async (req, res) => {
  await candidates.deleteCandidate(req.user, objectId.parse(req.params.id));
  res.status(204).end();
});
