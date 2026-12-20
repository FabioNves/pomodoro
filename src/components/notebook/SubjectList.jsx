"use client";

// The subjects in the notebook column, between Areas and Folders (folded by default). A subject is a
// topic, not a place: opening one lists every note tagged with it (All notes
// filtered by the subject), its chevron shows those notes right here, "+"
// makes a new one on the spot and opens it, and a note dropped on a subject
// gets the subject without moving. Folders stay for places (areas, and what
// is really filed).

import React, { useMemo, useState } from "react";
import { sortDocs } from "@/lib/notebook/tree";
import { DRAG_TYPE } from "@/components/notebook/FolderTree";
import {
  FoldSection,
  IconChevronDown,
  IconChevronRight,
  IconEdit,
  IconNote,
  IconNotePlus,
  IconPlus,
  IconSparkle,
  IconTrash,
  InlineInput,
  PopoverMenu,
  SectionButton,
  SubjectDot,
} from "@/components/notebook/notebookUi";

const menuClass = "opacity-0 group-hover:opacity-100 aria-expanded:opacity-100 focus-visible:opacity-100";
// Folded by default in the column; a new key, so the old "open" choice does not stick.
const FOLD_KEY = "notebook:fold:side-subjects";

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
  openDocId = null,
  onOpenSubject,
  onOpenDoc,
  onAddSubject,
  onRenameSubject,
  onDeleteSubject,
  onTagDoc,
  onCreateDoc,
  // Set when the reader has AI notes: opens the outline for a subject.
  onPlanSubject = null,
}) {
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState(null);
  const [dropOn, setDropOn] = useState(null);
  const [expanded, setExpanded] = useState(() => new Set());

  const notesOf = useMemo(() => {
    const out = new Map();
    for (const d of docs) for (const s of d.subjects || []) out.set(s, [...(out.get(s) || []), d]);
    for (const [k, list] of out) out.set(k, sortDocs(list, "title"));
    return out;
  }, [docs]);

  const toggle = (name) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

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
    <FoldSection
      storageKey={FOLD_KEY}
      title="Subjects"
      forceOpen={adding}
      defaultFolded
      actions={<SectionButton label="New subject" Icon={IconPlus} onClick={() => setAdding(true)} />}
    >
      <div className="space-y-0.5">
        {subjects.map((s) => {
          const active = activeSubject === s.name;
          const notes = notesOf.get(s.name) || [];
          const isOpen = expanded.has(s.name) && notes.length > 0;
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
            <div key={s.name}>
              <div
                role="button"
                tabIndex={0}
                aria-current={active ? "true" : undefined}
                aria-expanded={notes.length ? isOpen : undefined}
                onClick={() => onOpenSubject(s.name)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onOpenSubject(s.name);
                  if (e.key === "ArrowRight" && !isOpen && notes.length) toggle(s.name);
                  if (e.key === "ArrowLeft" && isOpen) toggle(s.name);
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
                className={`group flex items-center gap-1 rounded-lg pl-1 pr-1 py-1 text-sm cursor-pointer transition-colors ${
                  dropOn === s.name
                    ? "bg-primary-soft ring-2 ring-focus/40 text-fg"
                    : active
                      ? "bg-primary-soft text-primary font-semibold"
                      : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={isOpen ? `Hide the notes of ${s.name}` : `Show the notes of ${s.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (notes.length) toggle(s.name);
                  }}
                  className="p-0.5 rounded text-fg-subtle hover:text-fg"
                >
                  {notes.length ? (
                    isOpen ? <IconChevronDown className="w-3.5 h-3.5" /> : <IconChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <span className="block w-3.5 h-3.5" />
                  )}
                </button>
                <SubjectDot color={s.color} className="w-2.5 h-2.5 mx-0.5" />
                <span className="flex-1 min-w-0 truncate">{s.name}</span>
                {notes.length ? <span className="text-[10px] tabular-nums text-fg-subtle group-hover:hidden">{notes.length}</span> : null}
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
              {isOpen ? (
                <div role="group" className="space-y-0.5">
                  {notes.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => onOpenDoc(d.id)}
                      aria-current={openDocId === d.id ? "true" : undefined}
                      className={`w-full flex items-center gap-1.5 rounded-lg pl-7 pr-2 py-1 text-left text-sm transition-colors ${
                        openDocId === d.id ? "bg-primary-soft text-primary font-semibold" : "text-fg-muted hover:bg-surface-hover hover:text-fg"
                      }`}
                    >
                      <IconNote className="w-3.5 h-3.5 shrink-0 text-fg-subtle" />
                      <span className="truncate">{d.title}</span>
                    </button>
                  ))}
                </div>
              ) : null}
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
    </FoldSection>
  );
}
