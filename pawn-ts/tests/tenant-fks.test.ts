import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOREIGN_KEYS } from '../src/lib/tenant-fks.generated.js';
import { parseForeignKeys } from '../src/lib/schema-relations.js';

describe('generated foreign-key map', () => {
  it('matches prisma/schema.prisma (run: npx tsx scripts/gen-tenant-fks.ts)', () => {
    expect(FOREIGN_KEYS).toEqual(parseForeignKeys(readFileSync('prisma/schema.prisma', 'utf8')));
  });

  it('covers the main tenant links', () => {
    expect(FOREIGN_KEYS.Loan).toContainEqual({ field: 'branchId', model: 'Branch', references: 'id' });
    expect(FOREIGN_KEYS.Loan).toContainEqual({ field: 'customerId', model: 'Customer', references: 'id' });
  });
});
