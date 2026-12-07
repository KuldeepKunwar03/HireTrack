import { Router } from 'express';
import { z } from 'zod';
import { AuditLog } from '../models/AuditLog.js';
import { requireAuth } from '../middleware/auth.js';
import { objectId } from '../validation/schemas.js';

export const auditRouter = Router();
auditRouter.use(requireAuth);

auditRouter.get('/', async (req, res) => {
  const { entityId, limit } = z
    .object({ entityId: objectId.optional(), limit: z.coerce.number().int().min(1).max(200).default(50) })
    .parse(req.query);
  const entries = await AuditLog.find(entityId ? { entityId } : {})
    .sort({ createdAt: -1 })
    .limit(limit);
  res.json({ entries });
});
