import type { Tool as McpTool } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { ValidationError } from "../errors/index.js";
import type { GitHubOperations } from "../github/operations.js";

type ToolSpec<S extends z.ZodType> = {
  name: string;
  description: string; // Lo que lee el modelo para decidir cuándo usarla
  schema: S;
  readOnly?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
  run: (github: GitHubOperations, input: z.output<S>) => Promise<unknown>;
};

export type ToolEntry = {
  definition: McpTool;
  execute: (github: GitHubOperations, args: unknown) => Promise<unknown>;
};

// Une el contrato con la acción: del mismo schema salen la validación,
// los tipos de TypeScript y el JSON Schema que ve el modelo.
export function defineTool<S extends z.ZodType>(spec: ToolSpec<S>): ToolEntry {
  return {
    definition: {
      name: spec.name,
      description: spec.description,
      inputSchema: z.toJSONSchema(spec.schema, { io: "input" }) as McpTool["inputSchema"],
      annotations: {
        readOnlyHint: spec.readOnly ?? false,
        destructiveHint: spec.destructive ?? false,
        idempotentHint: spec.idempotent ?? spec.readOnly ?? false,
      },
    },
    execute: async (github, args) => {
      const parsed = spec.schema.safeParse(args);
      if (!parsed.success) throw ValidationError.fromZod(parsed.error);
      return spec.run(github, parsed.data);
    },
  };
}
