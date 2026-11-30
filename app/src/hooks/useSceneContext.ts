import { useWorkspaceSchemas } from "../lib/schema/WorkspaceSchemaProvider";
import { scenePathForScript } from "../lib/scriptTitle";
import { useEntity } from "./useEntity";

/** Read-only scene metadata for a script editor; never a second editable copy. */
export function useSceneContext(scriptPath: string | null) {
  const { scene: sceneSchema } = useWorkspaceSchemas();
  const scenePath = scenePathForScript(scriptPath);
  const scene = useEntity(scenePath, sceneSchema, { readOnly: true });
  return { isScript: scenePath !== null, scenePath, scene };
}
