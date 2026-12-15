// A confirmation in the app's own style instead of the browser's confirm() (UX report UC07):
// a native <dialog> (focus, Escape and the dimmed background come from the browser), with the
// safe choice focused first. `ask` returns a promise, so it reads like confirm().

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  /** The button that does it, e.g. "Weggooien". */
  confirm: string;
  /** The button that keeps things as they are, e.g. "Verder bewerken". */
  cancel?: string;
  /** Red confirm button for something that removes your work. */
  destructive?: boolean;
}

type Open = ConfirmOptions & { resolve: (value: boolean) => void };

export function useConfirm() {
  const [open, setOpen] = useState<Open | null>(null);
  const ask = useCallback((options: ConfirmOptions) => new Promise<boolean>((resolve) => {
    setOpen((current) => {
      current?.resolve(false);
      return { ...options, resolve };
    });
  }), []);
  const answer = (value: boolean) => {
    open?.resolve(value);
    setOpen(null);
  };
  const dialog = <ConfirmDialog options={open} onAnswer={answer} />;
  return { ask, dialog };
}

function ConfirmDialog({ options, onAnswer }: { options: ConfirmOptions | null; onAnswer: (value: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (options && !dialog.open) {
      dialog.showModal();
      cancelRef.current?.focus();
    }
    if (!options && dialog.open) dialog.close();
  }, [options]);

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby={titleId}
      aria-describedby={options?.message ? textId : undefined}
      onCancel={(event) => { event.preventDefault(); onAnswer(false); }}
      onClick={(event) => { if (event.target === event.currentTarget) onAnswer(false); }}
    >
      {options && (
        <div className="confirm-inner">
          <h2 id={titleId}>{options.title}</h2>
          {options.message && <div id={textId} className="confirm-text">{options.message}</div>}
          <div className="confirm-actions">
            <button ref={cancelRef} type="button" className="button-ghost" onClick={() => onAnswer(false)}>{options.cancel ?? "Annuleren"}</button>
            <button type="button" className={options.destructive ? "button-primary is-danger" : "button-primary"} onClick={() => onAnswer(true)}>{options.confirm}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
