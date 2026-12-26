import { GitHubAPIError, rejectionReason, statusOf } from "../errors/index.js";
import { CreateRepositoryInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";

const alreadyExists = (name: string) =>
  new GitHubAPIError(
    "ALREADY_EXISTS",
    `Ya existe un repositorio "${name}" en la cuenta. Elige otro nombre, o usa el existente.`,
  );

export const createRepository = defineTool({
  name: "create_repository",
  description:
    "Crea un repositorio nuevo en la cuenta de GitHub del token. Por defecto es PÚBLICO: si el usuario no aclaró la visibilidad, preguntarle antes.",
  schema: CreateRepositoryInput,
  run: async (github, input) => {
    const owner = await github.getAuthenticatedLogin();
    const existing = await github.getRepository({ owner, repo: input.name }).catch((error) => {
      // Acá un 404 es la buena noticia: el nombre está libre
      if (statusOf(error) === 404) return null;
      throw error;
    });
    // Si el repo fue renombrado, GitHub redirige y devuelve otro nombre: ese no cuenta
    if (existing?.full_name.toLowerCase() === `${owner}/${input.name}`.toLowerCase()) {
      throw alreadyExists(input.name);
    }

    try {
      return await github.createRepository(input);
    } catch (error) {
      // Pudo crearse entre la consulta y la llamada
      if (/already exists/i.test(rejectionReason(error))) throw alreadyExists(input.name);
      throw error;
    }
  },
});
