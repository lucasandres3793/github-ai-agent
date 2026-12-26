import { z } from "zod";

// Mensajes de Zod en español
z.config(z.locales.es());

const NAME_CHARS = /^[a-zA-Z0-9_.-]+$/;
const NAME_MESSAGE = "solo admite letras sin tilde, números, guiones, guion bajo y punto, sin espacios";

const text = (field: string) => z.string(`${field} es requerido y tiene que ser texto`);

// ---------- Campos compartidos ----------

const owner = text("owner")
  .regex(/^[a-zA-Z0-9_-]+$/, "tiene que ser solo el usuario u organización, sin barras ni espacios")
  .describe("Usuario u organización dueña del repositorio. Ejemplo: octocat");

const repo = text("repo")
  .min(1, "no puede estar vacío")
  .max(100, "admite hasta 100 caracteres")
  .regex(NAME_CHARS, NAME_MESSAGE)
  .describe("Nombre del repositorio, sin el owner. Ejemplo: hello-world");

const title = text("title").trim().min(3, "necesita al menos 3 caracteres").max(256, "admite hasta 256 caracteres");

const isValidBranch = (name: string) =>
  /^[^\s~^:?*[\\]+$/.test(name) &&
  !/\.\.|@\{|\/\/|^[/.-]|[/.]$|\/\.|\.lock$/.test(name) &&
  !name.startsWith("refs/");

const branch = z
  .string("tiene que ser texto")
  .refine(isValidBranch, "no es un nombre de rama válido: sin espacios, sin '..' y sin barra al principio o al final");

const isSafePath = (path: string) => {
  const parts = path.toLowerCase().split("/");
  const forbidden = ["", ".", "..", ".git"];
  return !path.includes("\\") && !parts.some((part) => forbidden.includes(part));
};

const path = text("path")
  .refine(isSafePath, 'tiene que ser una ruta desde la raíz, sin barra inicial, sin ".." y fuera de .git')
  .describe("Ruta del archivo desde la raíz, sin barra inicial. Ejemplo: docs/guia.md");

// ---------- Un schema por tool ----------

export const CreateRepositoryInput = z.strictObject({
  name: text("name")
    .min(3, "necesita al menos 3 caracteres")
    .max(100, "admite hasta 100 caracteres")
    .regex(NAME_CHARS, NAME_MESSAGE)
    .refine((name) => !name.toLowerCase().endsWith(".git"), "no puede terminar en .git")
    .describe("Nombre del repositorio, de 3 a 100 caracteres y sin espacios. Ejemplo: mi-proyecto"),
  description: z.string().max(350, "admite hasta 350 caracteres").optional().describe("Descripción corta"),
  private: z.boolean().default(false).describe("true lo crea privado; false lo crea público"),
});

export const ListRepositoriesInput = z.strictObject({
  type: z.enum(["all", "public", "private"]).default("all").describe("Filtra por visibilidad"),
  sort: z
    .enum(["created", "updated", "pushed", "full_name"])
    .default("updated")
    .describe("Criterio de orden"),
  per_page: z
    .int("tiene que ser un número entero")
    .min(1, "el mínimo es 1")
    .max(100, "el máximo es 100")
    .default(30)
    .describe("Cantidad de repositorios a devolver"),
});

export const CreateIssueInput = z.strictObject({
  owner,
  repo,
  title: title.describe("Título del issue"),
  body: z.string().optional().describe("Detalle del issue; admite Markdown"),
});

export const ListIssuesInput = z.strictObject({
  owner,
  repo,
  limit: z
    .int("tiene que ser un número entero")
    .min(1, "el mínimo es 1")
    .max(100, "el máximo es 100")
    .default(30)
    .describe("Cantidad máxima de issues a devolver"),
});

export const CloseIssueInput = z.strictObject({
  owner,
  repo,
  issue_number: z
    .int("tiene que ser un número entero")
    .min(1, "el mínimo es 1")
    .describe("Número del issue, sin el #. Ejemplo: 12"),
  reason: z
    .enum(["completed", "not_planned"])
    .default("completed")
    .describe("completed si se resolvió; not_planned si se descarta"),
});

export const GetFileInput = z.strictObject({
  owner,
  repo,
  path,
  branch: branch.optional().describe("Rama a leer. Si se omite, se usa la rama por defecto"),
});

export const CreateCommitInput = z.strictObject({
  owner,
  repo,
  path: path.refine(
    (value) => !value.toLowerCase().startsWith(".github/workflows/"),
    "no puede apuntar a .github/workflows: ahí un archivo puede ejecutar código",
  ),
  content: text("content").describe(
    "Contenido completo del archivo, en texto plano y sin base64. Al modificar, reemplaza todo el contenido anterior",
  ),
  message: text("message")
    .trim()
    .min(3, "necesita al menos 3 caracteres")
    .describe("Mensaje del commit. Ejemplo: docs: agrega guía de instalación"),
  mode: z
    .enum(["create", "update"])
    .default("create")
    .describe("create agrega un archivo nuevo; update modifica uno que ya existe"),
  branch: branch
    .optional()
    .describe("Rama de destino; tiene que existir. Si se omite, se usa la rama por defecto"),
});

export const CreateBranchInput = z.strictObject({
  owner,
  repo,
  branch: branch.describe("Nombre de la rama nueva. Ejemplo: fix/login"),
  from: branch.optional().describe("Rama de la que parte. Si se omite, se usa la rama por defecto"),
});

export const CreatePullRequestInput = z.strictObject({
  owner,
  repo,
  title: title.describe("Título del pull request"),
  body: z.string().optional().describe("Descripción de los cambios; admite Markdown"),
  head: branch.describe("Rama que tiene los cambios"),
  base: branch.optional().describe("Rama que los recibe. Si se omite, se usa la rama por defecto"),
});
