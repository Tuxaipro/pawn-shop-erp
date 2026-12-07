import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { requirePermission, resolveBranchId } from '../../middleware/auth.js';
import { AppError } from '../../shared/errors.js';
import { sendSuccess } from '../../shared/response.js';
import { IMPORT_ENTITIES, TEMPLATES, templateCsv } from './import-validate.js';
import * as service from './import.service.js';

export const importRouter = Router();
importRouter.use(requirePermission('imports.write'));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
const entity = z.enum(IMPORT_ENTITIES);
const id = (v: unknown) => z.coerce.number().int().positive().parse(v);

importRouter.get('/templates', (_req, res) => {
  sendSuccess(
    res,
    IMPORT_ENTITIES.map((e) => ({ entity: e, columns: TEMPLATES[e].columns, required: TEMPLATES[e].required }))
  );
});

importRouter.get('/templates/:entity.csv', (req, res, next) => {
  try {
    const e = entity.parse(req.params.entity);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-${e}.csv"`);
    res.send(templateCsv(e));
  } catch (err) {
    next(err);
  }
});

importRouter.get('/', async (req, res, next) => {
  try {
    const q = z
      .object({
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(100).default(20),
        branchId: z.coerce.number().int().positive().optional(),
      })
      .parse(req.query);
    sendSuccess(res, await service.listBatches({ ...q, branchId: q.branchId ? resolveBranchId(req, q.branchId) : undefined }));
  } catch (e) {
    next(e);
  }
});

importRouter.post('/', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new AppError(422, 'VALIDATION_ERROR', 'Choose a .csv or .xlsx file');
    const body = z.object({ entity, branchId: z.coerce.number().int().positive().optional() }).parse(req.body);
    const branchId = resolveBranchId(req, body.branchId);
    const batch = await service.stageImport({
      entity: body.entity,
      branchId,
      userId: req.user!.sub,
      fileName: req.file.originalname,
      buffer: req.file.buffer,
    });
    sendSuccess(res, batch, 201);
  } catch (e) {
    next(e);
  }
});

importRouter.get('/:id', async (req, res, next) => {
  try {
    sendSuccess(res, await service.getBatch(id(req.params.id)));
  } catch (e) {
    next(e);
  }
});

importRouter.get('/:id/rows', async (req, res, next) => {
  try {
    const q = z
      .object({
        status: z.enum(['valid', 'error', 'loaded', 'rolled_back']).optional(),
        page: z.coerce.number().int().positive().default(1),
        limit: z.coerce.number().int().positive().max(200).default(50),
      })
      .parse(req.query);
    sendSuccess(res, await service.listBatchRows(id(req.params.id), q));
  } catch (e) {
    next(e);
  }
});

importRouter.get('/:id/errors.csv', async (req, res, next) => {
  try {
    const csv = await service.errorRowsCsv(id(req.params.id));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="import-${req.params.id}-errors.csv"`);
    res.send(csv);
  } catch (e) {
    next(e);
  }
});

importRouter.get('/:id/reconciliation', async (req, res, next) => {
  try {
    sendSuccess(res, await service.reconcile(id(req.params.id)));
  } catch (e) {
    next(e);
  }
});

importRouter.post('/:id/load', async (req, res, next) => {
  try {
    sendSuccess(res, await service.loadBatch(id(req.params.id), req.user!.sub));
  } catch (e) {
    next(e);
  }
});

importRouter.post('/:id/rollback', async (req, res, next) => {
  try {
    sendSuccess(res, await service.rollbackBatch(id(req.params.id), req.user!.sub));
  } catch (e) {
    next(e);
  }
});

importRouter.delete('/:id', async (req, res, next) => {
  try {
    await service.discardBatch(id(req.params.id));
    sendSuccess(res, { deleted: true });
  } catch (e) {
    next(e);
  }
});
