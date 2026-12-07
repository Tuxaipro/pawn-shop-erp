/**
 * Cyberzio-only: issue an on-premise licence.
 *
 *   # once: create the key pair, keep licence-private.pem secret (password manager / vault)
 *   openssl genpkey -algorithm ed25519 -out licence-private.pem
 *   openssl pkey -in licence-private.pem -pubout -out licence-public.pem
 *
 *   npx tsx scripts/licence-sign.ts --key licence-private.pem --customer "Sri Lakshmi Bankers" \
 *     --id LIC-2026-001 --branches 3 --expires 2027-12-31 > licence.json
 *
 * Give the customer licence.json and set LICENCE_PUBLIC_KEY to the contents of licence-public.pem.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { signLicence } from '../src/lib/licence.js';

const { values } = parseArgs({
  options: {
    key: { type: 'string' },
    customer: { type: 'string' },
    id: { type: 'string' },
    branches: { type: 'string', default: '1' },
    expires: { type: 'string' },
    features: { type: 'string', default: '' },
  },
});

if (!values.key || !values.customer || !values.id || !values.expires) {
  console.error('Required: --key --customer --id --expires [--branches] [--features a,b]');
  process.exit(1);
}

const file = signLicence(
  {
    licenceId: values.id,
    customerName: values.customer,
    maxBranches: Number(values.branches),
    expiresOn: values.expires,
    features: values.features ? values.features.split(',').map((s) => s.trim()) : [],
  },
  readFileSync(values.key, 'utf8')
);
console.log(JSON.stringify(file, null, 2));
