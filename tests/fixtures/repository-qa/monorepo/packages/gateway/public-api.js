import { loadAccount } from "../accounts/public-api.js";

export function gatewayAccountRequest(id) {
  return loadAccount(id);
}
