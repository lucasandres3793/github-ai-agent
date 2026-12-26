import { beforeEach, describe, expect, it, vi } from "vitest";
import { log } from "../src/utils/logging.js";
import { call, connectionError, type FakeGitHub, fakeGitHub, githubError, issue, repository } from "./helpers.js";

vi.mock("../src/utils/logging.js");

const ref = { owner: "octocat", repo: "hello-world" };
const commit = { ...ref, path: "a.md", content: "hola", message: "docs: agrega a" };
const failsWith = (code: string) => ({ ok: false, error: { code, message: expect.any(String) } });

let github: FakeGitHub;
beforeEach(() => {
  github = fakeGitHub();
});

describe("comportamiento común", () => {
  it("con un input inválido, GitHub no recibe ninguna llamada", async () => {
    expect(await call("create_issue", github, { ...ref, title: "ab" })).toEqual(failsWith("VALIDATION_ERROR"));
    for (const operation of Object.values(github)) expect(operation).not.toHaveBeenCalled();
  });

  it.each([
    ["repositorio inexistente", githubError(404), "NOT_FOUND"],
    ["credenciales inválidas", githubError(401), "UNAUTHORIZED"],
    ["rate limit", githubError(403, "", { "x-ratelimit-remaining": "0" }), "RATE_LIMITED"],
    ["sin conexión", connectionError(), "NETWORK_ERROR"],
  ])("%s: corta antes de escribir", async (_caso, error, code) => {
    github.getRepository.mockRejectedValue(error);
    expect(await call("create_issue", github, { ...ref, title: "Bug" })).toEqual(failsWith(code));
    expect(github.createIssue).not.toHaveBeenCalled();
  });

  it("registra un bug interno sin mostrárselo al agente", async () => {
    github.createIssue.mockRejectedValue(new TypeError("detalle interno"));
    const result = await call("create_issue", github, { ...ref, title: "Bug" });
    expect(result).toEqual(failsWith("INTERNAL_ERROR"));
    expect(JSON.stringify(result)).not.toContain("detalle interno");
    expect(log).toHaveBeenCalledWith("error", expect.stringContaining("detalle interno"));
  });
});

describe("create_repository", () => {
  it("crea si el nombre está libre", async () => {
    github.getRepository.mockRejectedValue(githubError(404));
    expect(await call("create_repository", github, { name: "nuevo" })).toMatchObject({ ok: true });
    expect(github.createRepository).toHaveBeenCalledWith({ name: "nuevo", private: false });
  });

  it("no crea si ya existe", async () => {
    expect(await call("create_repository", github, { name: "hello-world" })).toEqual(failsWith("ALREADY_EXISTS"));
    expect(github.createRepository).not.toHaveBeenCalled();
  });
});

describe("list_issues", () => {
  it("devuelve los issues abiertos", async () => {
    expect(await call("list_issues", github, ref)).toMatchObject({ ok: true, data: [{ number: 7 }] });
  });

  it("avisa si el repositorio los tiene deshabilitados", async () => {
    github.getRepository.mockResolvedValue({ ...repository, has_issues: false });
    expect(await call("list_issues", github, ref)).toEqual(failsWith("ISSUES_DISABLED"));
  });
});

describe("create_commit", () => {
  it("crea en la rama por defecto, partiendo de su último commit", async () => {
    expect(await call("create_commit", github, commit)).toMatchObject({ ok: true });
    expect(github.createCommit).toHaveBeenCalledWith({ ...commit, branch: "main", base_commit_sha: "base" });
  });

  it("en mode create, no pisa un archivo que ya existe", async () => {
    github.getPathStatus.mockResolvedValue("file");
    expect(await call("create_commit", github, commit)).toEqual(failsWith("ALREADY_EXISTS"));
    expect(github.createCommit).not.toHaveBeenCalled();
  });

  it("en mode update, modifica un archivo que existe", async () => {
    github.getPathStatus.mockResolvedValue("file");
    expect(await call("create_commit", github, { ...commit, mode: "update" })).toMatchObject({ ok: true });
    expect(github.createCommit).toHaveBeenCalledOnce();
  });

  it("en mode update, avisa si el archivo no existe", async () => {
    expect(await call("create_commit", github, { ...commit, mode: "update" })).toEqual(failsWith("NOT_FOUND"));
    expect(github.createCommit).not.toHaveBeenCalled();
  });

  it("en un repositorio vacío usa el camino del primer commit", async () => {
    github.getBranchHead.mockResolvedValue(null);
    expect(await call("create_commit", github, commit)).toMatchObject({ ok: true });
    expect(github.createFirstCommit).toHaveBeenCalledOnce();
    expect(github.createCommit).not.toHaveBeenCalled();
  });

  it.each([
    ["sin permiso de escritura", { can_push: false }],
    ["en un repositorio archivado", { archived: true }],
  ])("%s: no intenta escribir", async (_caso, change) => {
    github.getRepository.mockResolvedValue({ ...repository, ...change });
    expect(await call("create_commit", github, commit)).toEqual(failsWith("FORBIDDEN"));
    expect(github.createCommit).not.toHaveBeenCalled();
  });
});

describe("create_branch", () => {
  it("parte de la rama por defecto si no se indica otra", async () => {
    await call("create_branch", github, { ...ref, branch: "fix" });
    expect(github.createBranch).toHaveBeenCalledWith({ ...ref, branch: "fix", from: "main", sha: "base" });
  });

  it("en un repositorio vacío, pide un primer commit", async () => {
    github.getBranchHead.mockResolvedValue(null);
    expect(await call("create_branch", github, { ...ref, branch: "fix" })).toEqual(failsWith("GITHUB_REJECTED"));
    expect(github.createBranch).not.toHaveBeenCalled();
  });
});

describe("create_pull_request", () => {
  const pull = { ...ref, title: "Arregla el login", head: "fix" };

  it("apunta a la rama por defecto si no se indica otra", async () => {
    await call("create_pull_request", github, pull);
    expect(github.createPullRequest).toHaveBeenCalledWith({ ...pull, base: "main" });
  });

  it("rechaza un pull request de una rama hacia sí misma", async () => {
    expect(await call("create_pull_request", github, { ...pull, head: "main" })).toEqual(failsWith("VALIDATION_ERROR"));
    expect(github.createPullRequest).not.toHaveBeenCalled();
  });
});

describe("close_issue", () => {
  const input = { ...ref, issue_number: 7 };

  it("cierra un issue abierto", async () => {
    expect(await call("close_issue", github, input)).toMatchObject({ data: { state: "closed", already_closed: false } });
    expect(github.closeIssue).toHaveBeenCalledWith({ ...input, reason: "completed" });
  });

  it("si ya estaba cerrado, no vuelve a escribir", async () => {
    github.getIssue.mockResolvedValue({ ...issue, state: "closed", is_pull_request: false });
    expect(await call("close_issue", github, input)).toMatchObject({ ok: true, data: { already_closed: true } });
    expect(github.closeIssue).not.toHaveBeenCalled();
  });

  it("no cierra un pull request por error", async () => {
    github.getIssue.mockResolvedValue({ ...issue, is_pull_request: true });
    expect(await call("close_issue", github, input)).toEqual(failsWith("GITHUB_REJECTED"));
    expect(github.closeIssue).not.toHaveBeenCalled();
  });
});

describe("get_file", () => {
  it("lee de la rama pedida", async () => {
    github.getBranchHead.mockResolvedValue("sha-de-fix");
    await call("get_file", github, { ...ref, path: "a.md", branch: "fix" });
    expect(github.getFile).toHaveBeenCalledWith({ ...ref, path: "a.md", ref: "sha-de-fix" });
  });
});
