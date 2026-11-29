"use client";

// The notebook's navigation, always on screen (no menu to open first):
//   SectionSwitch  Notes · Saved · Quotes, the three places of the notebook.
//   NotesModeBar   inside Notes: List | Folders | Brain (three ways to see the
//                  same notes) and the saved custom views as chips.
// Both read and move `?view=` through the workspace's selectView().

import React from "react";
import {
  IconBrain,
  IconEdit,
  IconFolder,
  IconList,
  IconPlus,
  IconPosts,
  IconQuote,
  IconNote,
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

/** `compact`: the narrow desktop column, without the counts (the labels need the room). */
export function SectionSwitch({ section, counts = {}, onSelect, compact = false, className = "" }) {
  return (
    <div role="tablist" aria-label="Notebook sections" className={`grid grid-cols-3 gap-0.5 p-0.5 rounded-xl bg-surface-2/80 border border-edge ${className}`}>
      {SECTIONS.map((s) => {
        const active = section === s.key;
        const n = s.count && !compact ? counts[s.count] : null;
        return (
          <button
            key={s.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelect(s.key)}
            className={`flex items-center justify-center gap-1.5 rounded-lg ${compact ? "px-1 text-[13px]" : "px-2 text-sm"} py-1.5 font-semibold transition-colors ${
              active ? "bg-surface text-primary shadow-sm" : "text-fg-muted hover:text-fg"
            }`}
          >
            <s.Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{s.label}</span>
            {n ? <span className="text-[10px] tabular-nums text-fg-subtle font-medium">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

const MODES = [
  { key: "notes", label: "List", Icon: IconList },
  { key: "folders", label: "Folders", Icon: IconFolder },
  { key: "brain", label: "Brain", Icon: IconBrain },
];

/**
 * List | Folders | Brain, then the saved views as chips (each with its own
 * edit/delete menu); no row at all without saved views. A new view is made from
 * the Notes header's "+ New" menu. `actions` is extra buttons on the right of
 * the mode row (the phone's search and folder-tree buttons).
 */
export function NotesModeBar({ activeViewKey, views = [], onSelectView, onNewView, onEditView, onDeleteView, actions = null, className = "" }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex items-center gap-2">
        <div role="radiogroup" aria-label="Show notes as" className="flex-1 grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-surface-2/80 border border-edge">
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
