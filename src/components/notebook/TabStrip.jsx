"use client";

// A note's tabs as a strip under its title (phones), one tap to switch:
// the top-level tabs in one scrollable row; when the open tab (or its parent)
// has subtabs, they get a smaller row underneath (and the third level a row
// under that). A tab with subtabs shows ▸. The open tab carries a "…" menu
// with everything the outline offers (rename, add subtab, reorder, nest,
// un-nest, delete); "+" at the end of a row adds a tab at that level.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { orderedTabs, tabChildren } from "@/lib/notebook/tree";
import { tabMenuItems } from "@/components/notebook/DocumentTabs";
import { IconChevronRight, IconPlus, InlineInput, PopoverMenu } from "@/components/notebook/notebookUi";

function Row({ level, items, parentId, activePath, activeTabId, byId, tabs, ctx }) {
  const rowRef = useRef(null);
  useEffect(() => {
    const el = rowRef.current?.querySelector("[data-on='true']");
    el?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeTabId]);
  return (
    <div
      ref={rowRef}
      role="tablist"
      aria-label={level === 0 ? "Tabs" : "Subtabs"}
      className={`flex items-center gap-1 overflow-x-auto [scrollbar-width:none] px-3 ${level ? "pt-1" : "pt-1.5"}`}
    >
      {level ? <span className="shrink-0 text-fg-subtle pl-1" aria-hidden>↳</span> : null}
      {items.map((raw) => {
        const tab = byId.get(raw.id) || raw;
        const onPath = activePath.includes(tab.id);
        const isActive = tab.id === activeTabId;
        const kids = tabChildren(tabs, tab.id).length;
        const renaming = ctx.renaming === tab.id;
        return (
          <span
            key={tab.id}
            data-on={onPath ? "true" : "false"}
            className={`shrink-0 inline-flex items-center rounded-full border transition-colors ${level ? "text-[11px]" : "text-xs"} ${
              onPath ? "bg-primary-soft border-primary/40 text-primary font-semibold" : "bg-surface-2 border-edge text-fg-muted hover:text-fg"
            }`}
          >
            {renaming ? (
              <InlineInput
                value={tab.title}
                maxLength={120}
                className="w-32 px-1"
                onCommit={(title) => {
                  ctx.setRenaming(null);
                  ctx.onRename(tab.id, title);
                }}
                onCancel={() => ctx.setRenaming(null)}
              />
            ) : (
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => ctx.onSelect(tab.id)}
                onDoubleClick={() => ctx.setRenaming(tab.id)}
                className={`inline-flex items-center gap-0.5 max-w-[12rem] ${level ? "px-2 py-0.5" : "px-2.5 py-1"} ${isActive ? "pr-0.5" : ""}`}
              >
                <span className="truncate">{tab.title}</span>
                {kids ? <IconChevronRight className="w-3 h-3 shrink-0 opacity-70" aria-label={`${kids} subtabs`} /> : null}
              </button>
            )}
            {isActive && !renaming ? (
              <PopoverMenu
                label={`Options for ${tab.title}`}
                className="mr-0.5 !p-0.5"
                items={tabMenuItems(tabs, tab, {
                  onRename: () => ctx.setRenaming(tab.id),
                  onAdd: ctx.onAdd,
                  onMove: ctx.onMove,
                  onDelete: ctx.onDelete,
                })}
              />
            ) : null}
          </span>
        );
      })}
      <button
        type="button"
        onClick={() => ctx.onAdd(parentId)}
        aria-label={level ? "Add subtab" : "Add tab"}
        title={level ? "Add subtab" : "Add tab"}
        className="shrink-0 p-1 rounded-full border border-dashed border-edge-strong text-fg-muted hover:text-fg hover:border-fg-subtle transition-colors"
      >
        <IconPlus className="w-3 h-3" />
      </button>
    </div>
  );
}

export default function TabStrip({ tabs, activeTabId, onSelect, onAdd, onRename, onMove, onDelete, className = "" }) {
  const [renaming, setRenaming] = useState(null);
  const byId = useMemo(() => new Map(orderedTabs(tabs).map((t) => [t.id, t])), [tabs]);
  // The open tab and its ancestors, top level first.
  const activePath = useMemo(() => {
    const path = [];
    let id = activeTabId;
    while (id && byId.has(id) && path.length < 5) {
      path.unshift(id);
      id = byId.get(id).parent || null;
    }
    return path;
  }, [activeTabId, byId]);
  const ctx = { onSelect, onAdd, onRename, onMove, onDelete, renaming, setRenaming };
  const rows = [{ parentId: null, items: tabChildren(tabs, null) }];
  for (const id of activePath) {
    const kids = tabChildren(tabs, id);
    if (kids.length) rows.push({ parentId: id, items: kids });
  }
  return (
    <div className={`pb-2 ${className}`}>
      {rows.slice(0, 3).map((row, level) => (
        <Row key={row.parentId || "top"} level={level} items={row.items} parentId={row.parentId} activePath={activePath} activeTabId={activeTabId} byId={byId} tabs={tabs} ctx={ctx} />
      ))}
    </div>
  );
}
