import { loadConfig } from "../config/load-config.js";

export function startServer(environment: Record<string, string | undefined>) {
  const config = loadConfig(environment);
  return { upstreamRequestTimeout: config.requestTimeoutMs };
}
