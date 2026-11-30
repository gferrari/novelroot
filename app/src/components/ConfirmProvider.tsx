import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle } from "lucide-react";
import { useI18n } from "../i18n/useI18n";
import { useModalFocus } from "../hooks/useModalFocus";

export type ConfirmOptions = {
  title: string;
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
};

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

type PendingConfirm = {
  options: ConfirmOptions;
  resolve: (value: boolean) => void;
};

const ConfirmContext = createContext<ConfirmFn | null>(null);

export function useConfirm(): ConfirmFn {
  const value = useContext(ConfirmContext);
  if (!value) {
    throw new Error("useConfirm must be used inside ConfirmProvider");
  }
  return value;
}

function ConfirmDialog({
  options,
  onAnswer,
}: {
  options: ConfirmOptions;
  onAnswer: (value: boolean) => void;
}) {
  const { t } = useI18n();
  const dialogRef = useModalFocus(() => onAnswer(false));
  return (
    <section
      ref={dialogRef}
      className={`confirm-dialog confirm-dialog--${options.tone ?? "default"}`}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-body"
    >
      <div className="confirm-dialog__icon" aria-hidden="true">
        <AlertTriangle size={18} />
      </div>
      <h2 className="confirm-dialog__title" id="confirm-dialog-title">
        {options.title}
      </h2>
      <p className="confirm-dialog__body" id="confirm-dialog-body">
        {options.body}
      </p>
      <div className="confirm-dialog__actions">
        <button
          type="button"
          className="btn"
          onClick={() => onAnswer(false)}
        >
          {options.cancelLabel ?? t.common.cancel}
        </button>
        <button
          type="button"
          className={`btn ${
            options.tone === "danger" ? "btn--danger" : "btn--primary"
          }`}
          onClick={() => onAnswer(true)}
        >
          {options.confirmLabel ?? t.common.confirm}
        </button>
      </div>
    </section>
  );
}

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const pendingRef = useRef<PendingConfirm | null>(null);

  const confirm = useCallback<ConfirmFn>(
    (options) =>
      new Promise<boolean>((resolve) => {
        // A second request supersedes the first; never leave a promise hanging.
        pendingRef.current?.resolve(false);
        const next = { options, resolve };
        pendingRef.current = next;
        setPending(next);
      }),
    [],
  );

  const answer = useCallback((value: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.resolve(value);
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) answer(false);
          }}
        >
          <ConfirmDialog options={pending.options} onAnswer={answer} />
        </div>
      )}
    </ConfirmContext.Provider>
  );
}
