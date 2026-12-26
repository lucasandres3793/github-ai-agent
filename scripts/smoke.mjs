// Recorre el flujo completo contra GitHub real, usando el servidor compilado.
// Escribe: abre y cierra un issue, crea una rama con dos commits y abre un pull request.
// Uso: npm run smoke -- <owner> <repo>   (conviene un repositorio de prueba)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [owner, repo] = process.argv.slice(2);
if (!owner || !repo) {
  console.error("Uso: npm run smoke -- <owner> <repo>");
  process.exit(1);
}

const ref = { owner, repo };
const id = new Date().toISOString().slice(0, 19).replace(/\D/g, "");
const branch = `demo-${id}`;
const path = `demo/${id}.md`;

const transport = new StdioClientTransport({ command: "node", args: ["dist/server.js"], stderr: "pipe" });
let logs = "";
transport.stderr.on("data", (chunk) => {
  logs += chunk;
});

const client = new Client({ name: "smoke", version: "1.0.0" });
let total = 0;
let passed = 0;

async function check(title, name, args, expected = "OK") {
  const { content } = await client.callTool({ name, arguments: args });
  const result = JSON.parse(content[0].text);
  const code = result.ok ? "OK" : result.error.code;
  const ok = code === expected;
  total++;
  if (ok) passed++;

  console.log(`${ok ? "PASA " : "FALLA"} ${total}. ${title} (${name}) -> ${code}`);
  if (!result.ok) console.log(`         ${result.error.message}`);
  else if (result.data.html_url) console.log(`         ${result.data.html_url}`);
  return result.data;
}

try {
  await client.connect(transport);

  await check("Listar repositorios", "list_repositories", { per_page: 5 });
  const issue = await check("Abrir un issue", "create_issue", { ...ref, title: `Demo ${id}`, body: "Falta la guía" });
  await check("Listar issues abiertos", "list_issues", ref);
  await check("Crear una rama", "create_branch", { ...ref, branch });
  await check("Agregar un archivo", "create_commit", { ...ref, branch, path, content: "# Guía\n", message: "docs: agrega guía" });
  await check("No pisar un archivo que existe", "create_commit", { ...ref, branch, path, content: "otro", message: "docs: pisa" }, "ALREADY_EXISTS");
  const file = await check("Leer el archivo", "get_file", { ...ref, branch, path });
  await check("Modificarlo", "create_commit", { ...ref, branch, path, mode: "update", content: `${file?.content}Con acentos: ñandú\n`, message: "docs: completa guía" });
  await check("Abrir un pull request", "create_pull_request", { ...ref, title: `Demo ${id}`, head: branch });
  await check("Cerrar el issue", "close_issue", { ...ref, issue_number: issue?.number ?? 1 });
  await check("Cerrarlo otra vez, sin efecto", "close_issue", { ...ref, issue_number: issue?.number ?? 1 });
  await check("Repositorio inexistente", "list_issues", { owner, repo: "no-existe-xyz-123" }, "NOT_FOUND");
  await check("Input inválido", "create_repository", { name: "mi proyecto" }, "VALIDATION_ERROR");

  console.log(`\n${passed} de ${total} pruebas pasaron`);
} catch (error) {
  console.error(`\nSe cortó: ${error.message}\n${logs}`);
} finally {
  await client.close();
}

process.exitCode = total > 0 && passed === total ? 0 : 1;
