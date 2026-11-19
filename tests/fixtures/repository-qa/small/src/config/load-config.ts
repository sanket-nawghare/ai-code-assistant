export function loadConfig(environment: Record<string, string | undefined>) {
  const rawRequestTimeout = environment.REQUEST_TIMEOUT_MS;
  const requestTimeoutMs =
    rawRequestTimeout === undefined ? 5000 : Number(rawRequestTimeout);
  if (!Number.isFinite(requestTimeoutMs))
    throw new Error("Invalid request timeout");
  return { requestTimeoutMs };
}
