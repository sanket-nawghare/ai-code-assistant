export function reconcileLedgerRule(legacyEntry) {
  return legacyEntry.status === "archived";
}
