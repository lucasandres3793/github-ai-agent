export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "BRANCH_CONFLICT"
  | "ISSUES_DISABLED"
  | "RATE_LIMITED"
  | "GITHUB_REJECTED"
  | "GITHUB_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "INTERNAL_ERROR";

// Toda tool responde con una de estas dos formas
export type Success = { ok: true; data: unknown };
export type Failure = { ok: false; error: { code: ErrorCode; message: string } };
export type ToolResult = Success | Failure;

// DTOs: solo lo que el agente necesita de cada respuesta de GitHub

export type RepoDTO = {
  full_name: string;
  html_url: string;
  private: boolean;
  description: string | null;
  owner: { login: string };
};

export type RepoDetails = RepoDTO & {
  has_issues: boolean;
  archived: boolean;
  can_push: boolean;
  default_branch: string;
};

export type IssueDTO = {
  number: number;
  title: string;
  state: string;
  html_url: string;
};

export type IssueSummaryDTO = IssueDTO & {
  author: string | null;
  labels: string[];
  body: string | null;
};

export type FileDTO = { path: string; content: string; html_url: string | null };

export type CommitDTO = {
  path: string;
  branch: string;
  commit_sha: string;
  html_url: string;
};

export type BranchDTO = { branch: string; from: string; commit_sha: string };

export type PullRequestDTO = IssueDTO & { head: string; base: string };
