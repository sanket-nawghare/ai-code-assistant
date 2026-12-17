export function parseToken(token: string | undefined): string {
  if (!token?.startsWith("valid:")) throw new Error("invalid_token");
  return token.slice("valid:".length);
}
