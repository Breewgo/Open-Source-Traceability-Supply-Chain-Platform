"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  description?: ReactNode;
  busy?: boolean;
  wide?: boolean;
  confirmation?: boolean;
  returnFocusTo?: HTMLElement | null;
};

export default function AdminFormDialog({
  title, onClose, children, description, busy, wide, confirmation, returnFocusTo,
}: Props) {
  const titleId = useId();
  const descriptionId = `${titleId}-description`;
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current!;
    const opener = returnFocusTo ?? document.activeElement;
    element.showModal();
    heading.current?.focus();
    return () => {
      element.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [returnFocusTo]);

  return (
    <dialog ref={dialog} aria-labelledby={titleId} aria-modal="true" role={confirmation ? "alertdialog" : undefined}
      aria-describedby={description ? descriptionId : undefined}
      className={`m-auto max-h-[calc(100dvh_-_2rem)] w-[calc(100%_-_2rem)] overflow-auto overscroll-contain rounded-xl
        bg-white p-0 text-gray-900 shadow-xl backdrop:bg-black/50 print:hidden ${wide ? "max-w-5xl" : "max-w-2xl"}`}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
        <h2 id={titleId} ref={heading} tabIndex={-1} className="min-w-0 break-words text-xl font-bold outline-none">
          {title}
        </h2>
        <button type="button" aria-label="Close" disabled={busy} onClick={onClose}
          className="grid size-8 shrink-0 place-items-center rounded-md text-xl leading-none hover:bg-gray-100 disabled:opacity-50">
          ×
        </button>
      </header>
      <div className="p-4 sm:p-6">
        {description && <div id={descriptionId}>{description}</div>}
        {children}
      </div>
    </dialog>
  );
}
