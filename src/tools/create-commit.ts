import { GitHubAPIError } from "../errors/index.js";
import { CreateCommitInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requirePushAccess } from "./preflight.js";

export const createCommit = defineTool({
  name: "create_commit",
  description:
    "Hace un commit que agrega o modifica UN archivo de texto en un repositorio de GitHub. " +
    "Para agregar, usar mode create: si la ruta ya está ocupada, no la pisa. " +
    "Para modificar, leer antes el archivo con get_file y usar mode update con el contenido completo. " +
    "Si el usuario no indicó qué tiene que decir el archivo, preguntárselo antes de llamar a esta tool: no inventarlo.",
  schema: CreateCommitInput,
  destructive: true,
  run: async (github, { mode, ...input }) => {
    const { owner, repo, path } = input;
    const repository = await requirePushAccess(github, input);
    const branch = input.branch ?? repository.default_branch;
    const missing = new GitHubAPIError(
      "NOT_FOUND",
      `El archivo "${path}" no existe en ${repo}. Para crearlo, usa mode create.`,
    );

    // 1. Ref: a qué commit apunta la rama
    const base_commit_sha = await github.getBranchHead({ owner, repo, branch });

    if (base_commit_sha === null) {
      if (mode === "update") throw missing;
      if (branch !== repository.default_branch) {
        throw new GitHubAPIError("NOT_FOUND", `La rama "${branch}" no existe: ${repo} está vacío.`);
      }
      return github.createFirstCommit({ ...input, branch });
    }

    // Se revisa sobre el mismo commit del que parte el cambio
    const status = await github.getPathStatus({ owner, repo, path, ref: base_commit_sha });
    if (status === "blocked") {
      throw new GitHubAPIError("ALREADY_EXISTS", `No se puede escribir en "${path}": choca con una carpeta o un archivo de ${repo}.`);
    }
    if (mode === "create" && status === "file") {
      throw new GitHubAPIError(
        "ALREADY_EXISTS",
        `El archivo "${path}" ya existe en ${repo} y no se modificó. Usa mode update solo si el usuario quiere modificarlo.`,
      );
    }
    if (mode === "update" && status === "free") throw missing;

    // Pasos 2 a 6
    return github.createCommit({ ...input, branch, base_commit_sha });
  },
});
