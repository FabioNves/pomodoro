"use client";

// The Brain view: a glowing graph of subjects and notes (brain/NeuralGraph)
// on a deep stage, with a stats bar, a legend, a floating control dock and a
// hover card, next to a glass panel for the selection and the subjects (the
// suggested ones are there from the start; add your own or delete any),
// tagging the selected note and following its links.

import React, { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTheme } from "@/hooks/useTheme";
import { subjectKey } from "@/lib/notebook/subjects";
import { folderPathLabel } from "@/lib/notebook/tree";
import NeuralGraph from "@/components/notebook/brain/NeuralGraph";
import { Dock, EmptyBrain, HoverCard, Legend, Stage, StatsBar } from "@/components/notebook/brain/parts";
import {
  ActionButton,
  IconEdit,
  IconExternal,
  IconFolder,
  IconLink,
  IconNote,
  IconNotePlus,
  IconPlus,
  IconTrash,
  IconX,
  InlineInput,
  PopoverMenu,
  SubjectChip,
  relativeTime,
} from "@/components/notebook/notebookUi";
import { HelpTip } from "@/components/business/IdeaTasks";

function Section({ title, count, action = null, children }) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h3 className="text-xs font-semibold text-fg-muted">
          {title}
          {typeof count === "number" ? <span className="ml-1.5 font-normal tabular-nums text-fg-subtle">{count}</span> : null}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Glow({ color, className = "w-2.5 h-2.5" }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block rounded-full shrink-0 ${className}`}
      style={{ backgroundColor: color || "var(--border-strong)", boxShadow: color ? `0 0 8px ${color}` : undefined }}
    />
  );
}

function NoteLine({ doc, onClick, hint }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-sm text-fg-muted hover:bg-surface-hover/70 hover:text-fg transition-colors"
    >
      <IconNote className="w-3.5 h-3.5 shrink-0" />
      <span className="flex-1 min-w-0 truncate">{doc.title}</span>
      {hint ? <span className="text-[10px] text-fg-subtle shrink-0">{hint}</span> : null}
    </button>
  );
}

function ClearButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} aria-label="Clear selection" className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors">
      <IconX className="w-3.5 h-3.5" />
    </button>
  );
}

/** The selection card: a glass card lit along its top edge in the node's colour. */
function SelectionCard({ color, children }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="relative overflow-hidden rounded-2xl border border-edge/80 bg-surface/80 p-3 space-y-3"
      style={{ boxShadow: `0 10px 30px -18px ${color || "var(--primary)"}` }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-px"
        style={{ background: `linear-gradient(90deg, transparent, ${color || "var(--primary)"}, transparent)` }}
      />
      <span
        aria-hidden="true"
        className="absolute -top-10 left-1/2 -translate-x-1/2 w-40 h-20 rounded-full blur-2xl opacity-25 pointer-events-none"
        style={{ background: color || "var(--primary)" }}
      />
      <div className="relative space-y-3">{children}</div>
    </motion.div>
  );
}

export default function BrainView({
  docs,
  settings,
  suggested,
  linkIndex,
  folderIndex,
  onOpenDoc,
  onAddSubject,
  onRenameSubject,
  onDeleteSubject,
  onSetDocSubjects,
  onShowSubject,
  onCreateDoc,
}) {
  const { theme } = useTheme();
  const graphRef = useRef(null);
  const [selected, setSelected] = useState(null); // "s:<name>" | "d:<id>" | null
  const [hover, setHover] = useState(null); // { id, x, y, r, w, h } from the graph
  const [newSubject, setNewSubject] = useState("");
  const [renaming, setRenaming] = useState(null);
  const [showOrphans, setShowOrphans] = useState(true);
  const [adding, setAdding] = useState(false);

  const colorOf = useMemo(() => new Map(settings.subjects.map((s) => [s.name, s.color])), [settings.subjects]);

  const counts = useMemo(() => {
    const map = new Map(settings.subjects.map((s) => [s.name, 0]));
    for (const d of docs) for (const s of d.subjects) if (map.has(s)) map.set(s, map.get(s) + 1);
    return map;
  }, [docs, settings.subjects]);
  const maxCount = useMemo(() => Math.max(1, ...counts.values()), [counts]);

  const { nodes, edges, linkTotal } = useMemo(() => {
    const nodes = [];
    const edges = [];
    let linkTotal = 0;
    for (const s of settings.subjects) {
      const count = counts.get(s.name) || 0;
      nodes.push({ id: `s:${s.name}`, kind: "subject", label: s.name, color: s.color, r: 9 + Math.min(9, count * 1.5), count });
    }
    for (const d of docs) {
      const out = linkIndex.outgoing.get(d.id) || [];
      const back = linkIndex.backlinks.get(d.id) || [];
      linkTotal += out.length;
      const tagged = d.subjects.filter((s) => counts.has(s));
      if (!tagged.length && !out.length && !back.length && !showOrphans) continue;
      const first = tagged[0] || null;
      nodes.push({
        id: `d:${d.id}`,
        kind: "doc",
        label: d.title,
        color: first ? colorOf.get(first) : null,
        r: 4.5 + Math.min(4, (out.length + back.length) * 0.7),
        anchor: first ? `s:${first}` : null,
        docId: d.id,
      });
      for (const s of tagged) edges.push({ source: `d:${d.id}`, target: `s:${s}`, kind: "subject", color: colorOf.get(s) });
      for (const t of out) edges.push({ source: `d:${d.id}`, target: `d:${t}`, kind: "link" });
    }
    return { nodes, edges, linkTotal };
  }, [docs, settings.subjects, counts, colorOf, linkIndex, showOrphans]);

  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);
  const selectedDoc = selected?.startsWith("d:") ? byId.get(selected.slice(2)) || null : null;
  const selectedSubject = selected?.startsWith("s:")
    ? settings.subjects.find((s) => s.name === selected.slice(2)) || null
    : null;
  const present = new Set(settings.subjects.map((s) => subjectKey(s.name)));
  const suggestions = suggested.filter((s) => !present.has(subjectKey(s)));

  const hoverDoc = hover?.id?.startsWith("d:") ? byId.get(hover.id.slice(2)) || null : null;
  const hoverSubject = hover?.id?.startsWith("s:") ? settings.subjects.find((s) => s.name === hover.id.slice(2)) || null : null;
  const linksOf = (id) => (linkIndex.outgoing.get(id) || []).length + (linkIndex.backlinks.get(id) || []).length;

  const submitSubject = async (e) => {
    e.preventDefault();
    const name = newSubject.trim();
    if (!name) return;
    setAdding(true);
    const created = await onAddSubject(name);
    setAdding(false);
    if (created) setNewSubject("");
  };

  const toggleDocSubject = (doc, name) => {
    const next = doc.subjects.includes(name) ? doc.subjects.filter((s) => s !== name) : [...doc.subjects, name];
    onSetDocSubjects(doc.id, next);
  };

  const openNode = (id) => {
    if (id.startsWith("d:")) onOpenDoc(id.slice(2));
    else setSelected(id);
  };

  const empty = !docs.length && !settings.subjects.length;
  const selectedDocColor = selectedDoc ? colorOf.get(selectedDoc.subjects.find((s) => colorOf.has(s))) : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col md:flex-row">
      {/* Graph */}
      <div className="relative flex-1 min-h-[340px] md:min-h-0 overflow-hidden isolate">
        <Stage />
        <NeuralGraph
          ref={graphRef}
          nodes={nodes}
          edges={edges}
          selectedId={selected}
          onSelect={setSelected}
          onOpen={openNode}
          onHover={setHover}
          themeKey={theme}
        />

        <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto">
            <StatsBar
              notes={docs.length}
              subjects={settings.subjects.length}
              links={linkTotal}
              help={
                <HelpTip align="start">
                  <span className="block">Subjects are the hubs; tag notes with them, and link notes by typing [[Note title]] in the text.</span>
                  <span className="block mt-1.5">Click to select, double-click a note to open it, drag to rearrange, scroll or pinch to zoom.</span>
                </HelpTip>
              }
            />
          </div>
        </div>

        <HoverCard
          hover={hover}
          doc={hoverDoc}
          subject={hoverSubject}
          subjectColors={colorOf}
          linkCount={hoverDoc ? linksOf(hoverDoc.id) : 0}
          noteCount={hoverSubject ? counts.get(hoverSubject.name) || 0 : 0}
          folderLabel={hoverDoc?.folder ? folderPathLabel(folderIndex, hoverDoc.folder) : ""}
        />

        <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2 pointer-events-none">
          <div className="hidden sm:block">
            <Legend />
          </div>
          <div className="pointer-events-auto ml-auto">
            <Dock
              onZoomIn={() => graphRef.current?.zoomIn()}
              onZoomOut={() => graphRef.current?.zoomOut()}
              onFit={() => graphRef.current?.fit()}
              showOrphans={showOrphans}
              onToggleOrphans={() => setShowOrphans((v) => !v)}
            />
          </div>
        </div>

        {empty ? <EmptyBrain /> : null}
      </div>

      {/* Panel */}
      <aside className="md:w-80 shrink-0 border-t md:border-t-0 md:border-l border-edge/70 bg-surface/60 backdrop-blur-xl overflow-y-auto p-4 space-y-6 max-h-[50%] md:max-h-none [scrollbar-width:thin]">
        <AnimatePresence mode="wait" initial={false}>
          {selectedDoc ? (
            <Section key={`d:${selectedDoc.id}`} title="Selected note" action={<ClearButton onClick={() => setSelected(null)} />}>
              <SelectionCard color={selectedDocColor}>
                <div>
                  <p className="text-sm font-semibold text-fg break-words">{selectedDoc.title}</p>
                  <p className="text-[11px] text-fg-subtle flex items-center gap-1 mt-0.5">
                    {selectedDoc.folder ? (
                      <>
                        <IconFolder className="w-3 h-3" />
                        <span className="truncate">{folderPathLabel(folderIndex, selectedDoc.folder)}</span>
                        <span>·</span>
                      </>
                    ) : null}
                    <span>{relativeTime(selectedDoc.updatedAt)}</span>
                  </p>
                  {selectedDoc.preview ? <p className="mt-1.5 text-xs text-fg-muted line-clamp-3">{selectedDoc.preview}</p> : null}
                </div>
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-fg-subtle">Subjects</p>
                  <div className="flex flex-wrap gap-1.5">
                    {settings.subjects.map((s) => (
                      <SubjectChip
                        key={s.name}
                        name={s.name}
                        color={s.color}
                        size="xs"
                        active={selectedDoc.subjects.includes(s.name)}
                        onClick={() => toggleDocSubject(selectedDoc, s.name)}
                      />
                    ))}
                    {!settings.subjects.length ? <span className="text-xs text-fg-subtle">No subjects yet.</span> : null}
                  </div>
                </div>
                {linksOf(selectedDoc.id) ? (
                  <div className="space-y-1">
                    <p className="text-[11px] font-medium text-fg-subtle flex items-center gap-1">
                      <IconLink className="w-3 h-3" /> Links
                    </p>
                    {(linkIndex.outgoing.get(selectedDoc.id) || []).map((id) =>
                      byId.get(id) ? <NoteLine key={`o${id}`} doc={byId.get(id)} hint="links to" onClick={() => setSelected(`d:${id}`)} /> : null,
                    )}
                    {(linkIndex.backlinks.get(selectedDoc.id) || []).map((id) =>
                      byId.get(id) ? <NoteLine key={`b${id}`} doc={byId.get(id)} hint="linked from" onClick={() => setSelected(`d:${id}`)} /> : null,
                    )}
                  </div>
                ) : null}
                <ActionButton tone="primary" size="sm" Icon={IconExternal} onClick={() => onOpenDoc(selectedDoc.id)} className="w-full">
                  Open note
                </ActionButton>
              </SelectionCard>
            </Section>
          ) : selectedSubject ? (
            <Section key={`s:${selectedSubject.name}`} title="Selected subject" action={<ClearButton onClick={() => setSelected(null)} />}>
              <SelectionCard color={selectedSubject.color}>
                <div className="flex items-center gap-2">
                  <Glow color={selectedSubject.color} className="w-3 h-3" />
                  {renaming === selectedSubject.name ? (
                    <InlineInput
                      value={selectedSubject.name}
                      maxLength={40}
                      className="flex-1 min-w-0"
                      onCommit={async (name) => {
                        setRenaming(null);
                        if (await onRenameSubject(selectedSubject.name, name)) setSelected(`s:${name}`);
                      }}
                      onCancel={() => setRenaming(null)}
                    />
                  ) : (
                    <p className="flex-1 min-w-0 text-sm font-semibold text-fg truncate">{selectedSubject.name}</p>
                  )}
                  <span className="text-xs tabular-nums text-fg-subtle">{counts.get(selectedSubject.name) || 0}</span>
                  <PopoverMenu
                    label={`Options for ${selectedSubject.name}`}
                    items={[
                      { label: "Rename", Icon: IconEdit, onClick: () => setRenaming(selectedSubject.name) },
                      { label: "Show in All notes", Icon: IconNote, onClick: () => onShowSubject(selectedSubject.name) },
                      { divider: true },
                      {
                        label: "Delete subject",
                        Icon: IconTrash,
                        danger: true,
                        onClick: () => {
                          setSelected(null);
                          onDeleteSubject(selectedSubject.name);
                        },
                      },
                    ]}
                  />
                </div>
                <div className="space-y-0.5 -mx-1">
                  {docs.filter((d) => d.subjects.includes(selectedSubject.name)).map((d) => (
                    <NoteLine key={d.id} doc={d} onClick={() => setSelected(`d:${d.id}`)} />
                  ))}
                  {!counts.get(selectedSubject.name) ? (
                    <p className="text-xs text-fg-subtle px-2 py-1">No notes carry this subject yet.</p>
                  ) : null}
                </div>
                <ActionButton size="sm" Icon={IconNotePlus} onClick={() => onCreateDoc([selectedSubject.name])} className="w-full">
                  New note with this subject
                </ActionButton>
              </SelectionCard>
            </Section>
          ) : null}
        </AnimatePresence>

        <Section title="Subjects" count={settings.subjects.length}>
          <form onSubmit={submitSubject} className="relative">
            <input
              type="text"
              value={newSubject}
              onChange={(e) => setNewSubject(e.target.value)}
              maxLength={40}
              placeholder="Add a subject…"
              aria-label="New subject"
              className="w-full pl-3 pr-10 py-2 rounded-xl bg-surface-2/70 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--focus)_22%,transparent)] transition-shadow"
            />
            <button
              type="submit"
              aria-label="Add subject"
              disabled={!newSubject.trim() || adding}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 grid place-items-center rounded-lg bg-primary text-primary-fg disabled:opacity-35 disabled:cursor-not-allowed hover:opacity-90 transition-opacity"
            >
              <IconPlus className="w-4 h-4" />
            </button>
          </form>
          <div className="space-y-0.5">
            {settings.subjects.map((s) => {
              const count = counts.get(s.name) || 0;
              const active = selected === `s:${s.name}`;
              return (
                <div
                  key={s.name}
                  className={`group relative flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-sm cursor-pointer transition-colors ${
                    active ? "bg-primary-soft text-fg" : "text-fg-muted hover:bg-surface-hover/70 hover:text-fg"
                  }`}
                  onClick={() => setSelected(`s:${s.name}`)}
                  role="button"
                  tabIndex={0}
                  aria-pressed={active}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setSelected(`s:${s.name}`);
                  }}
                >
                  <Glow color={s.color} />
                  <span className="flex-1 min-w-0">
                    <span className={`block truncate ${active ? "font-semibold" : ""}`}>{s.name}</span>
                    {/* Share of notes, as a thin bar in the subject's colour. */}
                    <span className="mt-1 block h-0.5 rounded-full bg-edge/60 overflow-hidden">
                      <span
                        className="block h-full rounded-full transition-[width] duration-500"
                        style={{ width: `${(count / maxCount) * 100}%`, backgroundColor: s.color, opacity: count ? 0.85 : 0 }}
                      />
                    </span>
                  </span>
                  <span className="text-[11px] tabular-nums text-fg-subtle">{count}</span>
                  <button
                    type="button"
                    aria-label={`Delete ${s.name}`}
                    title="Delete subject"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (selected === `s:${s.name}`) setSelected(null);
                      onDeleteSubject(s.name);
                    }}
                    className="p-0.5 rounded text-fg-subtle hover:text-danger opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                  >
                    <IconX className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
            {!settings.subjects.length ? <p className="text-xs text-fg-subtle px-2 py-1">No subjects yet.</p> : null}
          </div>
        </Section>

        {suggestions.length ? (
          <Section title="Suggestions">
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onAddSubject(s)}
                  disabled={adding}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-edge-strong/70 text-xs text-fg-muted hover:text-primary hover:border-primary hover:bg-primary-soft/50 disabled:opacity-50 transition-colors"
                >
                  <IconPlus className="w-3 h-3" />
                  {s}
                </button>
              ))}
            </div>
          </Section>
        ) : null}
      </aside>
    </div>
  );
}
