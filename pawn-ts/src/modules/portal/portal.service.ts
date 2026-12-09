import { createHash, randomInt } from 'node:crypto';
import { getEntitlements, hasFeature } from '../../lib/entitlements.js';
import { signPortalToken } from '../../lib/jwt.js';
import { buildLoanInterestCalc, dec } from '../../lib/loan-helper.js';
import { formatDateOnly } from '../../lib/loan-dates.js';
import { basePrisma, prisma } from '../../lib/prisma.js';
import { runWithTenant } from '../../lib/tenant-context.js';
import { AppError } from '../../shared/errors.js';
import { splitDue } from '../upi/upi.service.js';
import { resolveSender } from '../notifications/notification.service.js';
import { getWhatsAppProvider, toWhatsAppNumber } from '../notifications/whatsapp-provider.js';
import { waLanguageFor } from '../notifications/templates.js';
import { settingsRow, supportedLanguages } from '../settings/organization.service.js';
import { buildCustomerStatement } from '../customers/customer.statement.js';
import { STATEMENT_LOAN_INCLUDE, toStatementLoan } from '../customers/customer.statement.service.js';
import type { PortalFingerprint } from '../events/portal-events.js';

export const OTP_TTL_MS = 5 * 60_000;
export const OTP_MAX_PER_WINDOW = 3; // codes per mobile per 15 minutes
export const OTP_MAX_FAILS = 5; // wrong codes per mobile per 15 minutes, then locked
const WINDOW_MS = 15 * 60_000;

export function normalizeMobile(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  const ten = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(ten) ? ten : null;
}

export function hashOtp(tenantId: number, mobile: string, code: string) {
  const pepper = process.env.JWT_SECRET ?? 'dev';
  return createHash('sha256').update(`${pepper}|${tenantId}|${mobile}|${code}`).digest('hex');
}

/** Resolve the shop from the portal URL and check its plan has the portal. */
export async function portalTenant(slug: string) {
  const t = await basePrisma.tenant.findUnique({ where: { slug }, select: { id: true, name: true, status: true } });
  if (!t || (t.status !== 'active' && t.status !== 'read_only')) throw new AppError(404, 'NOT_FOUND', 'Shop not found');
  const ent = await getEntitlements(t.id);
  if (!hasFeature(ent, 'portal')) throw new AppError(404, 'NOT_FOUND', 'This shop does not use the customer portal');
  return t;
}

export async function portalInfo(slug: string) {
  const t = await portalTenant(slug);
  return runWithTenant(t.id, async () => {
    const org = await prisma.organizationSettings.findFirst({ select: { companyName: true, logoUrl: true, supportedLanguages: true } });
    return {
      shopName: org?.companyName || t.name,
      logoUrl: org?.logoUrl ?? '',
      // Languages the shop offers (for the portal's language switch)
      languages: supportedLanguages(org?.supportedLanguages ?? null),
    };
  });
}

function customersByMobile(mobile: string) {
  return prisma.customer.findMany({
    where: {
      isDeleted: false,
      OR: [{ mobileNo: { endsWith: mobile } }, { whatsappNo: { endsWith: mobile } }],
    },
    select: { id: true, name: true, preferredLanguage: true, mobileNo: true, whatsappNo: true },
  });
}

/**
 * Sends a code on WhatsApp if the number belongs to a customer. The answer is the same
 * either way, so the portal does not reveal who is a customer.
 */
export async function requestOtp(slug: string, rawMobile: string, ip?: string) {
  const t = await portalTenant(slug);
  const mobile = normalizeMobile(rawMobile);
  if (!mobile) throw new AppError(422, 'VALIDATION_ERROR', 'Enter a 10-digit mobile number');
  return runWithTenant(t.id, async () => {
    const since = new Date(Date.now() - WINDOW_MS);
    const recent = await prisma.portalOtp.count({ where: { mobile, createdAt: { gte: since } } });
    if (recent >= OTP_MAX_PER_WINDOW) {
      throw new AppError(429, 'TOO_MANY_CODES', 'Too many codes asked for. Try again in 15 minutes.');
    }
    const customers = await customersByMobile(mobile);
    if (customers.length === 0) return { sent: true };

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await prisma.portalOtp.create({
      data: { mobile, codeHash: hashOtp(t.id, mobile, code), expiresAt: new Date(Date.now() + OTP_TTL_MS), ip: ip?.slice(0, 64) },
    });

    const sender = await resolveSender();
    const template = await prisma.notificationTemplate.findFirst({ where: { key: 'portal_otp' } });
    const to = toWhatsAppNumber(mobile);
    if (sender && to && template?.waTemplateName && template.waStatus === 'approved') {
      const r = await getWhatsAppProvider().sendTemplate(sender, to, template.waTemplateName, waLanguageFor(customers[0].preferredLanguage), [code]);
      if (!r.ok) console.error('[portal] OTP not sent:', r.error);
    } else if (process.env.NODE_ENV !== 'production') {
      console.log(`[portal] OTP for ${mobile} at ${slug}: ${code} (WhatsApp not set up; shown here in development only)`);
    } else {
      console.error('[portal] OTP not sent: WhatsApp sender or approved portal_otp template missing');
    }
    return { sent: true };
  });
}

export async function verifyOtp(slug: string, rawMobile: string, code: string) {
  const t = await portalTenant(slug);
  const mobile = normalizeMobile(rawMobile);
  if (!mobile || !/^\d{6}$/.test(code)) throw new AppError(422, 'VALIDATION_ERROR', 'Enter the 6-digit code');
  return runWithTenant(t.id, async () => {
    const since = new Date(Date.now() - WINDOW_MS);
    const recent = await prisma.portalOtp.findMany({ where: { mobile, createdAt: { gte: since } }, orderBy: { id: 'desc' } });
    const fails = recent.reduce((s, r) => s + r.attempts, 0);
    if (fails >= OTP_MAX_FAILS) throw new AppError(429, 'LOCKED', 'Too many wrong codes. Try again in 15 minutes.');

    const live = recent.find((r) => !r.usedAt && r.expiresAt > new Date());
    if (!live) throw new AppError(401, 'CODE_EXPIRED', 'The code has expired. Ask for a new one.');
    if (live.codeHash !== hashOtp(t.id, mobile, code)) {
      await prisma.portalOtp.update({ where: { id: live.id }, data: { attempts: { increment: 1 } } });
      throw new AppError(401, 'WRONG_CODE', 'Wrong code');
    }
    const claimed = await prisma.portalOtp.updateMany({ where: { id: live.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count === 0) throw new AppError(401, 'CODE_EXPIRED', 'The code has expired. Ask for a new one.');

    const customers = await customersByMobile(mobile);
    if (customers.length === 0) throw new AppError(401, 'WRONG_CODE', 'Wrong code');
    const token = signPortalToken({ tenantId: t.id, mobile, customerIds: customers.map((c) => Number(c.id)) });
    return { token, expiresInMinutes: 15, name: customers[0].name };
  });
}

/** The customer's loans with what is due today (runs inside the shop's tenant scope). */
export async function myLoans(customerIds: number[]) {
  const ids = customerIds.map((c) => BigInt(c));
  const loans = await prisma.loan.findMany({
    where: { customerId: { in: ids }, OR: [{ isSettled: 0 }, { awaitingRelease: true }] },
    include: {
      items: { include: { subCategory: true, item: true } },
      partPayments: { orderBy: { payDate: 'asc' } },
      branch: { select: { name: true, upiEnabled: true, upiVpa: true } },
    },
    orderBy: { renewalDate: 'asc' },
  });
  const today = new Date();
  return loans.map((l) => {
    const calc = l.isSettled === 0 ? buildLoanInterestCalc(l, today) : null;
    const due = calc
      ? splitDue(calc, dec(l.loanAmount), l.partPayments.reduce((s, p) => s + dec(p.interestPart), 0))
      : { closure: 0, interest: 0 };
    return {
      id: Number(l.id),
      receiptNo: String(l.invoiceNo),
      loanDate: formatDateOnly(l.loanDate),
      renewalDate: formatDateOnly(l.renewalDate),
      branchName: l.branch.name,
      loanAmount: dec(l.loanAmount),
      weight: Number((dec(l.netWeightGold) + dec(l.netWeightSilver)).toFixed(3)),
      items: l.items.map((i) => `${i.item.nameEn} · ${dec(i.netWeight).toFixed(3)} g`),
      open: l.isSettled === 0,
      awaitingRelease: l.awaitingRelease,
      overdue: l.isSettled === 0 && l.renewalDate < today,
      interestDue: due.interest,
      closureAmount: due.closure,
      canPayUpi: l.isSettled === 0 && l.branch.upiEnabled && !!l.branch.upiVpa,
    };
  });
}

export async function myPayments(customerIds: number[]) {
  const rows = await prisma.paymentIntent.findMany({
    where: { customerId: { in: customerIds.map((c) => BigInt(c)) } },
    include: { loan: { select: { invoiceNo: true } } },
    orderBy: { id: 'desc' },
    take: 30,
  });
  return rows.map((r) => ({
    id: r.id,
    receiptNo: String(r.loan.invoiceNo),
    purpose: r.purpose,
    amount: dec(r.amount),
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    confirmedAt: r.confirmedAt?.toISOString() ?? null,
  }));
}

/**
 * Statement of account for the signed-in customer: every loan of theirs at this shop, all
 * branches. `customerIds` always come from the portal token, never from the request.
 */
export async function myStatement(customerIds: number[], range: { from?: string; to?: string }) {
  if (range.from && range.to && range.from > range.to) {
    throw new AppError(422, 'VALIDATION_ERROR', 'From date is after the to date');
  }
  const ids = customerIds.map((c) => BigInt(c));
  const customers = await prisma.customer.findMany({
    where: { id: { in: ids }, isDeleted: false },
    select: { id: true, customerId: true, name: true, fatherHusbandName: true, mobileNo: true, address1: true, address2: true, city: true, pinCode: true },
    orderBy: { id: 'asc' },
  });
  const customer = customers[0];
  if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');

  const [rows, org] = await Promise.all([
    prisma.loan.findMany({
      where: { customerId: { in: customers.map((c) => c.id) } },
      include: STATEMENT_LOAN_INCLUDE,
      orderBy: { loanDate: 'asc' },
    }),
    settingsRow(),
  ]);
  // Branch line only when all the loans are at one branch.
  const branchIds = [...new Set(rows.map((l) => l.branchId))];
  const branch =
    branchIds.length === 1
      ? await prisma.branch.findUnique({ where: { id: branchIds[0] }, select: { name: true, address: true, licenceNo: true } })
      : null;

  const statement = buildCustomerStatement(rows.map(toStatementLoan), range);
  return {
    shop: {
      name: org.companyName || branch?.name || '',
      branch: branch?.name ?? '',
      address: branch?.address ?? '',
      licenceNo: branch?.licenceNo ?? '',
    },
    customer: {
      id: Number(customer.id),
      customerId: Number(customer.customerId),
      name: customer.name,
      fatherHusbandName: customer.fatherHusbandName,
      mobileNo: customer.mobileNo,
      address: [customer.address1, customer.address2, customer.city, customer.pinCode].filter(Boolean).join(', '),
    },
    ...statement,
  };
}

/**
 * Small summary of the customer's own loans, part payments and UPI payments, used by the
 * portal live stream to tell whether a shop change touched this customer (see portal-events.ts).
 */
export async function portalFingerprint(customerIds: number[]): Promise<PortalFingerprint> {
  const ids = customerIds.map((c) => BigInt(c));
  const [loans, parts, intents] = await Promise.all([
    prisma.loan.aggregate({ where: { customerId: { in: ids } }, _count: { _all: true }, _max: { updatedOn: true } }),
    prisma.loanPartPayment.aggregate({ where: { loan: { customerId: { in: ids } } }, _count: { _all: true }, _max: { id: true } }),
    prisma.paymentIntent.findMany({ where: { customerId: { in: ids } }, select: { id: true, status: true }, orderBy: { id: 'desc' }, take: 30 }),
  ]);
  return {
    loans: [loans._count._all, loans._max.updatedOn?.getTime() ?? 0, parts._count._all, String(parts._max.id ?? 0)].join('|'),
    payments: intents.map((i) => `${i.id}:${i.status}`).join(','),
  };
}
