"use client";

// The notebook's navigation, always on screen (no menu to open first):
//   SectionRow     Notes · Saved · Quotes (label under the icon), the three
//                  places of the notebook, and the search: an icon that opens
//                  a search box in the same row (desktop column and phone).
//   NotesModeBar   inside Notes: All notes | Brain (two ways to see the same
//                  notes; All notes holds the folders too) and the saved
//                  custom views as chips.
// Both read and move `?view=` through the workspace's selectView().

import React, { useEffect, useRef, useState } from "react";
import {
  IconBrain,
  IconEdit,
  IconFolder,
  IconPlus,
  IconPosts,
  IconQuote,
  IconNote,
  IconSearch,
  IconSidebar,
  IconX,
  IconTrash,
  IconViews,
  PopoverMenu,
} from "@/components/notebook/notebookUi";

/** `?view=` → the section it belongs to. Old links (posts, bookmarks) open Saved. */
export function sectionOf(mode) {
  if (mode === "quotes") return "quotes";
  if (mode === "saved") return "saved";
  return "notes";
}

const SECTIONS = [
  { key: "notes", label: "Notes", Icon: IconNote },
  { key: "saved", label: "Saved", Icon: IconPosts, count: "saved" },
  { key: "quotes", label: "Quotes", Icon: IconQuote, count: "quotes" },
];

/**
 * Notes · Saved · Quotes with the label under each icon, then the search
 * icon. Open, the search box takes the row and the sections shrink to icons;
 * it stays open while there is text. `extra` sits at the end (the desktop
 * column's fold button). Typing from Saved or Quotes searches the notes.
 */
export function SectionRow({ section, counts = {}, onSelect, search = "", onSearch, extra = null, className = "" }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);
  const expanded = open || !!search;
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  const close = () => {
    onSearch("");
    setOpen(false);
  };
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <div role="tablist" aria-label="Notebook sections" className={`${expanded ? "flex" : "flex-1 grid grid-cols-3"} gap-0.5 p-0.5 rounded-xl bg-surface-2/80 border border-edge`}>
        {SECTIONS.map((s) => {
          const active = section === s.key;
          const n = s.count ? counts[s.count] : null;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={expanded ? s.label : undefined}
              title={expanded ? s.label : undefined}
              onClick={() => onSelect(s.key)}
              className={`relative flex flex-col items-center justify-center rounded-lg ${expanded ? "px-2 py-1.5" : "px-1 pt-1.5 pb-1"} transition-colors ${
                active ? "bg-surface text-primary shadow-sm" : "text-fg-muted hover:text-fg"
              }`}
            >
              <span className="relative">
                <s.Icon className="w-[18px] h-[18px]" />
                {n && !expanded ? (
                  <span className="absolute -top-1.5 left-full -ml-1 px-1 rounded-full bg-surface-2 border border-edge text-[9px] leading-[13px] tabular-nums text-fg-subtle font-medium">
                    {n > 99 ? "99+" : n}
                  </span>
                ) : null}
              </span>
              {expanded ? null : <span className="mt-0.5 text-[11px] font-semibold leading-none">{s.label}</span>}
            </button>
          );
        })}
      </div>
      {expanded ? (
        <label className="relative flex-1 min-w-0">
          <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle pointer-events-none" />
          <input
            ref={inputRef}
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && close()}
            onBlur={() => !search && setOpen(false)}
            placeholder="Search notes…"
            aria-label="Search notes"
            className="w-full h-[38px] pl-8 pr-8 rounded-xl bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus [&::-webkit-search-cancel-button]:appearance-none"
          />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={close}
            aria-label="Close the search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-fg-subtle hover:text-fg"
          >
            <IconX className="w-3.5 h-3.5" />
          </button>
        </label>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search notes"
          title="Search notes"
          className="shrink-0 h-[42px] w-10 grid place-items-center rounded-xl border border-edge bg-surface-2/80 text-fg-muted hover:text-fg transition-colors"
        >
          <IconSearch className="w-[18px] h-[18px]" />
        </button>
      )}
      {extra}
    </div>
  );
}

/** The desktop column folded away: the three sections as icons, and a button to open it again. */
export function SectionRail({ section, counts = {}, onSelect, onExpand }) {
  return (
    <div className="flex flex-col items-center gap-1 py-3">
      <button
        type="button"
        onClick={onExpand}
        aria-label="Show the notebook column"
        title="Show the column"
        className="p-2 rounded-lg text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors"
      >
        <IconSidebar className="w-4 h-4" />
      </button>
      <div className="w-6 border-t border-edge my-1" />
      {SECTIONS.map((s) => {
        const active = section === s.key;
        const n = s.count ? counts[s.count] : null;
        return (
          <button
            key={s.key}
            type="button"
            onClick={() => onSelect(s.key)}
            aria-label={n ? `${s.label} (${n})` : s.label}
            aria-pressed={active}
            title={s.label}
            className={`p-2 rounded-lg transition-colors ${active ? "bg-primary-soft text-primary" : "text-fg-muted hover:text-fg hover:bg-surface-hover"}`}
          >
            <s.Icon className="w-4 h-4" />
          </button>
        );
      })}
    </div>
  );
}

// ?view=notes (the old flat List) opens All notes too.
const MODES = [
  { key: "folders", label: "All notes", Icon: IconFolder },
  { key: "brain", label: "Brain", Icon: IconBrain },
];

/**
 * All notes | Brain, then the saved views as chips (each with its own
 * edit/delete menu); no row at all without saved views. A new view is made from
 * the Notes header's "+ New" menu. `actions` is extra buttons on the right of
 * the mode row (the phone's search and folder-tree buttons).
 */
export function NotesModeBar({ activeViewKey, views = [], onSelectView, onNewView, onEditView, onDeleteView, actions = null, className = "" }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex items-center gap-2">
        <div role="radiogroup" aria-label="Show notes as" className="flex-1 grid grid-cols-2 gap-0.5 p-0.5 rounded-lg bg-surface-2/80 border border-edge">
          {MODES.map((m) => {
            const active = activeViewKey === m.key;
            return (
              <button
                key={m.key}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onSelectView(m.key)}
                className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold transition-colors ${
                  active ? "bg-primary-soft text-primary" : "text-fg-muted hover:text-fg"
                }`}
              >
                <m.Icon className="w-3.5 h-3.5 shrink-0" />
                {m.label}
              </button>
            );
          })}
        </div>
        {actions}
      </div>
      {views.length ? <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-0.5 px-0.5" aria-label="Saved views">
        {views.map((v) => {
          const active = activeViewKey === `v:${v.id}`;
          return (
            <span
              key={v.id}
              className={`group shrink-0 inline-flex items-center rounded-full border text-xs font-medium transition-colors ${
                active ? "bg-primary-soft border-primary/40 text-primary" : "bg-surface-2 border-edge text-fg-muted hover:text-fg"
              }`}
            >
              <button type="button" onClick={() => onSelectView(`v:${v.id}`)} aria-pressed={active} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 max-w-[11rem]">
                <IconViews className="w-3 h-3 shrink-0" />
                <span className="truncate">{v.name}</span>
              </button>
              <PopoverMenu
                label={`Options for ${v.name}`}
                className="mr-0.5 !p-0.5"
                items={[
                  { label: "Edit view", Icon: IconEdit, onClick: () => onEditView(v) },
                  { label: "Delete view", Icon: IconTrash, danger: true, onClick: () => onDeleteView(v) },
                ]}
              />
            </span>
          );
        })}
      </div> : null}
    </div>
  );
}
