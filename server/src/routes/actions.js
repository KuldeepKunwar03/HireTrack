import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { approveAction, listPendingActions, presentAction, rejectAction } from '../services/actionService.js';
import { objectId } from '../validation/schemas.js';

// Approving or rejecting what the assistant proposed. Always the user's own click, never the model.
export const actionsRouter = Router();
actionsRouter.use(requireAuth);

actionsRouter.get('/', async (req, res) => {
  const actions = await listPendingActions(req.user);
  res.json({ actions: actions.map(presentAction) });
});

actionsRouter.post('/:id/approve', async (req, res) => {
  const action = await approveAction(req.user, objectId.parse(req.params.id));
  res.json({ action: presentAction(action) });
});

actionsRouter.post('/:id/reject', async (req, res) => {
  const action = await rejectAction(req.user, objectId.parse(req.params.id));
  res.json({ action: presentAction(action) });
});
