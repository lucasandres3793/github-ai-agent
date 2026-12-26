import { AuthenticationError, GitHubAPIError } from "../errors/index.js";
import type { GitHubOperations } from "../github/operations.js";
import type { RepoDetails } from "../types.js";

type RepoRef = { owner: string; repo: string };

// Preguntar antes de escribir: evita llamadas que van a fallar y da un motivo claro

async function getActiveRepository(github: GitHubOperations, ref: RepoRef): Promise<RepoDetails> {
  const repository = await github.getRepository(ref);
  if (repository.archived) {
    throw new GitHubAPIError("FORBIDDEN", `El repositorio ${ref.repo} está archivado y no acepta cambios.`);
  }
  return repository;
}

export async function requirePushAccess(github: GitHubOperations, ref: RepoRef): Promise<RepoDetails> {
  const repository = await getActiveRepository(github, ref);
  if (!repository.can_push) {
    throw new AuthenticationError("FORBIDDEN", `La cuenta no tiene permiso de escritura en ${ref.repo}.`);
  }
  return repository;
}

export async function requireIssues(github: GitHubOperations, ref: RepoRef): Promise<RepoDetails> {
  const repository = await getActiveRepository(github, ref);
  if (!repository.has_issues) {
    throw new GitHubAPIError("ISSUES_DISABLED", `El repositorio ${ref.repo} tiene los issues deshabilitados.`);
  }
  return repository;
}

export async function requireBranchHead(
  github: GitHubOperations,
  ref: RepoRef & { branch: string },
): Promise<string> {
  const sha = await github.getBranchHead(ref);
  if (sha === null) {
    throw new GitHubAPIError(
      "GITHUB_REJECTED",
      `El repositorio ${ref.repo} está vacío. Hace falta un primer commit.`,
    );
  }
  return sha;
}
