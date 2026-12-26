import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "../src/github/client.js";
import { log, sanitize } from "../src/utils/logging.js";
import { withRetry } from "../src/utils/retry.js";
import { githubError } from "./helpers.js";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("withRetry", () => {
  const NOW = 1_767_225_600_000;

  // Una espera falsa: registra los milisegundos y no espera de verdad
  const run = async (...results: unknown[]) => {
    const sleep = vi.fn(async (_ms: number) => {});
    const operation = vi.fn();
    for (const r of results) {
      if (r instanceof Error) operation.mockRejectedValueOnce(r);
      else operation.mockResolvedValueOnce(r);
    }
    const outcome = await withRetry(operation, { sleep, now: () => NOW }).catch((error) => error);
    return { outcome, calls: operation.mock.calls.length, waits: sleep.mock.calls.map(([ms]) => ms) };
  };

  const limit = (headers = {}) => githubError(403, "rate limit", headers);

  it("espera cada vez más y se recupera", async () => {
    expect(await run(limit(), limit(), "ok")).toEqual({ outcome: "ok", calls: 3, waits: [1000, 2000] });
  });

  it("se rinde después de 1, 2 y 4 segundos", async () => {
    const last = limit();
    expect(await run(limit(), limit(), limit(), last)).toEqual({
      outcome: last,
      calls: 4,
      waits: [1000, 2000, 4000],
    });
  });

  it("respeta la espera que pide GitHub", async () => {
    expect((await run(limit({ "retry-after": "5" }), "ok")).waits).toEqual([5000]);
  });

  it.each([
    ["retry-after largo", { "retry-after": "60" }],
    ["límite por hora agotado", { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(NOW / 1000 + 1800) }],
  ])("no insiste si la espera es larga: %s", async (_caso, headers) => {
    expect(await run(limit(headers))).toMatchObject({ calls: 1, waits: [] });
  });

  it.each([400, 401, 403, 404, 500])("no reintenta un %i que no es por límite", async (status) => {
    expect(await run(githubError(status))).toMatchObject({ calls: 1, waits: [] });
  });
});

describe("cliente de GitHub", () => {
  const respond = (data: unknown, status: number) =>
    new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

  it("tiene conectado el retry", async () => {
    vi.useFakeTimers();
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(respond({ message: "secondary rate limit" }, 403))
      .mockResolvedValueOnce(respond({ login: "octocat" }, 200));
    vi.stubGlobal("fetch", fakeFetch);

    const pending = createClient("token-falso").rest.users.getAuthenticated();
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).data.login).toBe("octocat");
    expect(fakeFetch).toHaveBeenCalledTimes(2);
  });

  it("informa una falla de conexión como un 500 sin respuesta", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const error = await createClient("token-falso").rest.users.getAuthenticated().catch((e) => e);
    expect(error.status).toBe(500);
    expect(error.response).toBeUndefined();
  });
});

describe("logs", () => {
  const token = `ghp_${"a".repeat(36)}`;

  it("tapa los tokens y recorta los textos largos", () => {
    const text = sanitize({ body: `mi token es ${token}`, content: "x".repeat(500) });
    expect(text).not.toContain(token);
    expect(text).toContain("[token oculto]");
    expect(text).toContain("(500 caracteres)");
  });

  it("respeta el nivel configurado", () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    log("info", "no se ve");
    log("warn", "se ve");
    expect(console.error).toHaveBeenCalledOnce();
  });
});
