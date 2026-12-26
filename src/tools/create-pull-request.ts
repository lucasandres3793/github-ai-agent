import { ValidationError } from "../errors/index.js";
import { CreatePullRequestInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requireBranchHead, requirePushAccess } from "./preflight.js";

export const createPullRequest = defineTool({
  name: "create_pull_request",
  description:
    "Abre un pull request entre dos ramas del mismo repositorio. La rama head tiene que existir y tener al menos un commit que base no tenga. No fusiona los cambios: solo los propone.",
  schema: CreatePullRequestInput,
  run: async (github, input) => {
    const { owner, repo, head } = input;
    const repository = await requirePushAccess(github, input);
    const base = input.base ?? repository.default_branch;
    if (head === base) throw new ValidationError(`head y base son la misma rama ("${base}").`);

    await requireBranchHead(github, { owner, repo, branch: head });
    await requireBranchHead(github, { owner, repo, branch: base });
    return github.createPullRequest({ ...input, base });
  },
});
