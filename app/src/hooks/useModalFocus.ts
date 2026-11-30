import { useEffect, useRef } from "react";
import {
  ModalFocusStack,
  initialModalFocus,
  modalFocusableElements,
  nextModalFocus,
} from "../lib/modalFocus";

const modalStack = new ModalFocusStack();

function setBackgroundInert(active: boolean): void {
  const background = document.querySelector<HTMLElement>(".app");
  if (!background) return;
  background.inert = active;
  if (active) background.setAttribute("aria-hidden", "true");
  else background.removeAttribute("aria-hidden");
}

/** Moves focus into a modal, traps Tab, handles Escape and restores the trigger. */
export function useModalFocus<T extends HTMLElement>(onEscape: () => void) {
  const ref = useRef<T>(null);
  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const idRef = useRef(Symbol("modal"));
  const returnFocusRef = useRef<HTMLElement | null>(null);
  if (returnFocusRef.current === null && typeof document !== "undefined") {
    const active = document.activeElement;
    if (active instanceof HTMLElement) returnFocusRef.current = active;
  }

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    modalStack.push(idRef.current);
    setBackgroundInert(true);
    initialModalFocus(element)?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (modalStack.top() !== idRef.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        escapeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = modalFocusableElements(element);
      const next = nextModalFocus(document.activeElement as HTMLElement | null, elements, event.shiftKey);
      if (!next) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      next.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      const wasTop = modalStack.remove(idRef.current);
      setBackgroundInert(modalStack.top() !== null);
      if (wasTop && returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
    };
  }, []);

  return ref;
}
