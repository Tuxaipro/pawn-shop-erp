import { beforeEach, describe, expect, it, vi } from 'vitest';

const findFirst = vi.fn();
vi.mock('../src/lib/prisma.js', () => ({ prisma: { bankDeposit: { findFirst } } }));

const { assertNotRepledged } = await import('../src/lib/loan-helper.js');

describe('auction blocked while gold is re-pledged', () => {
  beforeEach(() => findFirst.mockReset());

  it('throws LOAN_REPLEDGED when a bank deposit is open', async () => {
    findFirst.mockResolvedValue({ id: 1n });
    await expect(assertNotRepledged(10n)).rejects.toMatchObject({ statusCode: 409, code: 'LOAN_REPLEDGED' });
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { loanId: 10n, isBankSettled: false } })
    );
  });

  it('allows auction when no open bank deposit exists', async () => {
    findFirst.mockResolvedValue(null);
    await expect(assertNotRepledged(10n)).resolves.toBeUndefined();
  });
});
