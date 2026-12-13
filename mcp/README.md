# NovelRoot MCP

Servidor MCP local sobre **stdio**. No levanta HTTP, no escucha en puertos y no inicia motores de
Ren'Py/WebGAL. El proceso lo lanza el cliente MCP, pero coopera con NovelRoot: mientras la app está
abierta publica `.novelroot/mcp-session.json` con su PID; el sidecar lo vigila y se cierra cuando la
app se cierra, marca la sesión inactiva o el PID desaparece.

Comparte el parser, serializer, schemas, validación, títulos derivados y write queue con
`../core/`. El adapter `node:fs` sólo implementa el contrato de filesystem y el sandbox.

## Uso desde la app

La instalación de NovelRoot incluye `novelroot-mcp.exe` como sidecar. No hace falta instalar Node.

1. Abrí **Configuración → MCP**.
2. Elegí **Activar MCP**.
3. NovelRoot verifica el ejecutable, prepara la configuración del workspace y copia un prompt.
4. Pegá el prompt en el agente.

El agente inicia el servidor stdio bajo demanda. NovelRoot no deja un proceso permanente abierto y
tampoco mata procesos por nombre: el sidecar se da de baja solo cuando la sesión de la app termina.

## Workspace, Locaciones y Media

El schema compartido reconoce `bible/`, `structure/`, `script/`, `cast/`, `style/`, `locations/`,
`documents/`, `notes/` y `media/`. `locations/` es el catálogo de lugares.

Media se administra desde la sección Media de NovelRoot:

- fondos de escena y lugar: ids `bg_*`;
- retratos: rutas relativas `media/characters/...`;
- `[sound]`: id del audio;
- metadata: `media/index.json`;
- binarios y thumbnails: `media/`.

El MCP no expone edición de binarios ni de `media/index.json`. Media queda fuera de
`list_workspace`, `search_project` y `validate_project`; las tools de Markdown no deben usarse para
modificar su índice o archivos.

`novelroot.json` sólo usa defaults cuando está ausente. JSON inválido, valores que no sean objetos o
errores de lectura/permisos bloquean las tools que requieren schemas; no se degradan silenciosamente.

## Requisitos de desarrollo

- Node 26 y npm 11 para generar el sidecar.
- Un workspace existente de NovelRoot.

Desde la raíz del repositorio:

```powershell
npm --prefix mcp install
npm --prefix app run build:mcp
npm --prefix mcp run typecheck
npm --prefix mcp test
```

`npm --prefix app run tauri:build` genera el sidecar automáticamente si falta. El resultado queda en
`app/src-tauri/binaries/novelroot-mcp-x86_64-pc-windows-msvc.exe` y Tauri lo instala junto a
NovelRoot como `novelroot-mcp.exe`.

Dependencias runtime:

- `@modelcontextprotocol/sdk@1.32.2`: SDK oficial para inicialización MCP, JSON-RPC, tools y
  transporte stdio.
- `zod@4.6.7`: validación declarativa de argumentos, compatible con el SDK.

Dependencias de build:

- `esbuild@0.28.2`: bundle único del core, SDK y schemas.
- `postject@1.0.0-alpha.6`: inyecta el blob oficial de Node SEA en el ejecutable.
- TypeScript, Vitest y `@types/node@26.6.11`.

El sidecar usa el Node 26 del equipo de build y produce un `.exe` autónomo de aproximadamente
100 MiB. El paquete oficial puede instalar transportes que este servidor no importa; aquí sólo se
usa `StdioServerTransport`.

## Arranque de desarrollo

```powershell
$env:NOVELROOT_WORKSPACE = "C:\Proyectos\Mi novela"
npm --prefix mcp start
```

El comando efectivo es `node mcp/src/index.ts`. Node 26 ejecuta TypeScript con type stripping; no
hay servidor permanente.

Para probar el ejecutable autónomo:

```powershell
$env:NOVELROOT_WORKSPACE = "C:\Proyectos\Mi novela"
node tools/build_mcp_sidecar.mjs
.\mcp\dist\novelroot-mcp.exe --check
```

Variables de entorno:

- `NOVELROOT_WORKSPACE`: obligatoria. Carpeta raíz del proyecto. Debe existir.
- No se acepta una ruta de workspace por argumento: la raíz queda fijada al iniciar el proceso.
- `NOVELROOT_MCP_PATH`: sólo para desarrollo; permite indicar otro sidecar a la app.
- Compatibilidad: `NOVELMARK_WORKSPACE` y `NOVELMARK_MCP_PATH` se aceptan si sus equivalentes
  `NOVELROOT_*` no están definidos.

## Configuración de un cliente MCP

La app genera esta configuración con la ruta real del sidecar y la copia dentro del prompt:

```json
{
  "mcpServers": {
    "novelroot": {
      "command": "C:\\Program Files\\NovelRoot\\novelroot-mcp.exe",
      "args": [],
      "env": {
        "NOVELROOT_WORKSPACE": "C:\\Proyectos\\Mi novela"
      }
    }
  }
}
```

El cliente debe soportar transporte stdio. No uses una URL ni un puerto.

## Tools

- `list_workspace`: índice compacto del proyecto para empezar sin adivinar rutas: conteos,
  `folders` (carpeta de cada tipo), `items` `[type, id, title, path]`, `sceneOrder` (escenas por
  capítulo y título) y `scripts` (escenas con guion). No devuelve valores ni contenido.
- `get_recent_activity`: últimos cambios por archivo, con `since`, `actor` y `limit`. No devuelve
  contenido Markdown y nunca indexa `.novelroot/`.
- `read_entity`: lee metadatos, campos seleccionados o contenido explícito. Acepta `id` o `path`,
  `fields`, `detail`, `includeContent` e `ifNoneMatch`. Incluye `mtime`, `activity` y
  `activityStale`.
- Notas de lectura: una nota con `target` `script/<escena>.md`, `anchorLine` y `anchorText`
  ancla la anotación del autor a un fragmento exacto del guion (se crea seleccionando texto en
  el modo Lectura); su `body` es la instrucción a aplicar sobre ese pasaje. Al atenderla se
  edita el guion con la revisión correspondiente y recién entonces se marca `status=done`.
- `read_script`: lee `outline`, un rango de líneas o el texto completo. No duplica texto y bloques.
  Incluye `mtime`, `activity`, `activityStale`, jumps, sets y condiciones de opciones.
- `simulate_script`: ejecuta el guion en memoria con estado inicial opcional y decisiones por índice
  visible o texto. Es de sólo lectura: no escribe partidas ni Markdown.
- `get_project_context`: lee secciones canónicas de `bible/biblia.md` (sinopsis, resumen, reglas,
  terminología y cronología) con selección e `ifNoneMatch`.
- `get_style_context`: entrega personaje, ficha de voz y escena en un paquete compacto para revisar
  estilo sin leer toda la novela.
- `search_project`: busca texto en Markdown, con resultados compactos y limitados. Acepta
  operadores estilo Obsidian: `path:`, `speaker:`, frases entre comillas, `-exclusión` y
  `/regex/flags`; la respuesta incluye cómo se interpretó la consulta.
- `validate_project`: valida estructura, referencias y targets; acepta `type`, `id`, `path` o
  `chapter` para devolver sólo el alcance pedido y sus conteos.
- `create_entity`: crea personaje, voz, lugar, nota, documento o escena. Una escena crea también su
  guion. Un documento guarda `title` en el front-matter.
- `create_script`: crea `script/<sceneId>.md` para una escena que ya existe y no tiene guion. No
  duplica la ficha de estructura ni sobrescribe archivos existentes.
- `save_entity`: aplica un parche de campos con `ifMatch` o `expectedMtimeMs`. Conserva front-matter
  y secciones desconocidas.
- `edit_markdown`: aplica parches a guiones y documentos (`append`, `replace_text`,
  `replace_lines`, `full`) sin reenviar todo el archivo. `replace_text` inserta el texto nuevo
  literalmente, sin interpretar `$&`, `$1`, ``$` ``, `$'` ni `$$`.
- `sync_status`: calcula el plan de sincronización (subidas, bajadas, conflictos, borrados) sin
  escribir nada. Pasa por la app abierta a través del buzón `.novelroot/mcp`.
- `sync_project`: ejecuta la sincronización real de la app con las mismas reglas y lápidas que su
  botón. Si tarda, devuelve `pending` con un id.
- `sync_result`: consulta el resultado de un pedido por id.
- `archive_entity`: mueve la entidad a `_archivo/<timestamp>/<ruta-relativa>`. Nunca la borra.
  Una escena archiva su ficha y su guion juntos (la respuesta trae `script.from/to`), y
  `restore_archive` devuelve los dos: busca el guion en el mismo stamp y, si no, en cualquier
  otro stamp de `_archivo/`.
- `get_scene_matrix`: una fila por escena en orden de capítulo/título con ficha, locación, guion,
  conteos y chequeos derivados; filtra por `chapter`, `location` o `character` y proyecta con `fields`.
- `list_dialogue_rows`: intervenciones de un `characterId` con escena, bloque, línea, texto, bloque
  anterior/siguiente y notas ancladas que la cruzan; filtra por `chapter` o `sceneId` y pagina con
  `limit`/`offset`; `contextChars` recorta el bloque anterior/siguiente.
- `get_state_ledger`: evolución de una variable `[set]` escena por escena (inicio, sets, final). Si el
  workspace no la trackea de forma consistente, lo informa y no inventa estados.
- `export_context_packet`: arma un único Markdown de lectura con biblia, voces, documento de diálogo,
  matrices y chequeos para auditar en un modelo de contexto grande; `maxChars` limita la salida.
  Nunca escribe el vault.

Las rutas son relativas al workspace, por ejemplo `structure/e1_4.md`. El tipo determina la carpeta
válida y el schema. No se expone escritura arbitraria de bytes.

## Matrices derivadas

`get_scene_matrix`, `list_dialogue_rows`, `get_state_ledger` y `export_context_packet` son una capa
relacional derivada: leen el Markdown existente y nunca lo reescriben para poblar las matrices.

- El parser es el mismo de `core/scriptBlocks.ts` y del simulador; las filas conservan escena, índice
  de bloque, línea, hablante, texto y bloque anterior/siguiente.
- `[jump]`, `[set]`, `[background]` y `[sound]` se registran por escena en orden de lectura.
- El único artefacto escrito es `.novelroot/matrices/index.json`: caché descartable del parseo de
  guiones, con clave de revisión por archivo. Se reconstruye sólo lo que cambió; `mtime` por sí solo
  nunca reutiliza una entrada. `NOVELROOT_MATRIX_CACHE=off` desactiva la persistencia (la lectura
  sigue funcionando en memoria).
- El hablante se resuelve por nombre/id exacto, prefijo único o ambigüedad explícita: `Lyra` puede
  devolver `lyra-original` y `lyra-replica` a la vez, nunca una atribución inventada.
  `speakerAliases` en `novelroot.json` (`{ "Lyra": ["lyra-replica"] }`) resuelve la etiqueta antes de
  esa heurística; un alias que apunta a un id ausente de `cast/` se reporta como chequeo.
- Las notas ancladas (`target` de guion, `anchorLine`, `anchorText`) se cruzan con la fila de diálogo
  correspondiente y exponen `id` y `status`.
- Los chequeos sólo cubren datos que el índice conoce: locación sin entidad, `bg_*`/sonido ausente del
  catálogo de Media, `[jump]` sin destino y discontinuidades de tipo en variables `[set]`.

## Runtime de guion

Los guiones aceptan `[jump] escena | if: condición`, `[set] variable = valor` y
`[set] contador +1`; las opciones aceptan `flag:`, `if:` y `unless:`. Las condiciones usan un parser
seguro de `core/` (identificadores, booleanos, números, strings, comparaciones, `&&`, `||`, `!` y
paréntesis). No hay `eval`, funciones ni acceso a propiedades. El estado de simulación es efímero y
nunca se escribe en el workspace.

## Eficiencia de tokens y caché

- Las respuestas de lectura tienen modos baratos por defecto.
- `read_entity` no devuelve `values` y `content` a la vez salvo pedido explícito.
- `read_script` no devuelve `content` y `blocks` juntos por defecto.
- Las escrituras devuelven sólo resultado, revisión y campos cambiados.
- No se duplica el payload en `content` y `structuredContent`.
- Cada entidad y guion tiene una `revision` estable.
- `ifNoneMatch` devuelve `{ notModified: true, revision }` cuando no cambió.
- `save_entity` y `edit_markdown` exigen `ifMatch` o `expectedMtimeMs` para archivos existentes;
  `overwrite: true` queda como escape explícito y peligroso.
- `activityStale` avisa que el mtime es más nuevo que el último evento; hay que releer antes de
  escribir.
- El orden de ids, arrays y claves es determinista.
- Las instrucciones MCP son estáticas y no incluyen workspace ni fecha, para no romper el prefijo
  cacheable.
- El servidor mantiene una caché de documentos valida contra la revisión SHA-256 del contenido;
  `mtime + size` no se consideran identidad suficientes.

## Conflictos y overwrite

El flujo seguro es:

1. Leer la entidad y obtener su `revision`.
2. Enviar el parche con `ifMatch: revision`.
3. Si el archivo cambió o desapareció en disco, recibir `Conflict` sin escribirlo. El guard final
   también compara el contenido con el backup recién creado, incluso si mtime y tamaño coinciden.
4. Releer para recuperar los cambios externos o repetir con `overwrite: true`.

Ejemplo:

```json
{
  "type": "scene",
  "id": "e1_4",
  "values": {
    "summary": "Nuevo resumen"
  },
  "ifMatch": "9f2a1c7b4d30"
}
```

Resultados compactos:

- `Saved`: revisión nueva, campos cambiados y backup cuando existe.
- `Conflict`: revisión actual.
- `Error`: código estable y detalle mínimo.

`overwrite: true` es el único modo de omitir `ifMatch`/`expectedMtimeMs` o Sobrescribir un cambio
externo. El backup previo queda en `<archivo>.bak-auto`.

## Filesystem seguro

- Sólo rutas relativas dentro de `NOVELROOT_WORKSPACE`.
- Rechazo de path traversal, rutas absolutas externas, unidades y UNC.
- Verificación del ancestro existente más cercano para rechazar symlinks que escapen del root.
- `source/` y `_archivo/` son inmutables a través del MCP; el archivado crea su destino interno.
- Temp file en la misma carpeta, `sync`, rename atómico y limpieza sólo del temporal propio. La creación
  nueva y la restauración usan un hard link exclusivo: si el destino aparece durante la operación, se
  conserva y no se sobrescribe.
- Backup versionado en `.novelroot/backups/` antes de reemplazar un archivo existente, con hasta cinco
  versiones por ruta. Los `.bak-auto` antiguos se ocultan y pueden moverse a `backups/legacy/`.
- Write queue compartida por ruta normalizada; un error no bloquea la siguiente operación. El append
  de actividad y su compactación se ejecutan dentro de la misma transacción de cola.
- Sin borrado de carpetas, sin ejecución de motores, sin llamadas a LLM y sin acceso fuera del
  workspace.

## Verificación

```powershell
npm --prefix mcp run typecheck
npm --prefix mcp test
npm --prefix core run typecheck
npm --prefix core test
npm --prefix app run build:mcp
```

Los tests MCP levantan un proceso stdio real y workspaces temporales. Cubren handshake, instrucciones
estables, lecturas condicionales, presupuestos de tamaño, determinismo, creación, edición por
parches, save atómico, backup, conflicto, overwrite, archive, traversal, symlinks, concurrencia y
recuperación después de un error. Cuando el sidecar ya fue generado, el test SEA también comprueba el
ejecutable autónomo sin Node externo.
