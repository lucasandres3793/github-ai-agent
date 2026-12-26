import { CreateBranchInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requireBranchHead, requirePushAccess } from "./preflight.js";

export const createBranch = defineTool({
  name: "create_branch",
  description:
    "Crea una rama nueva a partir de otra. Usarla antes de create_commit cuando el usuario quiere proponer un cambio sin tocar la rama principal.",
  schema: CreateBranchInput,
  run: async (github, input) => {
    const { owner, repo, branch } = input;
    const repository = await requirePushAccess(github, input);
    const from = input.from ?? repository.default_branch;
    const sha = await requireBranchHead(github, { owner, repo, branch: from });
    return github.createBranch({ owner, repo, branch, from, sha });
  },
});
