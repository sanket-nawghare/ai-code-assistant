import { parseToken } from "../security/parse-token.js";
import { requireActiveAccount } from "../accounts/require-active-account.js";

export function authenticationMiddleware(request: { token?: string }) {
  const accountId = parseToken(request.token);
  return requireActiveAccount(accountId);
}
