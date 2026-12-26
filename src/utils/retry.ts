import { headersOf, isRateLimit } from "../errors/index.js";
import { log } from "./logging.js";

const BACKOFF = [1000, 2000, 4000];
const MAX_WAIT = 10_000;

type Options = {
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Cuánto pide esperar GitHub, si lo dice
function requestedWait(error: unknown, now: number): number {
  const headers = headersOf(error);
  const retryAfter = Number(headers["retry-after"]);
  if (retryAfter > 0) return retryAfter * 1000;

  const reset = Number(headers["x-ratelimit-reset"]);
  if (headers["x-ratelimit-remaining"] === "0" && reset > 0) return reset * 1000 - now;
  return 0;
}

// Reintenta solo ante un rate limit, esperando cada vez más (1, 2 y 4 segundos).
// Es seguro también al escribir: con ese error, GitHub rechazó el pedido y no hizo nada.
// Si GitHub pide esperar más de 10 segundos no insiste: el agente avisa cuándo volver.
export async function withRetry<T>(
  operation: () => Promise<T>,
  { sleep = wait, now = Date.now }: Options = {},
): Promise<T> {
  for (const backoff of BACKOFF) {
    try {
      return await operation();
    } catch (error) {
      if (!isRateLimit(error)) throw error;
      const delay = Math.max(backoff, requestedWait(error, now()));
      if (delay > MAX_WAIT) throw error;
      log("warn", `Rate limit de GitHub: nuevo intento en ${delay} ms`);
      await sleep(delay);
    }
  }
  return operation();
}
