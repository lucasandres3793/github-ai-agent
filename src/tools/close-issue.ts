import { GitHubAPIError } from "../errors/index.js";
import { CloseIssueInput } from "../schemas/index.js";
import { defineTool } from "./define-tool.js";
import { requireIssues } from "./preflight.js";

export const closeIssue = defineTool({
  name: "close_issue",
  description:
    "Cierra un issue por su número. Usarla solo si el usuario lo pide. Si no se conoce el número, buscarlo con list_issues. Si ya estaba cerrado, lo informa sin cambiar nada.",
  schema: CloseIssueInput,
  idempotent: true,
  run: async (github, input) => {
    await requireIssues(github, input);

    const { is_pull_request, ...issue } = await github.getIssue(input);
    if (is_pull_request) {
      throw new GitHubAPIError(
        "GITHUB_REJECTED",
        `El #${input.issue_number} es un pull request, no un issue. No se modificó nada.`,
      );
    }
    if (issue.state === "closed") return { ...issue, already_closed: true };
    return { ...(await github.closeIssue(input)), already_closed: false };
  },
});
