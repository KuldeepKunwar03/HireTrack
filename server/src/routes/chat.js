import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { assertCan } from '../permissions/policy.js';
import { runAgent } from '../services/agent/agent.js';

export const chatRouter = Router();
chatRouter.use(requireAuth);

const chatRequest = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40)
    .refine((m) => m.at(-1).role === 'user', 'The last message must be from the user'),
});

chatRouter.post('/', async (req, res) => {
  assertCan(req.user, 'chat:use');
  const { messages } = chatRequest.parse(req.body);
  const { llm, embedder } = req.app.locals.deps;
  const result = await runAgent({ user: req.user, messages, llm, embedder });
  res.json({ ...result, model: llm.name });
});
