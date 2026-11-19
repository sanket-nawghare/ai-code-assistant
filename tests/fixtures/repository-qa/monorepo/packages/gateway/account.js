import { validateAccount } from "../validation/index.js";

export function validateGatewayAccount(account) {
  return validateAccount(account);
}
