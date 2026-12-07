/**
 * Set a staff login's mobile number and MPIN, and unlock it. For logins made before mobile + MPIN
 * sign-in (they have no MPIN yet) and for an owner who is locked out.
 *   dev:  LOGIN_MPIN=482916 npx tsx src/cli/reset-login.ts --shop default --user-id 1 --mobile 9876543210
 *         LOGIN_MPIN=482916 npx tsx src/cli/reset-login.ts --shop default --owner --mobile 9876543210
 *   prod: node dist/cli/reset-login.js ...
 * The MPIN is read from LOGIN_MPIN so it does not end up in shell history.
 */
import { parseArgs } from 'node:util';
import { hashMpin, mpinProblem, normalizeMobile } from '../lib/login-credentials.js';
import { basePrisma } from '../lib/prisma.js';

const { values } = parseArgs({
  options: {
    shop: { type: 'string' },
    'user-id': { type: 'string' },
    owner: { type: 'boolean' },
    mobile: { type: 'string' },
  },
});

async function main() {
  const mpin = process.env.LOGIN_MPIN ?? '';
  if (!values.shop || (!values['user-id'] && !values.owner) || !mpin) {
    throw new Error('Usage: LOGIN_MPIN=<6 digits> reset-login --shop <shop-id> (--user-id <id> | --owner) [--mobile <mobile>]');
  }
  const problem = mpinProblem(mpin);
  if (problem) throw new Error(problem);
  const mobileNo = values.mobile ? normalizeMobile(values.mobile) : undefined;
  if (values.mobile && !mobileNo) throw new Error('Enter a valid 10-digit mobile number');

  const tenant = await basePrisma.tenant.findUnique({ where: { slug: values.shop.toLowerCase() } });
  if (!tenant) throw new Error(`No shop with id "${values.shop}"`);
  const user = values.owner
    ? await basePrisma.user.findFirst({ where: { tenantId: tenant.id, role: 'SUPER_ADMIN', isActive: true }, orderBy: { id: 'asc' } })
    : await basePrisma.user.findFirst({ where: { tenantId: tenant.id, id: Number(values['user-id']) } });
  if (!user) throw new Error('No such login in this shop');
  if (!mobileNo && !user.mobileNo) throw new Error('This login has no mobile number yet: pass --mobile');
  if (mobileNo && mobileNo !== user.mobileNo) {
    const taken = await basePrisma.user.findFirst({ where: { tenantId: tenant.id, mobileNo, id: { not: user.id } } });
    if (taken) throw new Error('This mobile number already has a login in this shop');
  }

  await basePrisma.user.update({
    where: { id: user.id },
    data: { ...(mobileNo ? { mobileNo } : {}), mpinHash: await hashMpin(mpin), failedLogins: 0, lockedUntil: null },
  });
  console.log(`Login ready: ${user.name} (${tenant.slug}) signs in with mobile ${mobileNo ?? user.mobileNo} and the new MPIN.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => basePrisma.$disconnect());
