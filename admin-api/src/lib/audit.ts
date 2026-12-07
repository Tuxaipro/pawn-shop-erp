import { prisma } from './prisma.js';

export async function audit(adminId: number | null, action: string, entity: string, entityId?: string | number | null, details?: unknown) {
  await prisma.adminAudit.create({
    data: {
      adminId,
      action,
      entity,
      entityId: entityId == null ? null : String(entityId),
      details: details === undefined ? undefined : (JSON.parse(JSON.stringify(details)) as object),
    },
  });
}
