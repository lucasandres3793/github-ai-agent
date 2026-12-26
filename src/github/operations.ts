import type { Octokit } from "@octokit/rest";
import { GitHubAPIError, rejectionReason, statusOf } from "../errors/index.js";
import type {
  BranchDTO,
  CommitDTO,
  FileDTO,
  IssueDTO,
  IssueSummaryDTO,
  PullRequestDTO,
  RepoDetails,
  RepoDTO,
} from "../types.js";

type RepoRef = { owner: string; repo: string };
type FileChange = RepoRef & { branch: string; path: string; content: string; message: string };

const MAX_BODY = 1000;

const toRepoDTO = (repo: RepoDTO): RepoDTO => ({
  full_name: repo.full_name,
  html_url: repo.html_url,
  private: repo.private,
  description: repo.description,
  owner: { login: repo.owner.login },
});

const toIssueDTO = (issue: IssueDTO): IssueDTO => ({
  number: issue.number,
  title: issue.title,
  state: issue.state,
  html_url: issue.html_url,
});

// Qué hay en una ruta: nada, un archivo, o algo que impide escribir ahí
export type PathStatus = "free" | "file" | "blocked";

// El cliente llega desde afuera: en producción es Octokit, en los tests uno falso
export function createOperations(octokit: Octokit) {
  return {
    // ---------- Repositorios ----------

    async getAuthenticatedLogin(): Promise<string> {
      const { data } = await octokit.rest.users.getAuthenticated();
      return data.login;
    },

    async getRepository({ owner, repo }: RepoRef): Promise<RepoDetails> {
      const { data } = await octokit.rest.repos.get({ owner, repo });
      return {
        ...toRepoDTO(data),
        has_issues: data.has_issues,
        archived: data.archived,
        can_push: data.permissions?.push ?? false,
        default_branch: data.default_branch,
      };
    },

    async createRepository(input: {
      name: string;
      description?: string;
      private: boolean;
    }): Promise<RepoDTO> {
      const { data } = await octokit.rest.repos.createForAuthenticatedUser(input);
      return toRepoDTO(data);
    },

    async listRepositories(input: {
      type: "all" | "public" | "private";
      sort: "created" | "updated" | "pushed" | "full_name";
      per_page: number;
    }): Promise<RepoDTO[]> {
      const { data } = await octokit.rest.repos.listForAuthenticatedUser(input);
      return data.map(toRepoDTO);
    },

    // ---------- Issues ----------

    async createIssue(
      input: RepoRef & { title: string; body?: string },
    ): Promise<IssueDTO> {
      const { data } = await octokit.rest.issues.create(input);
      return toIssueDTO(data);
    },

    async listOpenIssues({ owner, repo, limit }: RepoRef & { limit: number }): Promise<IssueSummaryDTO[]> {
      const { data } = await octokit.rest.issues.listForRepo({
        owner,
        repo,
        state: "open",
        per_page: 100,
      });
      return data
        .filter((issue) => !issue.pull_request) // Para GitHub, un pull request también es un issue
        .slice(0, limit)
        .map((issue) => ({
          ...toIssueDTO(issue),
          author: issue.user?.login ?? null,
          labels: issue.labels.map((l) => (typeof l === "string" ? l : (l.name ?? ""))),
          body:
            issue.body && issue.body.length > MAX_BODY
              ? `${issue.body.slice(0, MAX_BODY)}... (texto recortado)`
              : (issue.body ?? null),
        }));
    },

    async getIssue({ owner, repo, issue_number }: RepoRef & { issue_number: number }) {
      try {
        const { data } = await octokit.rest.issues.get({ owner, repo, issue_number });
        return { ...toIssueDTO(data), is_pull_request: Boolean(data.pull_request) };
      } catch (error) {
        if (statusOf(error) === 404) {
          throw new GitHubAPIError(
            "NOT_FOUND",
            `El issue #${issue_number} no existe en ${repo}.`,
          );
        }
        throw error;
      }
    },

    async closeIssue(
      input: RepoRef & { issue_number: number; reason: "completed" | "not_planned" },
    ): Promise<IssueDTO> {
      const { reason, ...issue } = input;
      const { data } = await octokit.rest.issues.update({
        ...issue,
        state: "closed",
        state_reason: reason,
      });
      return toIssueDTO(data);
    },

    // ---------- Archivos ----------

    async getFile({ owner, repo, path, ref }: RepoRef & { path: string; ref: string }): Promise<FileDTO> {
      let data: Awaited<ReturnType<typeof octokit.rest.repos.getContent>>["data"];
      try {
        ({ data } = await octokit.rest.repos.getContent({ owner, repo, path, ref }));
      } catch (error) {
        if (statusOf(error) === 404) {
          throw new GitHubAPIError("NOT_FOUND", `El archivo "${path}" no existe en ${repo}.`);
        }
        throw error;
      }

      if (Array.isArray(data) || data.type !== "file") {
        throw new GitHubAPIError("GITHUB_REJECTED", `"${path}" no es un archivo.`);
      }
      const content = Buffer.from(data.content, "base64").toString("utf-8");
      if (data.encoding !== "base64" || content.includes("\0")) {
        throw new GitHubAPIError("GITHUB_REJECTED", `"${path}" es binario o demasiado grande para leerlo.`);
      }
      return { path, content, html_url: data.html_url };
    },

    // Recorre la ruta carpeta por carpeta: "docs/guia.md" también choca si "docs" es un archivo
    async getPathStatus({ owner, repo, path, ref }: RepoRef & { path: string; ref: string }): Promise<PathStatus> {
      const parts = path.split("/");
      for (let i = 1; i <= parts.length; i++) {
        const partial = parts.slice(0, i).join("/");
        try {
          const { data } = await octokit.rest.repos.getContent({ owner, repo, ref, path: partial });
          const isFolder = Array.isArray(data);
          const isTarget = i === parts.length;
          if (isTarget) return !isFolder && data.type === "file" ? "file" : "blocked";
          if (!isFolder) return "blocked";
        } catch (error) {
          if (statusOf(error) === 404) return "free";
          throw error;
        }
      }
      return "free";
    },

    // ---------- Ramas, commits y pull requests ----------

    // A qué commit apunta la rama. Devuelve null si el repositorio está vacío
    async getBranchHead({ owner, repo, branch }: RepoRef & { branch: string }): Promise<string | null> {
      try {
        const { data } = await octokit.rest.git.getRef({ owner, repo, ref: `heads/${branch}` });
        return data.object.sha;
      } catch (error) {
        if (statusOf(error) === 409) return null;
        if (statusOf(error) === 404) {
          throw new GitHubAPIError("NOT_FOUND", `La rama "${branch}" no existe en ${repo}.`);
        }
        throw error;
      }
    },

    // Con getBranchHead (paso 1), completa los 6 pasos para crear un commit.
    // Cada paso usa el SHA que devolvió otro anterior.
    async createCommit(change: FileChange & { base_commit_sha: string }): Promise<CommitDTO> {
      const { owner, repo, branch, path, content, message, base_commit_sha } = change;

      // 2. Tree del commit actual
      const base = await octokit.rest.git.getCommit({ owner, repo, commit_sha: base_commit_sha });

      // 3. Blob con el contenido
      const blob = await octokit.rest.git.createBlob({ owner, repo, content, encoding: "utf-8" });

      // 4. Tree nuevo. Sin base_tree, el commit borraría el resto del proyecto
      const tree = await octokit.rest.git.createTree({
        owner,
        repo,
        base_tree: base.data.tree.sha,
        tree: [{ path, mode: "100644", type: "blob", sha: blob.data.sha }],
      });

      // 5. Commit. Sin parents, nacería sin historia
      const commit = await octokit.rest.git.createCommit({
        owner,
        repo,
        message,
        tree: tree.data.sha,
        parents: [base_commit_sha],
      });

      // 6. Mover la rama. Con force: false, GitHub rechaza si alguien la actualizó en el medio
      try {
        await octokit.rest.git.updateRef({
          owner,
          repo,
          ref: `heads/${branch}`,
          sha: commit.data.sha,
          force: false,
        });
      } catch (error) {
        if (statusOf(error) === 422 && /fast.?forward/i.test(rejectionReason(error))) {
          throw new GitHubAPIError(
            "BRANCH_CONFLICT",
            `La rama "${branch}" cambió durante el proceso y no se modificó nada. Vuelve a intentar.`,
          );
        }
        throw error;
      }

      return { path, branch, commit_sha: commit.data.sha, html_url: commit.data.html_url };
    },

    // Un repositorio vacío no tiene commit del que partir: el primer archivo va por contents
    async createFirstCommit(change: FileChange): Promise<CommitDTO> {
      const { owner, repo, branch, path, content, message } = change;
      const { data } = await octokit.rest.repos.createOrUpdateFileContents({
        owner,
        repo,
        path,
        message,
        content: Buffer.from(content, "utf-8").toString("base64"),
      });
      return {
        path,
        branch,
        commit_sha: data.commit.sha ?? "",
        html_url: data.commit.html_url ?? "",
      };
    },

    async createBranch(input: RepoRef & { branch: string; from: string; sha: string }): Promise<BranchDTO> {
      const { owner, repo, branch, from, sha } = input;
      try {
        await octokit.rest.git.createRef({ owner, repo, ref: `refs/heads/${branch}`, sha });
      } catch (error) {
        if (statusOf(error) === 422 && /already exists/i.test(rejectionReason(error))) {
          throw new GitHubAPIError("ALREADY_EXISTS", `La rama "${branch}" ya existe en ${repo}.`);
        }
        throw error;
      }
      return { branch, from, commit_sha: sha };
    },

    async createPullRequest(
      input: RepoRef & { title: string; body?: string; head: string; base: string },
    ): Promise<PullRequestDTO> {
      const { repo, head, base } = input;
      try {
        const { data } = await octokit.rest.pulls.create(input);
        return { ...toIssueDTO(data), head, base };
      } catch (error) {
        if (statusOf(error) !== 422) throw error;
        const reason = rejectionReason(error);
        if (/no commits between/i.test(reason)) {
          throw new GitHubAPIError(
            "GITHUB_REJECTED",
            `La rama "${head}" no tiene cambios respecto de "${base}". Hace falta al menos un commit antes de abrir el pull request.`,
          );
        }
        if (/already exists/i.test(reason)) {
          throw new GitHubAPIError(
            "ALREADY_EXISTS",
            `Ya hay un pull request abierto de "${head}" hacia "${base}" en ${repo}.`,
          );
        }
        throw error;
      }
    },
  };
}

export type GitHubOperations = ReturnType<typeof createOperations>;
