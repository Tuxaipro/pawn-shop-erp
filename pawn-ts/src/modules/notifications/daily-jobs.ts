import { formatDateOnly, parseDateOnly, todayInIndia } from '../../lib/loan-dates.js';
import { buildLoanInterestCalc } from '../../lib/loan-helper.js';
import { getEntitlements, hasFeature } from '../../lib/entitlements.js';
import { basePrisma, prisma } from '../../lib/prisma.js';
import { portalUrl } from '../../lib/shop-host.js';
import { requireTenantId } from '../../lib/tenant-context.js';
import { listAtRiskLoans } from '../loans/loan.service.js';
import { notifyLoanEvent } from './notification-events.js';

const DAY = 86_400_000;

/** interest_due reminders 7 days and 1 day before the renewal date (current shop). */
export async function queueInterestDueReminders(today = todayInIndia()) {
  const base = parseDateOnly(today);
  const targets = [7, 1].map((d) => new Date(base.getTime() + d * DAY));
  const loans = await prisma.loan.findMany({
    where: { isSettled: 0, renewalDate: { in: targets } },
    include: { partPayments: true },
  });
  // With the customer portal in the plan, the reminder carries a link to see or pay the loan.
  const tenantId = requireTenantId();
  const tenant = await basePrisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } });
  const portalLink = tenant && hasFeature(await getEntitlements(tenantId), 'portal') ? portalUrl(tenant.slug) : null;
  const linkTemplate = await prisma.notificationTemplate.findFirst({ where: { key: 'interest_due_link' }, select: { waStatus: true } });
  // WhatsApp uses the link version once Meta has approved it; email always gets the link.
  const waKey = portalLink && linkTemplate?.waStatus === 'approved' ? 'interest_due_link' : 'interest_due';
  let queued = 0;
  for (const loan of loans) {
    const already = await prisma.notification.findFirst({
      where: { loanId: loan.id, templateKey: { in: ['interest_due', 'interest_due_link'] }, createdOn: { gte: base } },
      select: { id: true },
    });
    if (already) continue;
    const calc = buildLoanInterestCalc(loan, base);
    await notifyLoanEvent(
      waKey,
      loan.id,
      {
        due_date: formatDateOnly(loan.renewalDate),
        amount: calc?.netPayable ?? Number(loan.loanAmount),
        ...(portalLink ? { portal_link: portalLink } : {}),
      },
      { emailTemplateKey: portalLink ? 'interest_due_link' : undefined }
    );
    queued++;
  }
  return { queued };
}

/** margin_alert for at-risk loans, at most once a week per loan (current shop). */
export async function queueMarginAlerts(today = todayInIndia()) {
  const branches = await prisma.branch.findMany({ where: { isActive: true }, select: { id: true } });
  const weekAgo = new Date(parseDateOnly(today).getTime() - 7 * DAY);
  let queued = 0;
  for (const b of branches) {
    const risk = await listAtRiskLoans(b.id, today);
    for (const r of risk.items) {
      const recent = await prisma.notification.findFirst({
        where: { loanId: BigInt(r.loanId), templateKey: 'margin_alert', createdOn: { gte: weekAgo } },
        select: { id: true },
      });
      if (recent) continue;
      await notifyLoanEvent('margin_alert', BigInt(r.loanId), { ltv_percent: Math.round(r.ltvPercent) });
      queued++;
    }
  }
  return { queued };
}
