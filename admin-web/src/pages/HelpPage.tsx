import { Link } from 'react-router-dom';
import { PageTitle } from '../components/Shell';
import { Card, CardTitle } from '../components/ui/Card';

const GUIDES: { title: string; steps: string[]; link?: { to: string; label: string } }[] = [
  {
    title: 'Add a shop by hand (phone sale, on-premise)',
    steps: [
      'Press "+ Add client" at the top and fill in the owner, mobile, state, plan and branches.',
      'Send the payment link from the client page, or record a bank transfer as a manual payment.',
      'The shop is created when the first payment is confirmed; the owner signs in at the shop address with their mobile number and MPIN.',
    ],
    link: { to: '/clients', label: 'Open clients' },
  },
  {
    title: 'A monthly debit failed',
    steps: [
      'Failed debits are listed on the Overview with the reason and the next retry date (day 1, 3 and 7).',
      'If the mandate was revoked, a re-approval link is sent automatically; you can resend it from the client page.',
      'After the grace period the shop becomes read-only: staff can view records and take customer payments, but not lend.',
    ],
    link: { to: '/billing', label: 'Open billing' },
  },
  {
    title: 'Demo requests and follow-ups',
    steps: [
      'New website, WhatsApp and phone requests land in "CRM & demos" in the New column.',
      'Set the next step and date on each lead; today\'s follow-ups are listed under the board with Call and WhatsApp buttons.',
      'Moving a lead to Lost asks for a reason, so "Why we lost" stays useful.',
    ],
    link: { to: '/crm', label: 'Open CRM' },
  },
  {
    title: 'Data migration for a new shop',
    steps: [
      'Each migration moves through waiting for data → trial import → owner sign-off → completed.',
      'Run the trial import in the shop\'s Import data screen and check the totals with the owner before loading.',
      'Excel, CSV and SQL backups only; paper registers are not accepted.',
    ],
    link: { to: '/migrations', label: 'Open migrations' },
  },
  {
    title: 'Plans, prices and features',
    steps: [
      'Saving a plan makes a new version for new sign-ups; existing shops stay on their version until you move them.',
      'When you move a shop to the current version, price changes apply from its next billing period.',
    ],
    link: { to: '/plans', label: 'Open plans' },
  },
  {
    title: 'Team access and 2-step sign-in',
    steps: [
      'Add colleagues under Admin users with only the permissions they need (CRM, billing, migrations).',
      'Everyone should turn on 2-step sign-in from My account; every admin action is written to the audit log.',
    ],
    link: { to: '/team', label: 'Open admin users' },
  },
];

/** Short how-to guides for the control plane. */
export function HelpPage() {
  return (
    <div className="flex flex-col gap-5">
      <PageTitle title="Help & guides" subtitle="How to handle the common jobs in the control plane" />
      <div className="grid gap-5 lg:grid-cols-2">
        {GUIDES.map((g) => (
          <Card key={g.title}>
            <CardTitle>{g.title}</CardTitle>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-ink-2">
              {g.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {g.link && (
              <Link to={g.link.to} className="mt-3 inline-block text-sm font-semibold text-gold-ink">
                {g.link.label} →
              </Link>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
