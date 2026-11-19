export function reconcileLedgerRule(entry) {
  return entry.debit === entry.credit;
}
