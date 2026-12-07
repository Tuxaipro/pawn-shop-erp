/** First admin user: npm run admin:create -- --email you@example.com --name "Your Name" [--role owner] */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { prisma } from '../lib/prisma.js';

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const email = arg('email')?.toLowerCase();
  const name = arg('name') ?? 'Owner';
  const role = arg('role') ?? 'owner';
  if (!email) throw new Error('Usage: npm run admin:create -- --email you@example.com --name "Your Name"');
  const password = arg('password') ?? randomBytes(9).toString('base64url');
  await prisma.adminUser.upsert({
    where: { email },
    update: { passwordHash: await bcrypt.hash(password, 10), role, isActive: true },
    create: { email, name, role, passwordHash: await bcrypt.hash(password, 10) },
  });
  console.log(`Admin ${email} (${role}) ready. Password: ${password}\nChange it and turn on 2-step sign-in after signing in.`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
