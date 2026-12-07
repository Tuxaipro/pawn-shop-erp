/**
 * Applies database migrations.
 *   dev:  npm run db:migrate
 *   prod: node dist/cli/migrate.js   (the Docker image runs this on start)
 *
 * Databases created before migrations were introduced (with `prisma db push`) have tables
 * but no migration history. For those, 0_init is recorded as already applied (baseline)
 * and only the newer migrations run. Take a backup first: pg_dump -Fc pawn_erp > backup.dump
 */
import { execSync } from 'node:child_process';
import { basePrisma } from '../lib/prisma.js';
import { runDataMigrations } from '../lib/data-migrations.js';
import { resetMasterSequences } from '../lib/reset-sequences.js';

const run = (cmd: string) => execSync(cmd, { stdio: 'inherit' });

async function tableExists(name: string): Promise<boolean> {
  const rows = await basePrisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = current_schema() AND table_name = ${name}
    ) AS "exists"`;
  return rows[0]?.exists ?? false;
}

async function main() {
  const hasHistory = await tableExists('_prisma_migrations');
  const hasAppTables = await tableExists('loan_details');

  if (!hasHistory && hasAppTables) {
    console.log('Existing database without migration history: marking 0_init as applied (baseline).');
    run('npx prisma migrate resolve --applied 0_init');
  }

  run('npx prisma migrate deploy');
  await resetMasterSequences();
  await runDataMigrations();
  console.log('Database is up to date.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => basePrisma.$disconnect());
