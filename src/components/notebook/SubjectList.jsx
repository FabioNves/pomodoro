"use client";

// The subjects in the notebook column, under the folders. A subject is a
// topic, not a place: opening one lists every note tagged with it (All notes
// filtered by the subject), "+" makes a new one on the spot and opens it, and
// a note dropped on a subject gets the subject without moving. Folders stay
// for places (areas, and what is really filed).

import React, { useEffect, useMemo, useState } from "react";
import { DRAG_TYPE } from "@/components/notebook/FolderTree";
import {
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconNotePlus,
  IconPlus,
  IconSparkle,
  IconTrash,
  InlineInput,
  PopoverMenu,
  SubjectDot,
} from "@/components/notebook/notebookUi";

const menuClass = "opacity-0 group-hover:opacity-100 aria-expanded:opacity-100 focus-visible:opacity-100";
const FOLD_KEY = "notebook:subjects-folded";

function canDrop(e) {
  return Array.from(e.dataTransfer?.types || []).includes(DRAG_TYPE);
}

function readPayload(e) {
  try {
    return JSON.parse(e.dataTransfer.getData(DRAG_TYPE) || "null");
  } catch {
    return null;
  }
}

export default function SubjectList({
  subjects,
  docs,
  activeSubject = null,
  onOpenSubject,
  onAddSubject,
  onRenameSubject,
  onDeleteSubject,
  onTagDoc,
  onCreateDoc,
  // Set when the reader has AI notes: opens the outline for a subject.
  onPlanSubject = null,
}) {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(FOLD_KEY) === "1") setFolded(true);
    } catch {
      /* private mode */
    }
  }, []);
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [dropOn, setDropOn] = useState(null);

  const counts = useMemo(() => {
    const out = new Map();
    for (const d of docs) for (const s of d.subjects || []) out.set(s, (out.get(s) || 0) + 1);
    return out;
  }, [docs]);

  const toggleFold = () => {
    const next = !folded;
    setFolded(next);
    try {
      localStorage.setItem(FOLD_KEY, next ? "1" : "0");
    } catch {
      /* private mode */
    }
  };

  const add = async (name) => {
    setAdding(false);
    const created = await onAddSubject(name);
    if (created) onOpenSubject(created.name);
  };

  const drop = (e, name) => {
    if (!canDrop(e)) return;
    e.preventDefault();
    setDropOn(null);
    const payload = readPayload(e);
    if (payload?.kind === "doc") onTagDoc(payload.id, name);
  };

  return (
    <section>
      <div className="flex items-center justify-between gap-2 px-2 mb-1">
        <button
          type="button"
          onClick={toggleFold}
          aria-expanded={!folded}
          className="inline-flex items-center gap-1 text-xs font-semibold text-fg-muted hover:text-fg transition-colors"
        >
          {folded ? <IconChevronRight className="w-3 h-3" /> : <IconChevronDown className="w-3 h-3" />}
          Subjects
        </button>
        <button
          type="button"
          onClick={() => {
            if (folded) toggleFold();
            setAdding(true);
          }}
          aria-label="New subject"
          title="New subject"
          className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors"
        >
          <IconPlus className="w-4 h-4" />
        </button>
      </div>

      {folded ? null : (
        <div className="space-y-0.5">
          {subjects.map((s) => {
            const active = activeSubject === s.name;
            const count = counts.get(s.name) || 0;
            if (renaming === s.name) {
              return (
                <div key={s.name} className="flex items-center gap-2 px-2 py-1">
                  <SubjectDot color={s.color} />
                  <InlineInput
                    value={s.name}
                    maxLength={40}
                    className="flex-1 min-w-0"
                    onCommit={(next) => {
                      setRenaming(null);
                      if (next && next !== s.name) onRenameSubject(s.name, next);
                    }}
                    onCancel={() => setRenaming(null)}
                  />
                </div>
              );
            }
            return (
              <div
                key={s.name}
                role="button"
                tabIndex={0}
                aria-current={active ? "true" : undefined}
                onClick={() => onOpenSubject(s.name)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onOpenSubject(s.name);
                }}
                onDragOver={(e) => {
                  if (!canDrop(e)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  if (dropOn !== s.name) setDropOn(s.name);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) setDropOn(null);
                }}
                onDrop={(e) => drop(e, s.name)}
                className={`group flex items-center gap-2 rounded-lg pl-2.5 pr-1 py-1 text-sm cursor-pointer transition-colors ${
                  dropOn === s.name
                    ? "bg-primary-soft ring-2 ring-focus/40 text-fg"
                    : active
                      ? "bg-primary-soft text-primary font-semibold"
                      : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                <SubjectDot color={s.color} />
                <span className="flex-1 min-w-0 truncate">{s.name}</span>
                {count ? <span className="text-[10px] tabular-nums text-fg-subtle group-hover:hidden">{count}</span> : null}
                <PopoverMenu
                  label={`Options for ${s.name}`}
                  className={menuClass}
                  items={[
                    { label: "New note here", Icon: IconNotePlus, onClick: () => onCreateDoc(s.name) },
                    onPlanSubject ? { label: "Plan with AI…", Icon: IconSparkle, onClick: () => onPlanSubject(s.name) } : null,
                    { label: "Rename", Icon: IconEdit, onClick: () => setRenaming(s.name) },
                    { divider: true },
                    { label: "Remove subject", Icon: IconTrash, danger: true, onClick: () => onDeleteSubject(s.name) },
                  ]}
                />
              </div>
            );
          })}
          {adding ? (
            <div className="flex items-center gap-2 px-2 py-1">
              <SubjectDot color={null} />
              <InlineInput
                value=""
                placeholder="Subject name"
                maxLength={40}
                className="flex-1 min-w-0"
                onCommit={(name) => (name.trim() ? add(name.trim()) : setAdding(false))}
                onCancel={() => setAdding(false)}
              />
            </div>
          ) : null}
          {!subjects.length && !adding ? (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="w-full text-left px-2.5 py-1 text-xs text-fg-subtle hover:text-fg transition-colors"
            >
              + Add a subject
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
