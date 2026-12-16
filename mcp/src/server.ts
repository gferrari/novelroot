import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ENTITY_KINDS } from "../../core/src/schema/index.ts";
import { AppCommandBridge } from "./bridge.ts";
import { NodeWorkspaceFileSystem } from "./filesystem.ts";
import { errorResult, toolResult } from "./results.ts";
import { WorkspaceService } from "./workspace.ts";

const relativePath = z.string().min(1).optional().describe("Ruta relativa al workspace.");
const entityId = z.string().min(1).optional().describe("Id estable de la entidad.");
const entityType = z.enum(ENTITY_KINDS);
const entityValues = z.record(z.string(), z.union([z.string(), z.array(z.string())]));

const INSTRUCTIONS = `NovelRoot MCP: operá el Markdown del proyecto de forma incremental y segura.
- Empezá por list_workspace, el índice del proyecto: folders dice qué carpeta usa cada tipo, items trae [type, id, title, path] de cada archivo, sceneOrder ordena las escenas por capítulo y título, y scripts lista las escenas que tienen guion. Con ese índice no hace falta adivinar rutas: leé con read_entity {type, id} o path y read_script {sceneId}.
- Las notas de lectura (type note con target script/<escena>.md, anchorLine y anchorText) son anotaciones del autor sobre un fragmento exacto del guion: su body es la instrucción. Si el usuario pide atenderlas, leé la nota con read_entity (detail fields), ubicá anchorText en ese guion con read_script, aplicá el cambio con edit_markdown o save_entity usando la revisión, y recién entonces marcá la nota status=done con save_entity. Nunca marques una nota sin aplicar su instrucción.
- Consultá get_project_context antes de cambios de canon o estilo.
- Leé sólo la entidad, campos o rango necesarios.
- search_project acepta operadores: path:, speaker:, "frase exacta", -exclusión y /regex/flags. La respuesta repite la consulta interpretada.
- Preferí ids y revisiones; usá ifNoneMatch para evitar relecturas.
- No repitas Markdown ni valores completos en la respuesta al usuario.
- Para escribir entidades, usá la revision devuelta. Para texto, usá edit_markdown con parches; no reescribas archivos completos salvo que sea imprescindible.
- No edites desde memoria. Antes de escribir una entidad o un guion, consultá read_entity/read_script o get_recent_activity. Si el último cambio es del usuario o externo, o si activityStale es true, releé y reconciliá antes de parchear. save_entity y edit_markdown requieren ifMatch/expectedMtimeMs; un Conflicto obliga a releer. overwrite: true es un escape peligroso y explícito.
- No releas después de un save exitoso.
- Validá sólo el alcance modificado cuando sea posible. validate_project acepta type, id, path o chapter para acotar el alcance.
- Usá simulate_script para probar rutas, condiciones y estado. Es de sólo lectura: no escribe partidas ni Markdown.
- Las matrices derivadas (get_scene_matrix, list_dialogue_rows, get_state_ledger) se calculan del Markdown y nunca lo modifican; las notas ancladas aparecen cruzadas en las filas de diálogo. export_context_packet arma un paquete de lectura para auditar con un modelo grande.
- El MCP vive sólo mientras NovelRoot está abierto. Si la conexión se cierra, pedile al usuario que abra la app y reinicie el cliente MCP.
- Antes de evaluar una voz, leé su ficha con get_style_context y sus documentos de estilo. El criterio literario es tuyo; no inventes reglas.
- Señalá problemas con línea/bloque, regla usada y corrección propuesta.
- Creá escenas con create_entity; no inventes pares de archivos a mano. Para una escena que ya existe pero no tiene guion, usá create_script.
- El workspace usa bible/, structure/, script/, cast/, style/, locations/, documents/, notes/ y media/. locations/ es el catálogo de lugares.
- Media se administra desde NovelRoot. Los fondos de escena/lugar guardan ids bg_*, los retratos guardan rutas media/characters/... y [sound] guarda el id del audio. La metadata vive en media/index.json y los binarios en media/. No edites media/index.json ni binarios con las tools de Markdown; Media queda fuera de list_workspace, search_project y validate_project.
- Para sincronizar con el servidor FTP usá sync_status (sólo calcula el plan, sin escribir) o sync_project (aplica). Requieren NovelRoot abierto: el pedido pasa por la app, que es la que habla con el FTP. Si devuelve state pending con un id, consultá sync_result más tarde.
- No sobrescribas sin autorización, no borres entidades y no toques source/.`;

export function createMcpServer(fs: NodeWorkspaceFileSystem): McpServer {
  const server = new McpServer(
    { name: "novelroot", version: "0.1.0-alpha.5" },
    { instructions: INSTRUCTIONS },
  );
  const workspace = new WorkspaceService(fs);
  const bridge = new AppCommandBridge(fs);
  const readOnly = { readOnlyHint: true } as const;

  server.registerTool("list_workspace", {
    title: "Listar workspace",
    description: "Índice compacto del proyecto: folders por tipo, items [type, id, title, path], sceneOrder por capítulo y título, y scripts con guion. No devuelve contenido ni valores completos.",
    inputSchema: {
      type: entityType.optional(),
      includeItems: z.boolean().default(true),
      ifNoneMatch: z.string().optional(),
    },
    annotations: readOnly,
  }, async ({ type, includeItems, ifNoneMatch }) => {
    try { return toolResult(await workspace.listWorkspace({ type, includeItems, ifNoneMatch })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_recent_activity", {
    title: "Actividad reciente",
    description: "Últimos cambios registrados por archivo, sin contenido Markdown. Sirve para decidir si hay que releer.",
    inputSchema: {
      since: z.string().optional().describe("Fecha ISO 8601; devuelve eventos iguales o posteriores."),
      actor: z.enum(["user", "agent", "external"]).optional(),
      limit: z.number().int().min(1).max(200).default(50),
    },
    annotations: readOnly,
  }, async ({ since, actor, limit }) => {
    try { return toolResult(await workspace.recentActivity({ since, actor, limit })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("read_entity", {
    title: "Leer entidad",
    description: "Lee metadatos, campos elegidos o contenido completo. Meta es el modo barato por defecto.",
    inputSchema: {
      type: entityType,
      id: entityId,
      path: relativePath,
      detail: z.enum(["meta", "fields", "full"]).default("meta"),
      fields: z.array(z.string()).max(60).optional(),
      includeContent: z.boolean().default(false),
      ifNoneMatch: z.string().optional(),
    },
    annotations: readOnly,
  }, async ({ type, id, path, detail, fields, includeContent, ifNoneMatch }) => {
    try { return toolResult(await workspace.readEntity({ type, id, path }, { detail, fields, includeContent, ifNoneMatch })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("read_script", {
    title: "Leer guion",
    description: "Lee un resumen de guion o un rango de líneas. El texto completo es explícito.",
    inputSchema: {
      sceneId: z.string().min(1).optional(),
      path: relativePath,
      mode: z.enum(["outline", "range", "full"]).default("outline"),
      startLine: z.number().int().min(1).optional(),
      endLine: z.number().int().min(1).optional(),
      maxChars: z.number().int().min(200).max(20_000).default(8_000),
      includeBlocks: z.boolean().default(false),
      ifNoneMatch: z.string().optional(),
    },
    annotations: readOnly,
  }, async ({ sceneId, path, mode, startLine, endLine, maxChars, includeBlocks, ifNoneMatch }) => {
    try { return toolResult(await workspace.readScript({ sceneId, path }, { mode, startLine, endLine, maxChars, includeBlocks, ifNoneMatch })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("simulate_script", {
    title: "Simular guion",
    description: "Ejecuta el guion en memoria con condiciones y jumps. No escribe estado ni Markdown.",
    inputSchema: {
      startScene: z.string().min(1).optional().describe("Escena inicial; por defecto la primera del proyecto."),
      choices: z.array(z.union([z.number().int().min(0), z.string().min(1)])).max(200).optional(),
      state: z.record(z.string(), z.union([z.boolean(), z.number(), z.string()])).optional(),
      maxSteps: z.number().int().min(1).max(10_000).default(500),
    },
    annotations: readOnly,
  }, async ({ startScene, choices, state, maxSteps }) => {
    try { return toolResult(await workspace.simulate({ startScene, choices, state, maxSteps })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_scene_matrix", {
    title: "Matriz de escenas",
    description: "Una fila por escena en orden de capítulo/título, con ficha, locación, guion y chequeos derivados. Filtros opcionales por capítulo, locación o personaje.",
    inputSchema: {
      chapter: z.string().min(1).optional(),
      location: z.string().min(1).optional(),
      character: z.string().min(1).optional().describe("Id de personaje; deja escenas con diálogo suyo."),
      fields: z.array(z.string()).max(60).optional().describe("Campos de la fila a devolver; id siempre se incluye."),
    },
    annotations: readOnly,
  }, async ({ chapter, location, character, fields }) => {
    try { return toolResult(await workspace.getSceneMatrix({ chapter, location, character }, { fields })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("list_dialogue_rows", {
    title: "Filas de diálogo",
    description: "Intervenciones de un personaje con escena, bloque, línea, texto, bloque anterior/siguiente y notas ancladas. Sólo lectura.",
    inputSchema: {
      characterId: z.string().min(1),
      chapter: z.string().min(1).optional(),
      sceneId: z.string().min(1).optional(),
      limit: z.number().int().min(1).max(500).default(100).describe("Filas por página."),
      offset: z.number().int().min(0).default(0).describe("Filas a saltear."),
      contextChars: z.number().int().min(0).max(2000).default(240).describe("Tope de texto para el bloque anterior/siguiente; 0 lo omite."),
    },
    annotations: readOnly,
  }, async ({ characterId, chapter, sceneId, limit, offset, contextChars }) => {
    try { return toolResult(await workspace.listDialogueRows({ characterId, chapter, sceneId }, { limit, offset, contextChars })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_state_ledger", {
    title: "Libro de estado",
    description: "Evolución de una variable [set] escena por escena: inicio, sets y final. Avisa si el workspace no la trackea de forma consistente; no inventa estados.",
    inputSchema: {
      variable: z.string().min(1),
    },
    annotations: readOnly,
  }, async ({ variable }) => {
    try { return toolResult(await workspace.getStateLedger(variable)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("export_context_packet", {
    title: "Exportar paquete de contexto",
    description: "Arma un único Markdown de lectura con biblia, voces, documento de diálogo, matrices y chequeos. Nunca escribe el vault.",
    inputSchema: {
      chapters: z.array(z.string().min(1)).max(99).optional(),
      maxChars: z.number().int().min(1_000).max(400_000).default(120_000).describe("Presupuesto del Markdown devuelto."),
    },
    annotations: readOnly,
  }, async ({ chapters, maxChars }) => {
    try { return toolResult(await workspace.exportContextPacket(chapters, maxChars)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_project_context", {
    title: "Contexto de la Biblia",
    description: "Lee secciones canónicas de la Biblia. Por defecto devuelve sólo Synopsis y Summary.",
    inputSchema: {
      sections: z.array(z.string()).max(20).optional(),
      ifNoneMatch: z.string().optional(),
    },
    annotations: readOnly,
  }, async ({ sections, ifNoneMatch }) => {
    try { return toolResult(await workspace.projectContext(sections, ifNoneMatch)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("get_style_context", {
    title: "Contexto de voz",
    description: "Paquete compacto de personaje, ficha de voz y escena para evaluar estilo.",
    inputSchema: {
      characterId: z.string().min(1),
      sceneId: z.string().min(1).optional(),
      ifNoneMatch: z.string().optional(),
    },
    annotations: readOnly,
  }, async ({ characterId, sceneId, ifNoneMatch }) => {
    try { return toolResult(await workspace.styleContext(characterId, sceneId, ifNoneMatch)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("search_project", {
    title: "Buscar en el proyecto",
    description: "Busca texto en Markdown. Acepta path:, speaker:, frases entre comillas, -exclusión y /regex/flags. Devuelve coincidencias compactas y paginadas.",
    inputSchema: {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(100).default(20),
    },
    annotations: readOnly,
  }, async ({ query, limit }) => {
    try { return toolResult(await workspace.search(query, limit)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("validate_project", {
    title: "Validar proyecto",
    description: "Valida estructura, referencias y targets. Acepta type, id, path o chapter para devolver sólo el alcance pedido.",
    inputSchema: {
      type: entityType.optional(),
      id: entityId,
      path: relativePath,
      chapter: z.string().min(1).optional().describe("Capítulo de escenas; incluye sus guiones."),
    },
    annotations: readOnly,
  }, async ({ type, id, path, chapter }) => {
    try { return toolResult(await workspace.validate({ type, id, path, chapter })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("create_entity", {
    title: "Crear entidad",
    description: "Crea una entidad con defaults del schema. Una escena también crea su guion.",
    inputSchema: {
      type: entityType,
      values: entityValues,
      id: z.string().min(1).optional(),
      title: z.string().min(1).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ type, values, id, title }) => {
    try {
      const result = await workspace.createEntity(type, values, id, title);
      return toolResult(result, result.kind === "error");
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("create_script", {
    title: "Crear guion",
    description: "Crea el guion de una escena existente sin duplicar su ficha. No sobrescribe guiones existentes.",
    inputSchema: {
      sceneId: z.string().min(1),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ sceneId }) => {
    try {
      const result = await workspace.createScript(sceneId);
      return toolResult(result, result.kind === "error");
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("save_entity", {
    title: "Guardar entidad",
    description: "Aplica un parche con control de revisión. Requiere ifMatch o expectedMtimeMs; no devuelve el archivo completo.",
    inputSchema: {
      type: entityType,
      id: entityId,
      path: relativePath,
      values: entityValues,
      ifMatch: z.string().optional(),
      expectedMtimeMs: z.number().int().nonnegative().nullable().optional(),
      overwrite: z.boolean().default(false),
      dryRun: z.boolean().default(false),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ type, id, path, values, ifMatch, expectedMtimeMs, overwrite, dryRun }) => {
    try {
      const result = await workspace.saveEntity({ type, id, path }, values, expectedMtimeMs, overwrite, ifMatch, dryRun);
      return toolResult(result, result.kind === "error");
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("edit_markdown", {
    title: "Editar Markdown",
    description: "Aplica un parche chico a un guion o documento. Requiere ifMatch o expectedMtimeMs; evita reescribir archivos completos.",
    inputSchema: {
      kind: z.enum(["script", "document"]),
      sceneId: z.string().min(1).optional(),
      documentId: z.string().min(1).optional(),
      path: relativePath,
      op: z.enum(["append", "replace_text", "replace_lines", "full"]),
      text: z.string().max(100_000).optional(),
      oldText: z.string().max(20_000).optional(),
      startLine: z.number().int().min(1).optional(),
      endLine: z.number().int().min(1).optional(),
      ifMatch: z.string().optional(),
      expectedMtimeMs: z.number().int().nonnegative().nullable().optional(),
      overwrite: z.boolean().default(false),
      dryRun: z.boolean().default(false),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ kind, sceneId, documentId, path, op, text, oldText, startLine, endLine, ifMatch, expectedMtimeMs, overwrite, dryRun }) => {
    try {
      const result = await workspace.editMarkdown(
        { kind, sceneId, documentId, path },
        { op, text, oldText, startLine, endLine },
        expectedMtimeMs,
        overwrite,
        ifMatch,
        dryRun,
      );
      return toolResult(result, result.kind === "error");
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("restore_archive", {
    title: "Restaurar archivado",
    description: "Mueve un archivo de _archivo/ a su ruta original sin sobrescribir. Con una escena restaura también su guion archivado.",
    inputSchema: {
      type: entityType,
      archivedPath: z.string().min(1).describe("Ruta _archivo/<timestamp>/<carpeta>/<archivo>."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ type, archivedPath }) => {
    try {
      const result = await workspace.restoreArchive(type, archivedPath);
      return toolResult(result, result.kind === "error");
    } catch (error) { return errorResult(error); }
  });

  server.registerTool("archive_entity", {
    title: "Archivar entidad",
    description: "Mueve la entidad a _archivo/ sin borrarla. Una escena archiva ficha y guion juntos.",
    inputSchema: { type: entityType, id: entityId, path: relativePath },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
  }, async ({ type, id, path }) => {
    try { return toolResult(await workspace.archiveEntity({ type, id, path })); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("sync_status", {
    title: "Estado de sincronización",
    description: "Calcula el plan de sync (subidas, bajadas, conflictos, borrados) sin escribir nada. Requiere NovelRoot abierto.",
    inputSchema: {},
    annotations: readOnly,
  }, async () => {
    try { return toolResult(await bridge.request("sync_status", 90_000)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("sync_project", {
    title: "Sincronizar proyecto",
    description: "Sincroniza el proyecto con el FTP configurado en la app, con las mismas reglas y lápidas que el botón de NovelRoot. Si devuelve pending con un id, consultá sync_result. Requiere NovelRoot abierto.",
    inputSchema: {},
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
  }, async () => {
    try { return toolResult(await bridge.request("sync_project", 60_000)); }
    catch (error) { return errorResult(error); }
  });

  server.registerTool("sync_result", {
    title: "Resultado del sync",
    description: "Consulta el resultado de un pedido de sync por id (cuando sync_project devolvió pending).",
    inputSchema: { id: z.string().min(1) },
    annotations: readOnly,
  }, async ({ id }) => {
    try { return toolResult(await bridge.result(id)); }
    catch (error) { return errorResult(error); }
  });

  return server;
}
