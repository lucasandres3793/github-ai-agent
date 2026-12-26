import type { Octokit } from "@octokit/rest";
import { vi } from "vitest";
import { createOperations, type GitHubOperations } from "../src/github/operations.js";
import { findTool, runTool } from "../src/tools/index.js";

// Imita solo lo que el código lee de un error de Octokit
export const githubError = (status: number, message = "", headers: Record<string, string> = {}) =>
  Object.assign(new Error(message), { status, response: { headers, data: { message } } });

// Así informa Octokit que no hubo respuesta: un 500 sin el campo response
export const connectionError = () => Object.assign(new Error("fetch failed"), { status: 500 });

// ---------- Para las operaciones: un Octokit falso ----------

type FakeOctokit = Record<string, Record<string, ReturnType<typeof vi.fn>>>;

export const operationsWith = (rest: FakeOctokit) =>
  createOperations({ rest } as unknown as Octokit);

// ---------- Para las tools: un GitHub falso donde todo sale bien ----------

export const repository = {
  full_name: "octocat/hello-world",
  html_url: "https://github.com/octocat/hello-world",
  private: false,
  description: null,
  owner: { login: "octocat" },
  has_issues: true,
  archived: false,
  can_push: true,
  default_branch: "main",
};

export const issue = {
  number: 7,
  title: "Bug en el login",
  state: "open",
  html_url: "https://github.com/octocat/hello-world/issues/7",
};

const commit = { path: "a.md", branch: "main", commit_sha: "nuevo", html_url: "https://commit" };

const mock = <K extends keyof GitHubOperations>(value: Awaited<ReturnType<GitHubOperations[K]>>) =>
  vi.fn<GitHubOperations[K]>().mockResolvedValue(value as never);

export const fakeGitHub = () => ({
  getAuthenticatedLogin: mock<"getAuthenticatedLogin">("octocat"),
  getRepository: mock<"getRepository">(repository),
  createRepository: mock<"createRepository">(repository),
  listRepositories: mock<"listRepositories">([repository]),
  createIssue: mock<"createIssue">(issue),
  listOpenIssues: mock<"listOpenIssues">([{ ...issue, author: "octocat", labels: [], body: null }]),
  getIssue: mock<"getIssue">({ ...issue, is_pull_request: false }),
  closeIssue: mock<"closeIssue">({ ...issue, state: "closed" }),
  getFile: mock<"getFile">({ path: "a.md", content: "hola", html_url: null }),
  getPathStatus: mock<"getPathStatus">("free"),
  getBranchHead: mock<"getBranchHead">("base"),
  createCommit: mock<"createCommit">(commit),
  createFirstCommit: mock<"createFirstCommit">(commit),
  createBranch: mock<"createBranch">({ branch: "fix", from: "main", commit_sha: "base" }),
  createPullRequest: mock<"createPullRequest">({ ...issue, head: "fix", base: "main" }),
});

export type FakeGitHub = ReturnType<typeof fakeGitHub>;

export function call(name: string, github: FakeGitHub, args: unknown) {
  const tool = findTool(name);
  if (!tool) throw new Error(`La tool ${name} no existe`);
  return runTool(tool, github, args);
}
