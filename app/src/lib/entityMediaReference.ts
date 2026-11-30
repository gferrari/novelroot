import type { EntityEditor } from "../hooks/useEntity";

/** Assigning Media is an ordinary entity edit and must keep mtime conflict detection. */
export async function assignEntityMediaReference(
  editor: Pick<EntityEditor, "values" | "setValue" | "save">,
  key: string,
  value: string,
): Promise<void> {
  const next = { ...editor.values, [key]: value };
  editor.setValue(key, value);
  await editor.save(false, next);
}
