import { toFailure, toToolError } from "../errors/index.js";
import type { GitHubOperations } from "../github/operations.js";
import type { ToolResult } from "../types.js";
import { log } from "../utils/logging.js";
import { closeIssue } from "./close-issue.js";
import { createBranch } from "./create-branch.js";
import { createCommit } from "./create-commit.js";
import { createIssue } from "./create-issue.js";
import { createPullRequest } from "./create-pull-request.js";
import { createRepository } from "./create-repository.js";
import type { ToolEntry } from "./define-tool.js";
import { getFile } from "./get-file.js";
import { listIssues } from "./list-issues.js";
import { listRepositories } from "./list-repositories.js";

// Para sumar una tool: se crea su archivo y se agrega acá
export const tools: ToolEntry[] = [
  createRepository,
  listRepositories,
  createIssue,
  listIssues,
  createCommit,
  getFile,
  createBranch,
  createPullRequest,
  closeIssue,
];

export const findTool = (name: string) => tools.find((tool) => tool.definition.name === name);

// Único punto donde un error se convierte en respuesta para el agente
export async function runTool(
  tool: ToolEntry,
  github: GitHubOperations,
  args: unknown,
): Promise<ToolResult> {
  const { name } = tool.definition;
  log("info", `Request recibida: ${name}`, args);
  try {
    const data = await tool.execute(github, args);
    log("info", `${name} -> ok`);
    return { ok: true, data };
  } catch (error) {
    const repo = (args as { repo?: unknown } | null)?.repo;
    const toolError = toToolError(error, typeof repo === "string" ? repo : undefined);
    log("warn", `${name} -> ${toolError.code}`);
    // Un error interno es un bug nuestro: el detalle va al log, no al agente
    if (toolError.code === "INTERNAL_ERROR") log("error", String((error as Error)?.stack ?? error));
    return toFailure(toolError);
  }
}
