import { describe, expect, it } from "vitest";
import {
  CreateBranchInput,
  CreateCommitInput,
  CreateIssueInput,
  CreateRepositoryInput,
  ListIssuesInput,
  ListRepositoriesInput,
} from "../src/schemas/index.js";
import { tools } from "../src/tools/index.js";

const ref = { owner: "octocat", repo: "hello-world" };
const commit = { ...ref, path: "docs/guia.md", content: "# Guía", message: "docs: agrega guía" };

describe("schemas: inputs válidos", () => {
  it("completa los valores por defecto", () => {
    expect(CreateRepositoryInput.parse({ name: "mi-proyecto" })).toEqual({ name: "mi-proyecto", private: false });
    expect(ListRepositoriesInput.parse({})).toEqual({ type: "all", sort: "updated", per_page: 30 });
    expect(ListIssuesInput.parse(ref)).toEqual({ ...ref, limit: 30 });
  });

  it("por defecto un commit crea, no modifica", () => {
    expect(CreateCommitInput.parse(commit).mode).toBe("create");
  });

  it("recorta los espacios del título", () => {
    expect(CreateIssueInput.parse({ ...ref, title: "  Bug  " }).title).toBe("Bug");
  });

  it.each(["main", "fix/login", "v1.2"])("acepta la rama %s", (branch) => {
    expect(CreateBranchInput.safeParse({ ...ref, branch }).success).toBe(true);
  });
});

// Se afirma sobre el código y el campo, no sobre el texto: así se puede mejorar un mensaje sin romper el test
describe("schemas: inputs inválidos", () => {
  it.each([
    ["nombre de menos de 3 caracteres", { name: "ab" }, "too_small"],
    ["nombre de más de 100 caracteres", { name: "a".repeat(101) }, "too_big"],
    ["nombre con espacios", { name: "mi proyecto" }, "invalid_format"],
    ["nombre terminado en .git", { name: "proyecto.git" }, "custom"],
    ["nombre ausente", {}, "invalid_type"],
  ])("create_repository rechaza: %s", (_caso, input, code) => {
    const result = CreateRepositoryInput.safeParse(input);
    expect(result.error?.issues).toEqual([expect.objectContaining({ code, path: ["name"] })]);
  });

  it.each([
    ["falta repo", { owner: "octocat", title: "Bug" }, "invalid_type", ["repo"]],
    ["owner con el repo pegado", { ...ref, owner: "octocat/hello", title: "Bug" }, "invalid_format", ["owner"]],
    ["título solo con espacios", { ...ref, title: "    " }, "too_small", ["title"]],
    ["campo que no existe", { ...ref, title: "Bug", prioridad: 1 }, "unrecognized_keys", []],
  ])("create_issue rechaza: %s", (_caso, input, code, path) => {
    const result = CreateIssueInput.safeParse(input);
    expect(result.error?.issues).toEqual([expect.objectContaining({ code, path })]);
  });

  it.each(["/etc/passwd", "../afuera.md", "docs//a.md", ".git/config", ".github/workflows/x.yml", "a\\b.md", ""])(
    "create_commit rechaza la ruta %j",
    (path) => {
      const result = CreateCommitInput.safeParse({ ...commit, path });
      expect(result.error?.issues[0]?.path).toEqual(["path"]);
    },
  );

  it.each(["con espacio", "a..b", "/inicio", "fin/", "x.lock", "refs/heads/x"])(
    "create_branch rechaza la rama %j",
    (branch) => {
      expect(CreateBranchInput.safeParse({ ...ref, branch }).success).toBe(false);
    },
  );
});

describe("catálogo que ve el modelo", () => {
  it("expone las tools pedidas, sin nombres repetidos", () => {
    const names = tools.map((tool) => tool.definition.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual(
      expect.arrayContaining(["create_repository", "create_issue", "list_repositories", "create_commit", "list_issues"]),
    );
  });

  it.each(tools.map((tool) => [tool.definition.name, tool.definition] as const))(
    "%s describe todos sus parámetros",
    (_name, { inputSchema }) => {
      for (const property of Object.values(inputSchema.properties ?? {})) {
        expect(property).toHaveProperty("description");
      }
    },
  );
});
