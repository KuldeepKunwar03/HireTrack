import { AuditLog } from '../models/AuditLog.js';

export function audit(user, action, entity, { entityType = 'candidate', via = 'ui', summary, before, after } = {}) {
  return AuditLog.create({
    user: user?._id,
    userName: user?.name,
    action,
    entityType,
    entityId: entity._id,
    via,
    summary,
    before,
    after,
  });
}
