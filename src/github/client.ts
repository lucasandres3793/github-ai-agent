import { Octokit } from "@octokit/rest";
import { log } from "../utils/logging.js";
import { withRetry } from "../utils/retry.js";

const TIMEOUT = 15_000;

// Configura la conexión: token, tiempo máximo de espera, logs y reintentos
export function createClient(token: string): Octokit {
  const debug = (message: string) => log("debug", `octokit: ${message}`);

  const octokit = new Octokit({
    auth: token,
    userAgent: "github-ai-agent",
    log: { debug, info: debug, warn: debug, error: debug },
    request: {
      fetch: (url: string, options: RequestInit) =>
        fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT) }),
    },
  });

  // Todas las llamadas pasan por acá, así que el retry se define una sola vez
  octokit.hook.wrap("request", (request, options) => withRetry(async () => request(options)));
  return octokit;
}
