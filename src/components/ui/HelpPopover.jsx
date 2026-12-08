"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRowPopover } from "@/hooks/useRowPopover";

// Match the app's floating dropdowns, including when the trigger is inside
// an overflow-clipped modal. Escape dismisses only this help layer.
export default function HelpPopover({ label, title, children }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const id = useId();
  const style = useRowPopover(open, triggerRef, panelRef);
  const close = () => { setOpen(false); triggerRef.current?.focus(); };

  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus({ preventScroll: true });
    const outside = (e) => {
      if (!panelRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) setOpen(false);
    };
    const keydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    // Capture before the underlying modal's document-level Escape handler.
    window.addEventListener("keydown", keydown, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", keydown, true);
    };
  }, [open]);

  return <>
    <button ref={triggerRef} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((value) => !value)} className="shrink-0 rounded-lg border border-edge px-2.5 py-1.5 text-sm font-medium text-fg-muted hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary">?</button>
    {open && createPortal(
      <div ref={panelRef} id={id} role="dialog" aria-label={title} tabIndex={-1} style={style} className="z-[9999] w-96 rounded-xl border border-edge bg-surface text-fg shadow-xl outline-none [scrollbar-width:thin]">
        <div className="flex items-center justify-between gap-3 border-b border-edge px-4 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button type="button" aria-label="Close help" onClick={close} className="rounded-lg p-1 text-fg-subtle hover:bg-surface-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-primary">✕</button>
        </div>
        <div className="p-4">{children}</div>
      </div>, document.body,
    )}
  </>;
}
