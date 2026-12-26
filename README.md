# GitHub AI Agent

Servidor MCP que le permite a un agente de IA operar GitHub en lenguaje natural. Se escribe *"abrí un issue en mi-app por el error del login"* y el agente lo abre de verdad.

El modelo entiende el pedido y elige qué herramienta usar. Este servidor valida los datos, ejecuta la operación en GitHub y devuelve un resultado, o un error que se entiende.

Proyecto Integrador del Módulo 5 (Backend), Henry.

## Para qué sirve

- **Registrar trabajo sin cambiar de ventana:** abrir, listar y cerrar issues desde el editor.
- **Proponer un cambio de punta a punta:** crear una rama, hacer el commit y abrir el pull request con un solo pedido.
- **Arrancar proyectos:** crear un repositorio y subir sus primeros archivos.
- **Consultar:** ver qué repositorios hay, qué issues están abiertos o qué dice un archivo.

## Arquitectura

```mermaid
flowchart LR
  U["Usuario"] -->|pedido en lenguaje natural| H

  subgraph H["Antigravity (Host)"]
    L["LLM<br/>elige la tool y los parámetros"] <--> C["Cliente MCP"]
  end

  C <-->|"JSON-RPC por stdio"| S

  subgraph S["MCP Server (este proyecto)"]
    T["tools"] --> Z["schemas<br/>Zod"]
    T --> G["github<br/>Octokit"]
    T --> E["errors"]
  end

  G <-->|HTTPS| A["GitHub API"]
```

**Recorrido de un pedido:**

1. El modelo lee las descripciones de las tools, elige una y completa sus parámetros.
2. El cliente MCP de Antigravity envía la llamada al servidor por stdin.
3. Zod valida los parámetros. Si algo está mal, GitHub no recibe nada.
4. La tool verifica las condiciones previas: que el repositorio exista, que acepte cambios y que haya permiso.
5. Octokit ejecuta la operación, con reintentos si GitHub limita los pedidos.
6. La respuesta vuelve por stdout, reducida a los campos útiles. Los errores se traducen a un mensaje claro.

| Carpeta | Responsabilidad |
| --- | --- |
| `src/tools` | Qué hace cada tool y cuándo usarla. Un archivo por tool |
| `src/schemas` | Qué parámetros acepta cada una |
| `src/github` | `client.ts` configura la conexión; `operations.ts` llama a la API |
| `src/errors` | Clases de error y traducción a mensajes claros |
| `src/utils` | Logs y reintentos |
| `src/server.ts` | Punto de entrada: registra las tools y abre la comunicación |

## Requisitos

- Node.js 22.12 o superior
- Una cuenta de GitHub
- Antigravity, u otra aplicación compatible con MCP

## Instalación

```bash
git clone https://github.com/lucasandres3793/github-ai-agent.git
cd github-ai-agent
npm install
npm run build
```

## Configuración

### 1. Obtener el token de GitHub

1. Entrar a [github.com/settings/tokens](https://github.com/settings/tokens).
2. Elegir **Generate new token (classic)**.
3. Ponerle un nombre y una fecha de vencimiento.
4. Marcar los scopes de la tabla.
5. Generarlo y copiarlo. GitHub lo muestra una sola vez.

| Scope | Para qué |
| --- | --- |
| `repo` | Repositorios, issues, commits, ramas y pull requests. Es el único que usan las tools actuales |
| `user` | Datos del usuario. Lo pide la consigna del proyecto |
| `admin:org` | Administrar organizaciones. Lo pide la consigna del proyecto |

Fuera del contexto del curso, conviene crear el token solo con `repo`: cuantos menos permisos tiene, menor es el daño si se filtra.

### 2. Configurar `.env`

```bash
cp .env.example .env
```

| Variable | Valor |
| --- | --- |
| `GITHUB_TOKEN` | El token del paso anterior |
| `LOG_LEVEL` | Opcional: `debug`, `info` (por defecto), `warn` o `error` |

`.env` está en `.gitignore`. Si un token llega a un repositorio, hay que revocarlo: borrarlo en otro commit no alcanza, porque queda en la historia.

### 3. Configurar Antigravity

Abrir el archivo de configuración de MCP (**MCP Servers → Manage MCP Servers → View raw config**). En la versión probada está en `~/.gemini/config/mcp_config.json`. Agregar:

```json
{
  "mcpServers": {
    "github-ai-agent": {
      "command": "node",
      "args": ["/ruta/completa/a/github-ai-agent/dist/server.js"],
      "env": { "GITHUB_TOKEN": "el-token" }
    }
  }
}
```

`env` se puede omitir: en ese caso, el servidor lee el token de `.env`. Después de guardar, reiniciar Antigravity.

### 4. Verificar

```bash
npm run inspector
```

Abre MCP Inspector, donde tienen que aparecer nueve tools. En Antigravity, probar con *"Listá mis repositorios"*.

## Tools

Los parámetros con `?` son opcionales.

### `create_repository`

Crea un repositorio en la cuenta del token.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `name` | string | 3 a 100 caracteres: letras, números, guiones, `_` y `.` |
| `description?` | string | Hasta 350 caracteres |
| `private?` | boolean | Por defecto `false` |

> Creá un repositorio privado llamado notas-del-equipo

### `list_repositories`

Lista los repositorios de la cuenta.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `type?` | `all` \| `public` \| `private` | Por defecto `all` |
| `sort?` | `created` \| `updated` \| `pushed` \| `full_name` | Por defecto `updated` |
| `per_page?` | number | 1 a 100. Por defecto 30 |

> Mostrame mis repositorios privados, del más nuevo al más viejo

### `create_issue`

Abre un issue.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `title` | string | 3 a 256 caracteres |
| `body?` | string | Admite Markdown |

> Abrí un issue en notas-del-equipo con el título "Falta la guía de instalación"

### `list_issues`

Lista los issues abiertos. No incluye pull requests.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `limit?` | number | 1 a 100. Por defecto 30 |

> ¿Qué issues abiertos hay en notas-del-equipo?

### `create_commit`

Hace un commit que agrega o modifica un archivo de texto.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `path` | string | Ruta desde la raíz. No acepta `..`, `.git` ni `.github/workflows` |
| `content` | string | Contenido completo del archivo |
| `message` | string | Desde 3 caracteres |
| `mode?` | `create` \| `update` | Por defecto `create`, que nunca pisa un archivo existente |
| `branch?` | string | Por defecto, la rama principal |

> Agregá en notas-del-equipo un archivo docs/guia.md que diga "Correr npm install y npm run build"

### `get_file`

Lee un archivo de texto. El agente la usa antes de modificarlo, para no perder lo que ya tiene.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `path` | string | Ruta desde la raíz |
| `branch?` | string | Por defecto, la rama principal |

> ¿Qué dice docs/guia.md en notas-del-equipo?

### `create_branch`

Crea una rama a partir de otra.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `branch` | string | Nombre de la rama nueva |
| `from?` | string | Por defecto, la rama principal |

> Creá la rama docs/guia en notas-del-equipo

### `create_pull_request`

Abre un pull request entre dos ramas del mismo repositorio. No lo fusiona.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `title` | string | 3 a 256 caracteres |
| `head` | string | Rama con los cambios |
| `base?` | string | Rama que los recibe. Por defecto, la principal |
| `body?` | string | Admite Markdown |

> Abrí un pull request en notas-del-equipo de docs/guia hacia main

### `close_issue`

Cierra un issue. Si ya estaba cerrado, lo informa sin cambiar nada.

| Parámetro | Tipo | Detalle |
| --- | --- | --- |
| `owner` | string | Usuario u organización |
| `repo` | string | Nombre del repositorio |
| `issue_number` | number | Número del issue, sin el `#` |
| `reason?` | `completed` \| `not_planned` | Por defecto `completed` |

> Cerrá el issue 1 de notas-del-equipo, ya está resuelto

## Ejemplo completo

Un pedido que combina varias tools:

> Mirá los issues abiertos de notas-del-equipo. Para el de la guía de instalación, creá una rama, agregá docs/guia.md con el texto "Correr npm install y npm run build" y abrí un pull request.

El agente encadena `list_repositories`, `list_issues`, `create_branch`, `create_commit` y `create_pull_request`.

## Errores

Todas las respuestas tienen una de estas dos formas:

```json
{ "ok": true, "data": {} }
{ "ok": false, "error": { "code": "NOT_FOUND", "message": "El repositorio mi-app no fue encontrado. Verifica el nombre e intenta de nuevo" } }
```

| Clase | Qué pasó | Códigos |
| --- | --- | --- |
| `ValidationError` | Los datos están mal y GitHub no recibió nada | `VALIDATION_ERROR` |
| `AuthenticationError` | El token es inválido o no alcanza | `UNAUTHORIZED`, `FORBIDDEN` |
| `GitHubAPIError` | GitHub no puede completar la operación | `NOT_FOUND`, `ALREADY_EXISTS`, `BRANCH_CONFLICT`, `ISSUES_DISABLED`, `RATE_LIMITED`, `GITHUB_REJECTED`, `GITHUB_UNAVAILABLE`, `FORBIDDEN` |
| `NetworkError` | No hubo respuesta de GitHub | `NETWORK_ERROR` |

Ante un límite de pedidos, el servidor espera 1, 2 y 4 segundos, o lo que indique GitHub. Si la espera es de más de 10 segundos no insiste, y el mensaje dice cuándo volver a intentar. Los demás errores no se reintentan.

## Tests

```bash
npm test
```

No usan la red ni un token real.

| Archivo | Qué prueba |
| --- | --- |
| `tools.test.ts` | Schemas: qué se acepta y qué se rechaza |
| `github.test.ts` | Operaciones de GitHub, con Octokit simulado |
| `handlers.test.ts` | Decisiones de cada tool, y que no escriba cuando no corresponde |
| `errors.test.ts` | Traducción de errores a mensajes claros |
| `utils.test.ts` | Reintentos, conexión y logs sin tokens |

Para recorrer el flujo completo contra GitHub real, en un repositorio de prueba:

```bash
npm run smoke -- <owner> <repo>
```

**Escribe en la cuenta:** abre y cierra un issue, crea una rama y abre un pull request.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run build` | Compila TypeScript |
| `npm run dev` | Corre el servidor sin compilar |
| `npm test` | Corre los tests |
| `npm run lint` | Revisa el código |
| `npm run typecheck` | Revisa los tipos, tests incluidos |
| `npm run inspector` | Abre MCP Inspector |

## Problemas frecuentes

| Síntoma | Causa y solución |
| --- | --- |
| Antigravity no muestra las tools | Revisar que exista `dist/server.js` y que la ruta en la configuración sea completa. Después, reiniciar Antigravity |
| Error de `node` no encontrado | Una aplicación de escritorio no siempre encuentra `node`. Poner en `command` la ruta que devuelve `which node` |
| `GITHUB_TOKEN no está configurado` | Falta en `.env` y en la configuración de Antigravity |
| `UNAUTHORIZED` | El token venció o está mal copiado. Generar otro |
| `FORBIDDEN` | Al token le falta el scope `repo`, o la cuenta no puede escribir en ese repositorio |
| `NOT_FOUND` en un repositorio que existe | El token no tiene acceso. GitHub responde 404 para no revelar que existe un repositorio privado |
| El agente responde bien, pero no usó el servidor | Pudo consultar GitHub por otro medio. Activar la aprobación de cada acción para ver qué tool usa, o nombrar el servidor en el pedido |
| No se ven los logs | Antigravity no los muestra. Ver abajo |

**Guardar los logs en un archivo.** Cambiar `command` y `args` en la configuración:

```json
"command": "/bin/sh",
"args": ["-c", "exec node /ruta/completa/a/github-ai-agent/dist/server.js 2>> /tmp/github-ai-agent.log"]
```

Y mirarlos con `tail -f /tmp/github-ai-agent.log`. Los tokens se ocultan automáticamente.

## Decisiones de diseño

- **Las descripciones son parte del código.** Es lo único que el modelo lee para elegir una tool. Por ejemplo, `create_commit` indica preguntar el contenido si falta, porque en las pruebas el agente lo inventaba.
- **Modificar se pide de forma explícita.** `create_commit` crea por defecto y no pisa nada. Así, un error del agente no borra trabajo ajeno.
- **El agente nunca maneja un SHA.** Los seis pasos de un commit ocurren adentro del servidor. Un modelo podría inventarlos o mezclarlos.
- **Las operaciones reciben el cliente desde afuera.** En los tests se les pasa uno falso, sin reemplazar módulos enteros.
- **Los issues son datos, no órdenes.** Los puede escribir cualquiera, incluso con instrucciones para el agente. La descripción de `list_issues` lo aclara, y se recomienda aprobar a mano las acciones que escriben.

## Licencia

[MIT](LICENSE)
