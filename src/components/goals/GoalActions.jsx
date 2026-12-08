"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRowPopover } from "@/hooks/useRowPopover";

export default function GoalActions({ goal, onEdit, disabled = false }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef(null), menu = useRef(null);
  const id = useId();
  const style = useRowPopover(open, trigger, menu);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    const outside = (e) => {
      if (!menu.current?.contains(e.target) && !trigger.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key === "Escape" || e.key === "Tab") {
        e.preventDefault(); e.stopPropagation();
        setOpen(false); trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", outside); window.removeEventListener("keydown", key, true); };
  }, [open]);
  return <>
    <button ref={trigger} type="button" disabled={disabled} aria-label={`Options for ${goal.outcome}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={(e) => { e.stopPropagation(); setOpen(!open); }} className="rounded-lg px-2 py-1 text-fg-muted hover:text-fg hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40">
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" /></svg>
    </button>
    {open && createPortal(<div ref={menu} id={id} role="menu" aria-label="Goal actions" style={style} onClick={(e) => e.stopPropagation()} className="z-[9999] w-40 rounded-xl border border-edge bg-surface p-1.5 shadow-xl">
      <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit(goal); }} className="w-full rounded-lg px-3 py-2 text-left text-sm text-fg hover:bg-surface-hover focus:bg-primary-soft focus:text-primary outline-none">Edit goal</button>
    </div>, document.body)}
  </>;
}
