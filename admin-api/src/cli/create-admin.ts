/**
 * Create a team member, or reset one's MPIN:
 *   ADMIN_MPIN=<6 digits> npm run admin:create -- --mobile 98xxxxxxxx --name "Your Name" [--role owner]
 * The MPIN is read from the ADMIN_MPIN environment variable (never from the command line, so it does
 * not land in shell history). Without it, a random valid MPIN is made and printed once.
 * Existing members from before MPIN sign-in have no mobile: add `--id <team member id>` to give
 * that member this mobile and MPIN instead of creating a new one.
 */
import 'dotenv/config';
import { prisma } from '../lib/prisma.js';
import { generateMpin, hashMpin, mpinProblem, normalizeMobile } from '../lib/mpin.js';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const ROLES = ['owner', 'sales', 'support', 'finance'];

async function main() {
  const usage = 'Usage: ADMIN_MPIN=<6 digits> npm run admin:create -- --mobile 98xxxxxxxx --name "Your Name" [--role owner]';
  if (process.argv.includes('--mpin') || process.argv.includes('--password')) throw new Error(`Do not pass the MPIN on the command line. ${usage}`);
  const mobile = normalizeMobile(arg('mobile') ?? '');
  if (!mobile) throw new Error(`Give a 10-digit Indian mobile number. ${usage}`);
  const name = arg('name') ?? 'Owner';
  const role = arg('role') ?? 'owner';
  if (!ROLES.includes(role)) throw new Error(`Role must be one of ${ROLES.join(', ')}`);
  const fromEnv = process.env.ADMIN_MPIN?.trim();
  const mpin = fromEnv || generateMpin();
  const problem = mpinProblem(mpin);
  if (problem) throw new Error(`ADMIN_MPIN: ${problem}`);
  const mpinHash = await hashMpin(mpin);
  const existingId = arg('id') ? Number(arg('id')) : null;
  if (existingId) {
    const other = await prisma.adminUser.findUnique({ where: { mobile } });
    if (other && other.id !== existingId) throw new Error(`Mobile ${mobile} already belongs to team member ${other.id}`);
    await prisma.adminUser.update({ where: { id: existingId }, data: { mobile, mpinHash, role, isActive: true, mpinFailed: 0, mpinLockedUntil: null, ...(arg('name') ? { name } : {}) } });
  } else await prisma.adminUser.upsert({
    where: { mobile },
    update: { mpinHash, role, isActive: true, mpinFailed: 0, mpinLockedUntil: null },
    create: { mobile, name, role, mpinHash },
  });
  console.log(`Team member ${mobile} (${role}) ready.${fromEnv ? ' MPIN taken from ADMIN_MPIN.' : ` MPIN: ${mpin}`}\nSign in with the mobile number and MPIN, then turn on 2-step sign-in.`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
