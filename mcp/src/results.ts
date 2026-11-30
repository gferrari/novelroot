import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/**
 * A single compact payload. We intentionally do not mirror the same data in
 * both `content` and `structuredContent`, because clients may add both to the
 * model context.
 */
export function toolResult(data: Record<string, unknown>, isError = false): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    isError,
  };
}

export function errorResult(error: unknown): CallToolResult {
  const message = error instanceof Error ? error.message : String(error);
  return toolResult({ kind: "error", code: "operationFailed", message }, true);
}
