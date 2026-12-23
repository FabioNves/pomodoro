"use client";

/*
 * Areas navigation: Overview · Timeline · the areas, nested in the Operations
 * (admins: the areas alone, since "Areas" itself opens the Timeline's Areas level)
 * sidebar under "Areas" (picked 2026-12-22 over a bar and a tab row). Phones
 * have no sidebar, so they get the same items as a row of tabs.
 */

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { IconArea, areaText } from "@/components/areas/AreaIcons";

// The Operations sidebar keeps this slot open under "Areas" (operations/page.js).
export const SUBNAV_SLOT = "operations-subnav";

// An area is marked by its icon in its colour.
function Dot({ area }) {
  return <IconArea className={`w-3.5 h-3.5 shrink-0 ${areaText(area?.headerColor)}`} />;
}

function Plus({ className = "w-3.5 h-3.5" }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

/* ── phones: a tab per area ────────────────────────── */

function TabsNav({ view, areas, selectedId, onView, onArea, onNewArea, showOverview = true, showTimeline = true, className = "" }) {
  const stripRef = useRef(null);
  // Keep the open tab in sight when the strip scrolls (phones, many areas).
  useEffect(() => {
    const strip = stripRef.current;
    const on = strip?.querySelector('[aria-selected="true"]');
    if (!strip || !on) return;
    const s = strip.getBoundingClientRect();
    const r = on.getBoundingClientRect();
    if (r.left < s.left || r.right > s.right) strip.scrollLeft += r.left - s.left - 24;
  }, [view, selectedId]);

  const tab = (active) =>
    `h-10 shrink-0 inline-flex items-center gap-2 px-3 -mb-px border-b-2 text-[13px] font-medium whitespace-nowrap transition-colors ${
      active ? "border-primary text-fg" : "border-transparent text-fg-muted hover:text-fg hover:border-edge"
    }`;

  return (
    <div
      ref={stripRef}
      className={`flex items-stretch border-b border-edge overflow-x-auto [scrollbar-width:none] ${className}`}
      role="tablist"
      aria-label="Areas view"
      data-testid="areas-nav-2"
    >
      {showOverview ? (
        <button type="button" role="tab" aria-selected={view === "overview"} className={tab(view === "overview")} onClick={() => onView("overview")}>
          Overview
        </button>
      ) : null}
      {showTimeline ? (
        <>
          <button type="button" role="tab" aria-selected={view === "plan"} className={tab(view === "plan")} onClick={() => onView("plan")}>
            Timeline
          </button>
          <span className="w-px h-4 self-center mx-1.5 bg-edge shrink-0" aria-hidden />
        </>
      ) : null}
      {areas.map((a) => {
        const on = view === "area" && String(a._id) === selectedId;
        return (
          <button key={a._id} type="button" role="tab" aria-selected={on} className={tab(on)} onClick={() => onArea(String(a._id))}>
            <Dot area={a} />
            <span className="max-w-[11rem] truncate">{a.name}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onNewArea}
        aria-label="New area"
        title="New area"
        className="h-10 shrink-0 inline-flex items-center px-2.5 -mb-px border-b-2 border-transparent text-fg-subtle hover:text-fg"
      >
        <Plus />
      </button>
    </div>
  );
}

/* ── the sidebar ───────────────────────────────────── */

function SidebarNav({ view, areas, selectedId, onView, onArea, onNewArea, showOverview = true, showTimeline = true }) {
  const item = (active) =>
    `relative w-full h-8 flex items-center gap-2.5 pl-3 pr-2 rounded-lg text-[13px] text-left transition-colors ${
      active
        ? "bg-surface-hover text-fg font-medium before:absolute before:-left-[10px] before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-primary"
        : "text-fg-muted hover:bg-surface-hover/50 hover:text-fg"
    }`;
  return (
    <div className="ml-3 pl-2 border-l border-edge space-y-0.5 py-1" data-testid="areas-nav-3" aria-label="Areas view">
      {showOverview ? (
        <button type="button" aria-current={view === "overview" ? "page" : undefined} className={item(view === "overview")} onClick={() => onView("overview")}>
          Overview
        </button>
      ) : null}
      {showTimeline ? (
        <>
          <button type="button" aria-current={view === "plan" ? "page" : undefined} className={item(view === "plan")} onClick={() => onView("plan")}>
            Timeline
          </button>
          <div className="h-px bg-edge mx-2 my-1.5" />
        </>
      ) : null}
      {areas.map((a) => {
        const on = view === "area" && String(a._id) === selectedId;
        return (
          <button key={a._id} type="button" aria-current={on ? "page" : undefined} className={item(on)} onClick={() => onArea(String(a._id))} title={a.name}>
            <Dot area={a} />
            <span className="truncate">{a.name}</span>
          </button>
        );
      })}
      <button type="button" className={`${item(false)} text-fg-subtle`} onClick={onNewArea}>
        <Plus />
        New area
      </button>
    </div>
  );
}

function useSlot(enabled) {
  const [slot, setSlot] = useState(null);
  useEffect(() => {
    setSlot(enabled ? document.getElementById(SUBNAV_SLOT) : null);
  }, [enabled]);
  return slot;
}

export default function AreasNav({ view, areas, selectedId, onView, onArea, onNewArea, showOverview = true, showTimeline = true }) {
  const slot = useSlot(true);
  const props = { view, areas, selectedId, onView, onArea, onNewArea, showOverview, showTimeline };
  return (
    <>
      <TabsNav {...props} className="md:hidden" />
      {slot ? createPortal(<SidebarNav {...props} />, slot) : null}
    </>
  );
}
