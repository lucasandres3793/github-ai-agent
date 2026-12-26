import { CreateIssueInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requireIssues } from "./preflight.js";

export const createIssue = defineTool({
  name: "create_issue",
  description:
    "Abre un issue en un repositorio existente. No inventar owner ni repo: si no se conocen, obtenerlos con list_repositories. Cada llamada exitosa abre un issue nuevo, así que no repetirla si ya funcionó.",
  schema: CreateIssueInput,
  run: async (github, input) => {
    await requireIssues(github, input);
    return github.createIssue(input);
  },
});
