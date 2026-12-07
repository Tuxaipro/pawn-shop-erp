/** Prints a new Ed25519 key pair and shared secret for .env files. */
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const oneLine = (pem: string) => pem.trim().replace(/\n/g, '\\n');
console.log('# admin-api/.env');
console.log(`ENTITLEMENT_PRIVATE_KEY="${oneLine(privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())}"`);
const secret = randomBytes(32).toString('hex');
console.log(`CONTROL_PLANE_SECRET=${secret}`);
console.log('\n# pawn-ts/.env');
console.log(`CONTROL_PLANE_PUBLIC_KEY="${oneLine(publicKey.export({ type: 'spki', format: 'pem' }).toString())}"`);
console.log(`CONTROL_PLANE_SECRET=${secret}`);
console.log('CONTROL_PLANE_URL=http://localhost:3010');
