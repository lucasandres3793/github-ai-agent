import { ListRepositoriesInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";

export const listRepositories = defineTool({
  name: "list_repositories",
  description:
    "Lista los repositorios de la cuenta de GitHub del token. Usarla también para averiguar el owner y el nombre exactos antes de operar sobre un repositorio.",
  schema: ListRepositoriesInput,
  readOnly: true,
  run: (github, input) => github.listRepositories(input),
});
