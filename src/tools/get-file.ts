import { GetFileInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requireBranchHead } from "./preflight.js";

export const getFile = defineTool({
  name: "get_file",
  description:
    "Lee el contenido de un archivo de texto de un repositorio. Usarla siempre antes de modificar un archivo con create_commit, para no perder lo que ya tiene.",
  schema: GetFileInput,
  readOnly: true,
  run: async (github, { owner, repo, path, branch }) => {
    const repository = await github.getRepository({ owner, repo });
    const ref = await requireBranchHead(github, {
      owner,
      repo,
      branch: branch ?? repository.default_branch,
    });
    return github.getFile({ owner, repo, path, ref });
  },
});
