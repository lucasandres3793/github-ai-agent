import { describe, expect, it, vi } from "vitest";
import { githubError, issue, operationsWith, repository } from "./helpers.js";

const ref = { owner: "octocat", repo: "hello-world" };
const change = {
  ...ref,
  branch: "main",
  path: "docs/guia.md",
  content: "# Guía",
  message: "docs: agrega guía",
  base_commit_sha: "base",
};

const gitApi = () => ({
  getCommit: vi.fn().mockResolvedValue({ data: { tree: { sha: "tree-base" } } }),
  createBlob: vi.fn().mockResolvedValue({ data: { sha: "blob" } }),
  createTree: vi.fn().mockResolvedValue({ data: { sha: "tree-nuevo" } }),
  createCommit: vi.fn().mockResolvedValue({ data: { sha: "commit-nuevo", html_url: "https://commit" } }),
  updateRef: vi.fn().mockResolvedValue({}),
});

describe("DTOs", () => {
  it("devuelve solo los campos que necesita el agente", async () => {
    const raw = { ...repository, id: 1, node_id: "x", owner: { login: "octocat", id: 2 } };
    const listForAuthenticatedUser = vi.fn().mockResolvedValue({ data: [raw] });
    const github = operationsWith({ repos: { listForAuthenticatedUser } });

    const [repo] = await github.listRepositories({ type: "all", sort: "updated", per_page: 1 });
    expect(repo).toEqual({
      full_name: "octocat/hello-world",
      html_url: "https://github.com/octocat/hello-world",
      private: false,
      description: null,
      owner: { login: "octocat" },
    });
  });
});

describe("issues", () => {
  const raw = { ...issue, user: { login: "octocat" }, labels: [{ name: "bug" }, "urgente"], body: null };

  it("deja afuera los pull requests, que GitHub mezcla con los issues", async () => {
    const listForRepo = vi.fn().mockResolvedValue({ data: [{ ...raw, number: 1, pull_request: {} }, raw] });
    const issues = await operationsWith({ issues: { listForRepo } }).listOpenIssues({ ...ref, limit: 30 });
    expect(issues).toEqual([{ ...issue, author: "octocat", labels: ["bug", "urgente"], body: null }]);
    expect(listForRepo).toHaveBeenCalledWith(expect.objectContaining({ state: "open" }));
  });

  it("respeta el límite y recorta los textos largos", async () => {
    const long = { ...raw, body: "x".repeat(5000) };
    const listForRepo = vi.fn().mockResolvedValue({ data: [long, long, long] });
    const issues = await operationsWith({ issues: { listForRepo } }).listOpenIssues({ ...ref, limit: 2 });
    expect(issues).toHaveLength(2);
    expect(issues[0]?.body?.length).toBeLessThan(1100);
  });

  it("nombra el issue que no existe", async () => {
    const get = vi.fn().mockRejectedValue(githubError(404));
    await expect(operationsWith({ issues: { get } }).getIssue({ ...ref, issue_number: 99 })).rejects.toMatchObject({
      code: "NOT_FOUND",
      message: "El issue #99 no existe en hello-world.",
    });
  });
});

describe("createCommit", () => {
  it("encadena los pasos: cada uno usa el SHA de otro anterior", async () => {
    const git = gitApi();
    const result = await operationsWith({ git }).createCommit(change);

    expect(git.createTree).toHaveBeenCalledWith(
      expect.objectContaining({
        base_tree: "tree-base",
        tree: [{ path: "docs/guia.md", mode: "100644", type: "blob", sha: "blob" }],
      }),
    );
    expect(git.createCommit).toHaveBeenCalledWith(
      expect.objectContaining({ tree: "tree-nuevo", parents: ["base"] }),
    );
    expect(git.updateRef).toHaveBeenCalledWith(
      expect.objectContaining({ ref: "heads/main", sha: "commit-nuevo", force: false }),
    );
    expect(result.commit_sha).toBe("commit-nuevo");
  });

  it("si un paso falla, no mueve la rama", async () => {
    const git = gitApi();
    git.createCommit.mockRejectedValue(githubError(500));
    await expect(operationsWith({ git }).createCommit(change)).rejects.toMatchObject({ status: 500 });
    expect(git.updateRef).not.toHaveBeenCalled();
  });

  it("avisa si otra persona actualizó la rama en el medio", async () => {
    const git = gitApi();
    git.updateRef.mockRejectedValue(githubError(422, "Update is not a fast forward"));
    await expect(operationsWith({ git }).createCommit(change)).rejects.toMatchObject({ code: "BRANCH_CONFLICT" });
  });
});

describe("getBranchHead", () => {
  it("devuelve null si el repositorio está vacío", async () => {
    const getRef = vi.fn().mockRejectedValue(githubError(409));
    await expect(operationsWith({ git: { getRef } }).getBranchHead({ ...ref, branch: "main" })).resolves.toBeNull();
  });

  it("nombra la rama que no existe", async () => {
    const getRef = vi.fn().mockRejectedValue(githubError(404));
    await expect(operationsWith({ git: { getRef } }).getBranchHead({ ...ref, branch: "nada" })).rejects.toThrow(
      'La rama "nada" no existe',
    );
  });
});

describe("getPathStatus", () => {
  const folder = { data: [] };
  const file = { data: { type: "file" } };
  const missing = githubError(404);

  it.each([
    ["libre", [folder, missing], "free"],
    ["ocupada por un archivo", [folder, file], "file"],
    ["ocupada por una carpeta", [folder, folder], "blocked"],
    ["dentro de algo que es un archivo", [file], "blocked"],
  ])("ruta %s", async (_caso, responses, expected) => {
    const getContent = vi.fn();
    for (const r of responses) {
      if (r instanceof Error) getContent.mockRejectedValueOnce(r);
      else getContent.mockResolvedValueOnce(r);
    }
    const github = operationsWith({ repos: { getContent } });
    await expect(github.getPathStatus({ ...ref, path: "docs/guia.md", ref: "base" })).resolves.toBe(expected);
  });
});

describe("getFile", () => {
  const read = (data: unknown) => {
    const getContent = vi.fn().mockResolvedValue({ data });
    return operationsWith({ repos: { getContent } }).getFile({ ...ref, path: "a.md", ref: "base" });
  };
  const base64 = (text: string) => Buffer.from(text).toString("base64");

  it("decodifica el texto, con acentos incluidos", async () => {
    const file = await read({ type: "file", encoding: "base64", content: base64("ñandú"), html_url: null });
    expect(file.content).toBe("ñandú");
  });

  it.each([
    ["una carpeta", []],
    ["un binario", { type: "file", encoding: "base64", content: base64("a\0b") }],
    ["un archivo demasiado grande", { type: "file", encoding: "none", content: "" }],
  ])("rechaza %s", async (_caso, data) => {
    await expect(read(data)).rejects.toMatchObject({ code: "GITHUB_REJECTED" });
  });
});

describe("createPullRequest", () => {
  it.each([
    ["No commits between main and fix", "GITHUB_REJECTED", "no tiene cambios"],
    ["A pull request already exists for octocat:fix.", "ALREADY_EXISTS", "Ya hay un pull request"],
  ])("traduce el rechazo: %s", async (reason, code, message) => {
    const create = vi.fn().mockRejectedValue(githubError(422, reason));
    const pull = operationsWith({ pulls: { create } }).createPullRequest({
      ...ref,
      title: "Arregla el login",
      head: "fix",
      base: "main",
    });
    await expect(pull).rejects.toMatchObject({ code, message: expect.stringContaining(message) });
  });
});
