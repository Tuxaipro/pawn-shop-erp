/** Cash settled at the renewal counter. Amounts in INR. */
export interface RenewalSettlementInput {
  /** Net payable on the old loan (principal + interest + penal − part payments − advance credit). */
  netPayable: number;
  /** Interest discount given on the old loan. */
  discount?: number;
  /** Renewal fee (service charge) taken for the new loan. */
  renewalFee?: number;
  /** Amount of the new loan. */
  newLoanAmount: number;
}

export function renewalSettlement(input: RenewalSettlementInput) {
  const discount = Math.max(0, input.discount ?? 0);
  const renewalFee = Math.max(0, input.renewalFee ?? 0);
  const dueOnOldLoan = Math.max(0, input.netPayable - discount);
  const totalDue = dueOnOldLoan + renewalFee;
  const diff = totalDue - input.newLoanAmount;
  return {
    dueOnOldLoan,
    renewalFee,
    totalDue,
    newLoanAmount: input.newLoanAmount,
    cashFromCustomer: Math.max(0, diff),
    cashToCustomer: Math.max(0, -diff),
  };
}
