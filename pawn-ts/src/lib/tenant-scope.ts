/**
 * Pure helpers that add tenant_id to Prisma query arguments.
 * Kept separate from the client so they can be unit-tested without a database.
 */

export interface ForeignKey {
  /** Scalar column on this model, e.g. branchId. */
  field: string;
  /** Related model, e.g. Branch. */
  model: string;
  /** Referenced column on the related model, e.g. id. */
  references: string;
}

export interface ModelShape {
  /** Model has a tenantId column. */
  scoped: boolean;
  /** Relation field name → related model name. */
  relations: Record<string, string>;
  /** Single-column foreign keys declared on this model. */
  foreignKeys: ForeignKey[];
}

export type ModelMap = Record<string, ModelShape>;

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const each = (v: unknown, fn: (x: Obj) => void) => {
  if (Array.isArray(v)) v.forEach((x) => isObj(x) && fn(x));
  else if (isObj(v)) fn(v);
};

/** Operations whose `where` must be limited to the tenant. */
export const WHERE_OPERATIONS = new Set([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

export const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn', 'upsert']);

/** Every operation that touches a model; anything else is refused for scoped models. */
export const KNOWN_OPERATIONS = new Set([...WHERE_OPERATIONS, ...CREATE_OPERATIONS]);

function scopeUniqueWhere(models: ModelMap, model: string, where: Obj, tenantId: number) {
  if (models[model]?.scoped) where.tenantId = tenantId;
}

/** Walk nested write arguments of `model`, stamping tenantId on every row that gets created. */
function walkWrite(models: ModelMap, model: string, data: Obj, tenantId: number, isCreate: boolean) {
  const shape = models[model];
  if (!shape) return;
  if (isCreate && shape.scoped) data.tenantId = tenantId;

  for (const [field, related] of Object.entries(shape.relations)) {
    const nested = data[field];
    if (!isObj(nested)) continue;

    each(nested.create, (row) => walkWrite(models, related, row, tenantId, true));
    if (isObj(nested.createMany)) {
      each(nested.createMany.data, (row) => walkWrite(models, related, row, tenantId, true));
    }
    each(nested.connectOrCreate, (c) => {
      if (isObj(c.where)) scopeUniqueWhere(models, related, c.where, tenantId);
      if (isObj(c.create)) walkWrite(models, related, c.create, tenantId, true);
    });
    each(nested.upsert, (u) => {
      if (isObj(u.where)) scopeUniqueWhere(models, related, u.where, tenantId);
      if (isObj(u.create)) walkWrite(models, related, u.create, tenantId, true);
      if (isObj(u.update)) walkWrite(models, related, u.update, tenantId, false);
    });
    each(nested.update, (u) => {
      // to-many: { where, data }; to-one: data directly or { where?, data }
      if (isObj(u.data)) walkWrite(models, related, u.data, tenantId, false);
      else walkWrite(models, related, u, tenantId, false);
    });
    // connect / set: refuse to link a row that belongs to another tenant
    each(nested.connect, (w) => scopeUniqueWhere(models, related, w, tenantId));
    each(nested.set, (w) => scopeUniqueWhere(models, related, w, tenantId));
  }
}

/**
 * Returns a copy of `args` limited to `tenantId` for the given model and operation.
 * Throws for operations it does not know, so new Prisma operations cannot bypass scoping silently.
 */
export function scopeArgs(
  models: ModelMap,
  model: string,
  operation: string,
  args: unknown,
  tenantId: number
): Obj {
  const out: Obj = isObj(args) ? structuredCloneArgs(args) : {};
  if (!models[model]?.scoped) return out;
  if (!KNOWN_OPERATIONS.has(operation)) {
    throw new Error(`Tenant scoping does not support ${model}.${operation}`);
  }

  if (WHERE_OPERATIONS.has(operation)) {
    out.where = { ...(isObj(out.where) ? out.where : {}), tenantId };
  }

  switch (operation) {
    case 'create':
      out.data = isObj(out.data) ? out.data : {};
      walkWrite(models, model, out.data as Obj, tenantId, true);
      break;
    case 'createMany':
    case 'createManyAndReturn':
      each(out.data, (row) => walkWrite(models, model, row, tenantId, true));
      break;
    case 'upsert':
      out.create = isObj(out.create) ? out.create : {};
      walkWrite(models, model, out.create as Obj, tenantId, true);
      if (isObj(out.update)) walkWrite(models, model, out.update, tenantId, false);
      break;
    case 'update':
    case 'updateMany':
    case 'updateManyAndReturn':
      if (isObj(out.data)) {
        // Never allow moving a row to another tenant.
        delete (out.data as Obj).tenantId;
        walkWrite(models, model, out.data as Obj, tenantId, false);
      }
      break;
  }
  return out;
}

/** Shallow-ish copy that keeps Prisma values (Decimal, Date, BigInt, Buffer) intact. */
function structuredCloneArgs<T>(value: T): T {
  if (Array.isArray(value)) return value.map(structuredCloneArgs) as T;
  if (isObj(value) && Object.getPrototypeOf(value) === Object.prototype) {
    const copy: Obj = {};
    for (const [k, v] of Object.entries(value)) copy[k] = structuredCloneArgs(v);
    return copy as T;
  }
  return value;
}

/**
 * Foreign-key values being written, grouped by the related model, for models that are tenant-scoped.
 * Used to refuse writes that point at another shop's rows (e.g. branchId of a branch you don't own).
 * Covers top-level data and nested creates.
 */
export function collectForeignKeys(
  models: ModelMap,
  model: string,
  operation: string,
  args: unknown
): Map<string, { references: string; values: Set<number | bigint> }> {
  const found = new Map<string, { references: string; values: Set<number | bigint> }>();
  if (!isObj(args)) return found;

  const visit = (m: string, data: Obj) => {
    const shape = models[m];
    if (!shape) return;
    for (const fk of shape.foreignKeys) {
      const v = data[fk.field];
      if ((typeof v === 'number' || typeof v === 'bigint') && models[fk.model]?.scoped) {
        const key = `${fk.model}.${fk.references}`;
        const entry = found.get(key) ?? { references: fk.references, values: new Set() };
        entry.values.add(v);
        found.set(key, entry);
      }
    }
    for (const [field, related] of Object.entries(shape.relations)) {
      const nested = data[field];
      if (!isObj(nested)) continue;
      each(nested.create, (row) => visit(related, row));
      if (isObj(nested.createMany)) each(nested.createMany.data, (row) => visit(related, row));
      each(nested.connectOrCreate, (c) => isObj(c.create) && visit(related, c.create));
      each(nested.upsert, (u) => {
        if (isObj(u.create)) visit(related, u.create);
        if (isObj(u.update)) visit(related, u.update);
      });
      each(nested.update, (u) => visit(related, isObj(u.data) ? u.data : u));
    }
  };

  switch (operation) {
    case 'create':
    case 'update':
    case 'updateMany':
    case 'updateManyAndReturn':
      if (isObj(args.data)) visit(model, args.data);
      break;
    case 'createMany':
    case 'createManyAndReturn':
      each(args.data, (row) => visit(model, row));
      break;
    case 'upsert':
      if (isObj(args.create)) visit(model, args.create);
      if (isObj(args.update)) visit(model, args.update);
      break;
  }
  return found;
}

/**
 * Build the model map from Prisma's runtime DMMF (models, fields, relations) plus the
 * foreign keys extracted from schema.prisma (the runtime DMMF omits them).
 */
export function buildModelMap(
  dmmfModels: ReadonlyArray<{
    name: string;
    fields: ReadonlyArray<{
      name: string;
      kind: string;
      type: string;
      relationFromFields?: ReadonlyArray<string>;
      relationToFields?: ReadonlyArray<string>;
    }>;
  }>,
  foreignKeys: Record<string, ForeignKey[]> = {}
): ModelMap {
  const map: ModelMap = {};
  for (const m of dmmfModels) {
    const relations: Record<string, string> = {};
    const fks: ForeignKey[] = [...(foreignKeys[m.name] ?? [])];
    let scoped = false;
    for (const f of m.fields) {
      if (f.kind === 'object') {
        relations[f.name] = f.type;
        if (
          f.relationFromFields?.length === 1 &&
          f.relationToFields?.length === 1 &&
          !fks.some((k) => k.field === f.relationFromFields![0])
        ) {
          fks.push({ field: f.relationFromFields[0], model: f.type, references: f.relationToFields[0] });
        }
      }
      if (f.name === 'tenantId') scoped = true;
    }
    map[m.name] = { scoped, relations, foreignKeys: fks };
  }
  return map;
}
