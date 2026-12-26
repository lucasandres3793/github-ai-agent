const LEVELS = ["debug", "info", "warn", "error"] as const;
type Level = (typeof LEVELS)[number];

const MAX_LENGTH = 80;
const TOKENS = /\b(?:gh[opsur]_|github_pat_)\w+/g;

// Tapa tokens y recorta textos largos, para no volcar archivos enteros en el log
export function sanitize(data: unknown): string {
  const text = JSON.stringify(data, (_key, value) => {
    if (typeof value !== "string") return value;
    const safe = value.replace(TOKENS, "[token oculto]");
    return safe.length > MAX_LENGTH
      ? `${safe.slice(0, MAX_LENGTH)}... (${value.length} caracteres)`
      : safe;
  });
  return text ?? "";
}

// Siempre por stderr: stdout es el canal del protocolo MCP
export function log(level: Level, message: string, data?: unknown): void {
  const configured = LEVELS.indexOf(process.env.LOG_LEVEL as Level);
  const minimum = configured === -1 ? LEVELS.indexOf("info") : configured;
  if (LEVELS.indexOf(level) < minimum) return;

  const detail = data === undefined ? "" : ` ${sanitize(data)}`;
  const text = `${message}${detail}`.replace(TOKENS, "[token oculto]");
  console.error(`${new Date().toISOString()} [${level}] ${text}`);
}
