export type UnsavedLeavePrompt = {
  title: string;
  body: string;
  confirmLabel: string;
  tone: "danger";
};

type LeaveEditor = {
  dirty: boolean;
  cancel: () => void;
  discard: () => void;
  wait: () => Promise<unknown>;
  reload: () => Promise<void>;
};

/** Lectura never saves or silently discards a dirty editable buffer. */
export async function leaveEditableMode(
  editor: LeaveEditor,
  confirm: (prompt: UnsavedLeavePrompt) => Promise<boolean>,
  prompt: UnsavedLeavePrompt,
): Promise<boolean> {
  if (!editor.dirty) {
    editor.cancel();
    editor.discard();
    return true;
  }
  if (!(await confirm(prompt))) return false;
  editor.cancel();
  editor.discard();
  await editor.wait();
  await editor.reload();
  return true;
}
