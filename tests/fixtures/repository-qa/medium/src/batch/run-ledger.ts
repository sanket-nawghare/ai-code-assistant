import { reconcileLedgerRule } from "../ledger/reconcile-rule.js";

export function runLedgerBatch(entries) {
  return entries.filter(reconcileLedgerRule);
}
