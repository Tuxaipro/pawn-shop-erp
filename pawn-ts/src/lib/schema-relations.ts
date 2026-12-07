import type { ForeignKey } from './tenant-scope.js';

/**
 * Reads single-column foreign keys from schema.prisma text. Prisma's runtime DMMF does not
 * include relation fields/references, so they are extracted from the schema at build time
 * (scripts/gen-tenant-fks.ts) and checked for drift by tests/tenant-fks.test.ts.
 */
export function parseForeignKeys(schema: string): Record<string, ForeignKey[]> {
  const out: Record<string, ForeignKey[]> = {};
  const modelRe = /^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm;
  for (const [, model, body] of schema.matchAll(modelRe)) {
    const fks: ForeignKey[] = [];
    for (const line of body.split('\n')) {
      const m = /^\s*\w+\s+(\w+)\??\s+.*@relation\(([^)]*)\)/.exec(line);
      if (!m) continue;
      const fields = /fields:\s*\[([^\]]*)\]/.exec(m[2])?.[1].split(',').map((s) => s.trim());
      const refs = /references:\s*\[([^\]]*)\]/.exec(m[2])?.[1].split(',').map((s) => s.trim());
      if (fields?.length === 1 && refs?.length === 1) {
        fks.push({ field: fields[0], model: m[1], references: refs[0] });
      }
    }
    if (fks.length) out[model] = fks;
  }
  return out;
}
