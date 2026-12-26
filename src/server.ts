import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import { AuthenticationError } from "./errors/index.js";
import { createClient } from "./github/client.js";
import { createOperations } from "./github/operations.js";
import { findTool, runTool, tools } from "./tools/index.js";
import { log } from "./utils/logging.js";

function readToken(): string {
  // Busca .env en la raíz del proyecto, sin importar desde dónde se lance el server.
  // quiet es obligatorio: sin eso, dotenv escribe en stdout y rompe el protocolo.
  dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new AuthenticationError("UNAUTHORIZED", "GITHUB_TOKEN no está configurado.");
  return token;
}

try {
  const github = createOperations(createClient(readToken()));

  // Se usa Server y no McpServer para validar con safeParse y responder con errores propios
  const server = new Server(
    { name: "github-ai-agent", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => tool.definition),
  }));

  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const tool = findTool(params.name);
    if (!tool) throw new McpError(ErrorCode.InvalidParams, `Tool desconocida: ${params.name}`);

    const result = await runTool(tool, github, params.arguments ?? {});
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      isError: !result.ok,
    };
  });

  await server.connect(new StdioServerTransport());
  log("info", `Servidor listo con ${tools.length} tools`);
} catch (error) {
  log("error", `No se pudo iniciar: ${(error as Error).message}`);
  process.exit(1);
}
