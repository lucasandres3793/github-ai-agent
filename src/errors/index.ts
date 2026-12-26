import type { z } from "zod";
import type { ErrorCode, Failure } from "../types.js";

// Base común: todo error que llega al agente tiene un código y un mensaje claro
export class ToolError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

// El input está mal: GitHub no se enteró
export class ValidationError extends ToolError {
  constructor(message: string) {
    super("VALIDATION_ERROR", message);
  }

  static fromZod(error: z.ZodError): ValidationError {
    const problems = error.issues.map((issue) => {
      const field = issue.path.join(".");
      return field ? `${field}: ${issue.message}` : issue.message;
    });
    return new ValidationError(problems.join("; "));
  }
}

// El token falta, venció o no alcanza para la operación
export class AuthenticationError extends ToolError {
  constructor(code: "UNAUTHORIZED" | "FORBIDDEN", message: string) {
    super(code, message);
  }
}

// El pedido salió y GitHub no contestó: no se sabe si llegó
export class NetworkError extends ToolError {
  constructor(message: string) {
    super("NETWORK_ERROR", message);
  }
}

// GitHub contestó, pero la operación no se pudo hacer
export class GitHubAPIError extends ToolError {}

// ---------- Traducción: de error crudo a mensaje claro ----------

type RawGitHubError = {
  status?: number;
  response?: {
    headers?: Record<string, string | undefined>;
    data?: { message?: string; errors?: { message?: string }[] };
  };
};

export const statusOf = (error: unknown) => (error as RawGitHubError | null)?.status;

export const headersOf = (error: unknown) =>
  (error as RawGitHubError | null)?.response?.headers ?? {};

// Un 403 también puede ser falta de permisos: solo es límite si GitHub lo señala
export function isRateLimit(error: unknown): boolean {
  const status = statusOf(error);
  if (status === 429) return true;
  if (status !== 403) return false;

  const headers = headersOf(error);
  const message = (error as RawGitHubError).response?.data?.message ?? "";
  return (
    headers["x-ratelimit-remaining"] === "0" ||
    headers["retry-after"] !== undefined ||
    /rate limit/i.test(message)
  );
}

function rateLimitMessage(error: unknown): string {
  const headers = headersOf(error);
  const base = "Se alcanzó el límite de pedidos de GitHub.";
  const seconds = Number(headers["retry-after"]);
  if (seconds > 0) return `${base} Vuelve a intentar en ${seconds} segundos.`;

  const reset = Number(headers["x-ratelimit-reset"]);
  if (reset > 0) {
    return `${base} Vuelve a intentar después de ${new Date(reset * 1000).toISOString()}.`;
  }
  return `${base} Espera unos minutos antes de volver a intentar.`;
}

// Motivo que dio GitHub para rechazar los datos (422)
export function rejectionReason(error: unknown): string {
  const data = (error as RawGitHubError | null)?.response?.data;
  const reasons = (data?.errors ?? []).map((e) => e.message).filter(Boolean);
  return reasons.join("; ") || data?.message || "datos inválidos";
}

export function toToolError(error: unknown, repo?: string): ToolError {
  if (error instanceof ToolError) return error;
  if (isRateLimit(error)) return new GitHubAPIError("RATE_LIMITED", rateLimitMessage(error));

  const status = statusOf(error);
  if (status === undefined) {
    return new ToolError(
      "INTERNAL_ERROR",
      "Error interno del servidor MCP. Reintentar no lo resuelve.",
    );
  }

  // Si no hubo respuesta, Octokit informa un 500 sin el campo response
  if (status === 500 && (error as RawGitHubError).response === undefined) {
    return new NetworkError(
      "No se pudo conectar con GitHub. Revisa la conexión. Si era una operación de escritura, verifica si se hizo antes de repetirla.",
    );
  }

  switch (status) {
    case 401:
      return new AuthenticationError(
        "UNAUTHORIZED",
        "El token de GitHub es inválido o venció. Hay que actualizar GITHUB_TOKEN; reintentar no lo resuelve.",
      );
    case 403:
      return new AuthenticationError(
        "FORBIDDEN",
        "El token no tiene permisos para esta operación. Revisa sus scopes; reintentar no lo resuelve.",
      );
    case 404:
      return new GitHubAPIError(
        "NOT_FOUND",
        repo
          ? `El repositorio ${repo} no fue encontrado. Verifica el nombre e intenta de nuevo`
          : "GitHub no encontró el recurso, o el token no tiene acceso.",
      );
    case 410:
      return new GitHubAPIError("ISSUES_DISABLED", "El repositorio tiene los issues deshabilitados.");
    case 422:
      return new GitHubAPIError("GITHUB_REJECTED", `GitHub rechazó los datos: ${rejectionReason(error)}`);
    default:
      return new GitHubAPIError(
        "GITHUB_UNAVAILABLE",
        `GitHub respondió con un error (${status}). Si era una operación de escritura, verifica si se hizo antes de repetirla.`,
      );
  }
}

export const toFailure = (error: ToolError): Failure => ({
  ok: false,
  error: { code: error.code, message: error.message },
});
