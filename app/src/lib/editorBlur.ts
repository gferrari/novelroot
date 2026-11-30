/**
 * Blur is a save boundary, except when focus is merely moving inside the editor
 * or into a confirmation/Lectura control that owns the next decision.
 */
export function shouldFlushEditorBlur(
  currentTarget: HTMLElement,
  relatedTarget: EventTarget | null,
): boolean {
  if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return false;
  if (
    relatedTarget instanceof Element &&
    relatedTarget.closest('[role="alertdialog"], [data-autosave-ignore-blur]')
  ) {
    return false;
  }
  return true;
}
