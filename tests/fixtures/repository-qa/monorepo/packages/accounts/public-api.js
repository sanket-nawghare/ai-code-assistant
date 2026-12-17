import { readAccount } from "../storage/account-store.js";

export function loadAccount(id) {
  return readAccount(id);
}
