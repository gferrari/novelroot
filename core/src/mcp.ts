export type McpServerConfig = {
  command: string;
  args: string[];
  env: Record<string, string>;
};

export type McpClientConfig = {
  mcpServers: {
    novelroot: McpServerConfig;
  };
};

export type McpActivation = {
  config: McpClientConfig;
  prompt: string;
};

/**
 * Builds the client configuration and the agent-facing prompt copied by the
 * app. The UI is Spanish, but this prompt is English because it is pasted into
 * third-party agents and MCP clients.
 */
export function buildMcpActivation(command: string, workspace: string): McpActivation {
  const config: McpClientConfig = {
    mcpServers: {
      novelroot: {
        command,
        args: [],
        env: { NOVELROOT_WORKSPACE: workspace },
      },
    },
  };
  const json = JSON.stringify(config, null, 2);
  return {
    config,
    prompt: `Enable the NovelRoot MCP server for this project.

Work incrementally: do not read the whole project. Request only the fields or ranges you need, prefer small patches, and do not repeat file content in your replies. Start with list_workspace, the project index: folders maps each entity type to its folder, items lists [type, id, title, path] for every file, sceneOrder sorts scenes by chapter and title, and scripts lists the scenes that have a script. Use that index instead of guessing paths: read entities with read_entity {type, id} or path and scripts with read_script {sceneId}. Reading notes are notes with a script target plus anchorLine and anchorText: their body is the author's instruction about that exact excerpt, and when asked to apply them you read the note, locate anchorText in the target script, apply the edit with edit_markdown or save_entity using revisions, and only then mark the note status done; never mark a note done without applying its instruction. Use revisions to avoid re-reading. Use validate_project with type, id, path or chapter to validate only the changed scope. Use simulate_script to test jumps, conditions and state without writing anything. To sync with the server use sync_status (plan only) or sync_project (applies); they go through the open NovelRoot app, and a pending result can be checked with sync_result. Use get_scene_matrix, list_dialogue_rows and get_state_ledger for read-only derived matrices (scenes, dialogue with anchored notes, [set] state); use export_context_packet to assemble Bible, voices, dialogue document, matrices and checks in one Markdown packet for a large-context audit.

Workspace layout: bible/, structure/, script/, cast/, style/, locations/, documents/, notes/ and media/. locations/ is the place catalogue. Scene and location backgrounds store bg_* asset ids, character portraits store relative media/characters/... paths, and [sound] stores an audio asset id. Media metadata lives in media/index.json and binaries live under media/. Manage Media in NovelRoot: do not edit media/index.json or binary files with Markdown tools. Media is intentionally excluded from list_workspace, search_project and validate_project.

Before editing:
- Call read_entity, read_script, or get_recent_activity.
- If activity.actor is "user" or "external", or activityStale is true, re-read and reconcile before patching.
- Do not edit from memory. save_entity and edit_markdown require ifMatch or expectedMtimeMs; a Conflict means you must re-read.
- overwrite: true is a dangerous escape hatch; use it only when the user explicitly asks.

System activity is metadata, not Markdown: it lives in .novelroot/activity.jsonl. Do not edit that file by hand.

The executable is bundled with NovelRoot. Do not install Node or start HTTP. The server starts on demand when the MCP client uses it and can only access the configured workspace. It stays available only while NovelRoot is open; if the connection closes, ask the user to open NovelRoot again. Explicit configuration:

${json}`,
  };
}
