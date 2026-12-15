// A sheet from the bottom on the phone and a side panel from tablet width, as the filter panel
// (BR-REC-53). A native <dialog>: focus, Escape and the dimmed background come from the browser.

import { useEffect, useId, useRef, type ReactNode } from "react";

export function Sheet({ open, title, onClose, footer, children }: {
  open: boolean;
  title: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="recipe-filter-panel recipe-sheet"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {open && (
        <div className="recipe-filter-inner">
          <header className="recipe-filter-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="button-ghost" onClick={onClose}>Sluiten</button>
          </header>
          {children}
          {footer && <footer className="recipe-filter-foot">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}
