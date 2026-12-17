import { mapAccountError } from "../http/map-account-error.js";

export function requireActiveAccount(accountId: string) {
  const account = { id: accountId, disabled: accountId === "disabled" };
  if (account.disabled) return mapAccountError("disabled_account");
  return account;
}
