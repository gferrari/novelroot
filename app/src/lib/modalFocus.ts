export const MODAL_FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "a[href]",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(",");

function isFocusable(element: HTMLElement): boolean {
  return !element.hasAttribute("disabled") &&
    !element.hasAttribute("hidden") &&
    element.getAttribute("aria-hidden") !== "true" &&
    element.tabIndex >= 0;
}

export function modalFocusableElements(root: ParentNode): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(MODAL_FOCUSABLE_SELECTOR))
    .filter(isFocusable);
}

export function initialModalFocus(root: ParentNode): HTMLElement | null {
  const elements = modalFocusableElements(root);
  return elements.find((element) => element.hasAttribute("autofocus")) ?? elements[0] ?? null;
}

export function nextModalFocus(
  active: HTMLElement | null,
  elements: readonly HTMLElement[],
  shift: boolean,
): HTMLElement | null {
  if (elements.length === 0) return null;
  if (!active) return shift ? elements[elements.length - 1] : elements[0];
  const index = elements.indexOf(active);
  if (index < 0) return shift ? elements[elements.length - 1] : elements[0];
  return elements[(index + (shift ? -1 : 1) + elements.length) % elements.length];
}

/** Nested dialogs only respond to Escape/Tab when they are the top modal. */
export class ModalFocusStack {
  private readonly ids: symbol[] = [];

  push(id: symbol): void {
    this.remove(id);
    this.ids.push(id);
  }

  remove(id: symbol): boolean {
    const index = this.ids.lastIndexOf(id);
    if (index < 0) return false;
    const wasTop = index === this.ids.length - 1;
    this.ids.splice(index, 1);
    return wasTop;
  }

  top(): symbol | null {
    return this.ids[this.ids.length - 1] ?? null;
  }
}
