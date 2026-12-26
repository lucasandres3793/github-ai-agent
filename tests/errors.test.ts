import { describe, expect, it } from "vitest";
import {
  AuthenticationError,
  GitHubAPIError,
  isRateLimit,
  NetworkError,
  toToolError,
  ValidationError,
} from "../src/errors/index.js";
import { connectionError, githubError } from "./helpers.js";

describe("de error técnico a mensaje claro", () => {
  // La consigna fija esta frase, así que acá el texto exacto es parte del contrato
  it("nombra el repositorio en el 404", () => {
    expect(toToolError(githubError(404), "hello-world").message).toBe(
      "El repositorio hello-world no fue encontrado. Verifica el nombre e intenta de nuevo",
    );
  });

  it.each([
    ["credenciales inválidas", githubError(401), AuthenticationError, "UNAUTHORIZED"],
    ["sin permisos", githubError(403, "Resource not accessible"), AuthenticationError, "FORBIDDEN"],
    ["no existe", githubError(404), GitHubAPIError, "NOT_FOUND"],
    ["issues deshabilitados", githubError(410), GitHubAPIError, "ISSUES_DISABLED"],
    ["datos rechazados", githubError(422), GitHubAPIError, "GITHUB_REJECTED"],
    ["GitHub caído", githubError(503), GitHubAPIError, "GITHUB_UNAVAILABLE"],
    ["sin conexión", connectionError(), NetworkError, "NETWORK_ERROR"],
  ])("%s", (_caso, raw, errorClass, code) => {
    const error = toToolError(raw);
    expect(error).toBeInstanceOf(errorClass);
    expect(error.code).toBe(code);
  });

  it("no expone el detalle de un error interno", () => {
    const error = toToolError(new TypeError("x is undefined at /Users/lucas/server.ts"));
    expect(error.code).toBe("INTERNAL_ERROR");
    expect(error.message).not.toContain("server.ts");
  });

  it("no vuelve a traducir un error propio", () => {
    const error = new ValidationError("falta el nombre");
    expect(toToolError(error)).toBe(error);
  });
});

describe("rate limit", () => {
  it.each([
    ["403 sin pedidos disponibles", githubError(403, "", { "x-ratelimit-remaining": "0" }), true],
    ["403 con retry-after", githubError(403, "", { "retry-after": "60" }), true],
    ["403 por límite secundario", githubError(403, "You have exceeded a secondary rate limit"), true],
    ["429", githubError(429), true],
    ["403 por permisos", githubError(403, "", { "x-ratelimit-remaining": "4999" }), false],
    ["401", githubError(401), false],
  ])("%s -> %s", (_caso, error, expected) => {
    expect(isRateLimit(error)).toBe(expected);
  });

  it("dice cuándo se renueva", () => {
    const error = githubError(403, "", { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1767225600" });
    expect(toToolError(error).message).toContain("2026-01-01T00:00:00.000Z");
  });
});
