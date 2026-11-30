import { describe, expect, it } from "vitest";
import {
  ModalFocusStack,
  initialModalFocus,
  modalFocusableElements,
  nextModalFocus,
} from "./modalFocus";

function element(tabIndex = 0, attributes: Record<string, string> = {}): HTMLElement {
  return {
    tabIndex,
    hasAttribute: (name: string) => Object.prototype.hasOwnProperty.call(attributes, name),
    getAttribute: (name: string) => attributes[name] ?? null,
  } as unknown as HTMLElement;
}

function root(elements: HTMLElement[]): ParentNode {
  return { querySelectorAll: () => elements } as unknown as ParentNode;
}

describe("AUD-021 modal focus helpers", () => {
  it("selects visible enabled tabbable elements and prefers autofocus", () => {
    const first = element();
    const preferred = element(0, { autofocus: "" });
    const hidden = element(0, { hidden: "" });
    const ariaHidden = element(0, { "aria-hidden": "true" });
    const minusOne = element(-1, { tabindex: "-1" });
    const focusable = modalFocusableElements(root([first, preferred, hidden, ariaHidden, minusOne]));
    expect(focusable).toEqual([first, preferred]);
    expect(initialModalFocus(root(focusable))).toBe(preferred);
  });

  it("wraps Tab and Shift+Tab and redirects focus from outside", () => {
    const first = element();
    const second = element();
    const third = element();
    const elements = [first, second, third];
    expect(nextModalFocus(third, elements, false)).toBe(first);
    expect(nextModalFocus(first, elements, true)).toBe(third);
    expect(nextModalFocus(element(), elements, false)).toBe(first);
    expect(nextModalFocus(element(), elements, true)).toBe(third);
    expect(nextModalFocus(first, [], false)).toBeNull();
  });

  it("keeps only the top nested modal active", () => {
    const stack = new ModalFocusStack();
    const parent = Symbol("parent");
    const child = Symbol("child");
    stack.push(parent);
    expect(stack.top()).toBe(parent);
    stack.push(child);
    expect(stack.top()).toBe(child);
    expect(stack.remove(parent)).toBe(false);
    expect(stack.top()).toBe(child);
    expect(stack.remove(child)).toBe(true);
    expect(stack.top()).toBeNull();
    stack.push(parent);
    stack.push(child);
    expect(stack.remove(child)).toBe(true);
    expect(stack.top()).toBe(parent);
  });
});
