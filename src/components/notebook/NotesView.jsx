"use client";

// Note lists: All notes (the top level, in foldable sections like the
// column: Subjects, a group per subject with notes; Areas; Folders; No
// folder), one subject, the contents of one folder, a saved view, or search
// results. Cards in a grid or compact rows, sorted the way the user asked.

import React, { useEffect, useMemo, useState } from "react";
import { notebookApi } from "@/lib/notebook/client";
import {
  SORTS,
  docMatchesQuery,
  folderChildren,
  folderPath,
  folderPathLabel,
  folderSubtreeIds,
  sortDocs,
} from "@/lib/notebook/tree";
import MoveDialog from "@/components/notebook/MoveDialog";
import { DRAG_TYPE } from "@/components/notebook/FolderTree";
import {
  ActionButton,
  EmptyState,
  FolderColorDialog,
  FolderIcon,
  FoldSection,
  IconChevronRight,
  IconEdit,
  IconFolderPlus,
  IconGrid,
  IconList,
  IconMove,
  IconNote,
  IconNotePlus,
  IconPalette,
  IconPin,
  IconSearch,
  IconSparkle,
  IconTabs,
  IconTrash,
  IconViews,
  InlineInput,
  PopoverMenu,
  SubjectChip,
  SubjectDot,
  relativeTime,
} from "@/components/notebook/notebookUi";

const menuClass = "opacity-0 group-hover:opacity-100 aria-expanded:opacity-100 focus-visible:opacity-100";

/** A note card can be dropped on a folder (moves it) or a subject (tags it). */
function dragNote(e, doc) {
  e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ kind: "doc", id: doc.id }));
  e.dataTransfer.effectAllowed = "move";
}

/** Small per-browser preference (layout, sort) for the built-in views. */
function usePref(key, initial) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) setValue(saved);
    } catch {
      /* private mode etc. */
    }
  }, [key]);
  const set = (next) => {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      /* ignore */
    }
  };
  return [value, set];
}

function noteMenu(doc, ctx) {
  return [
    { label: doc.pinned ? "Unpin" : "Pin to top", Icon: IconPin, onClick: () => ctx.onTogglePin(doc) },
    { label: "Rename", Icon: IconEdit, onClick: () => ctx.setRenaming(doc.id) },
    { label: "Move to…", Icon: IconMove, onClick: () => ctx.setMoving(doc) },
    { divider: true },
    { label: "Delete note", Icon: IconTrash, danger: true, onClick: () => ctx.onDeleteDoc(doc) },
  ];
}

function NoteMeta({ doc, ctx }) {
  const path = ctx.showFolder ? folderPathLabel(ctx.folderIndex, doc.folder) : "";
  return (
    <div className="flex items-center gap-x-2 min-w-0 overflow-hidden whitespace-nowrap text-[11px] text-fg-subtle">
      {path ? (
        <span className="inline-flex items-center gap-1 min-w-0 max-w-[10rem]">
          <FolderIcon folder={ctx.folderIndex.byId.get(doc.folder)} className="w-3 h-3" />
          <span className="truncate">{path}</span>
        </span>
      ) : null}
      <span>{relativeTime(doc.updatedAt)}</span>
      {doc.tabCount > 1 ? (
        <span className="inline-flex items-center gap-1">
          <IconTabs className="w-3 h-3" />
          {doc.tabCount} tabs
        </span>
      ) : null}
    </div>
  );
}

function Subjects({ doc, ctx }) {
  if (!doc.subjects?.length) return null;
  return (
    <div className="flex gap-1 shrink-0">
      {doc.subjects.slice(0, 2).map((s) => (
        <SubjectChip key={s} name={s} color={ctx.colorOf.get(s)} size="xs" />
      ))}
    </div>
  );
}

function Title({ doc, ctx, className }) {
  if (ctx.renaming === doc.id) {
    return (
      <InlineInput
        value={doc.title}
        maxLength={200}
        className="flex-1 min-w-0"
        onCommit={(title) => {
          ctx.setRenaming(null);
          ctx.onRenameDoc(doc.id, title);
        }}
        onCancel={() => ctx.setRenaming(null)}
      />
    );
  }
  return <h3 className={className}>{doc.title}</h3>;
}

function NoteCard({ doc, ctx }) {
  const renaming = ctx.renaming === doc.id;
  const open = () => !renaming && ctx.onOpenDoc(doc.id);
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={!renaming}
      onDragStart={(e) => dragNote(e, doc)}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      className="group text-left rounded-xl border border-edge bg-surface hover:border-edge-strong hover:shadow-md transition-all px-3 py-2.5 flex flex-col gap-1 cursor-pointer"
    >
      <div className="flex items-start gap-2">
        <IconNote className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
        <Title doc={doc} ctx={ctx} className="flex-1 min-w-0 text-sm font-semibold text-fg truncate" />
        {doc.pinned ? <IconPin className="w-3.5 h-3.5 mt-0.5 text-accent shrink-0" /> : null}
        <PopoverMenu label={`Options for ${doc.title}`} items={noteMenu(doc, ctx)} className={`${menuClass} -mr-1 -mt-0.5`} />
      </div>
      <p className="text-xs text-fg-muted truncate">
        {ctx.snippets.get(doc.id) || doc.preview || <span className="italic text-fg-subtle">Empty note</span>}
      </p>
      <div className="flex items-center gap-2 min-w-0">
        <Subjects doc={doc} ctx={ctx} />
        <NoteMeta doc={doc} ctx={ctx} />
      </div>
    </div>
  );
}

function NoteRow({ doc, ctx }) {
  const renaming = ctx.renaming === doc.id;
  const open = () => !renaming && ctx.onOpenDoc(doc.id);
  return (
    <div
      role="button"
      tabIndex={0}
      draggable={!renaming}
      onDragStart={(e) => dragNote(e, doc)}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      className="group flex items-center gap-2.5 rounded-lg border border-edge bg-surface hover:border-edge-strong hover:shadow-sm transition-all px-3 py-2 cursor-pointer"
    >
      <IconNote className="w-4 h-4 shrink-0 text-primary" />
      <div className="flex-1 min-w-0 flex items-baseline gap-2">
        <Title doc={doc} ctx={ctx} className="min-w-0 max-w-[60%] shrink-0 text-sm font-semibold text-fg truncate" />
        {doc.pinned ? <IconPin className="w-3.5 h-3.5 text-accent shrink-0 self-center" /> : null}
        <span className="flex-1 min-w-0 truncate text-xs text-fg-muted">
          {ctx.snippets.get(doc.id) || doc.preview || ""}
        </span>
      </div>
      <span className="hidden sm:block shrink-0 text-[11px] text-fg-subtle">{relativeTime(doc.updatedAt)}</span>
      <PopoverMenu label={`Options for ${doc.title}`} items={noteMenu(doc, ctx)} className={`${menuClass} -mr-1`} />
    </div>
  );
}

function FolderCard({ folder, ctx }) {
  const count = ctx.docs.filter((d) => d.folder === folder.id).length;
  const sub = folderChildren(ctx.folderIndex, folder.id).length;
  const renaming = ctx.renamingFolder === folder.id;
  const open = () => !renaming && ctx.onOpenFolder(folder.id);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open();
        }
      }}
      className="group flex items-center gap-2 rounded-lg border border-edge bg-surface hover:border-edge-strong hover:shadow-md transition-all px-2.5 py-2 cursor-pointer"
    >
      <FolderIcon folder={folder} />
      {renaming ? (
        <InlineInput
          value={folder.name}
          maxLength={120}
          className="flex-1 min-w-0"
          onCommit={(name) => {
            ctx.setRenamingFolder(null);
            ctx.onRenameFolder(folder.id, name);
          }}
          onCancel={() => ctx.setRenamingFolder(null)}
        />
      ) : (
        <p className="flex-1 min-w-0 flex items-baseline gap-1.5" title={`${count} note${count === 1 ? "" : "s"}${sub ? ` · ${sub} subfolder${sub === 1 ? "" : "s"}` : ""}`}>
          <span className="truncate text-sm font-semibold text-fg">{folder.name}</span>
          <span className="shrink-0 text-[11px] tabular-nums text-fg-subtle">{count + sub || ""}</span>
        </p>
      )}
      {/* An area's folder is named after the area and goes with it: colour only. */}
      <PopoverMenu
        label={`Options for ${folder.name}`}
        className={menuClass}
        items={[
          folder.area ? null : { label: "Rename", Icon: IconEdit, onClick: () => ctx.setRenamingFolder(folder.id) },
          { label: "Colour…", Icon: IconPalette, onClick: () => ctx.setColoring(folder) },
          folder.area ? null : { divider: true },
          folder.area ? null : { label: "Delete folder", Icon: IconTrash, danger: true, onClick: () => ctx.onDeleteFolder(folder) },
        ]}
      />
    </div>
  );
}

/** Notes as cards or rows. */
function NoteList({ notes, layout, ctx }) {
  return layout === "grid" ? (
    <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3">
      {notes.map((doc) => (
        <NoteCard key={doc.id} doc={doc} ctx={ctx} />
      ))}
    </div>
  ) : (
    <div className="space-y-1.5">
      {notes.map((doc) => (
        <NoteRow key={doc.id} doc={doc} ctx={ctx} />
      ))}
    </div>
  );
}

function FolderGrid({ folders, ctx }) {
  return (
    <div className="grid gap-1.5 grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
      {folders.map((folder) => (
        <FolderCard key={folder.id} folder={folder} ctx={ctx} />
      ))}
    </div>
  );
}

/**
 * The top of All notes, the same sections as the column: every subject that
 * has notes as its own foldable group (a note with two subjects is in both),
 * the area folders, the other folders and the notes in no folder.
 */
function RootSections({ docs, folderIndex, subjects, sort, layout, ctx, onSubjectFilter, onCreateDoc, onPlanSubject }) {
  const groups = subjects
    .map((s) => ({ subject: s, notes: sortDocs(docs.filter((d) => d.subjects.includes(s.name)), sort) }))
    .filter((g) => g.notes.length);
  const rootFolders = folderChildren(folderIndex, null);
  const areaFolders = rootFolders.filter((f) => f.area);
  const otherFolders = rootFolders.filter((f) => !f.area);
  const loose = sortDocs(docs.filter((d) => !d.folder), sort);
  const sectionClass = "pt-3 first:pt-0 border-t border-edge first:border-t-0";

  return (
    <div className="space-y-3">
      {groups.length ? (
        <FoldSection variant="main" storageKey="notebook:fold:main-subjects" title="Subjects" count={groups.length} className={sectionClass}>
          <div className="space-y-3 pl-1">
            {groups.map(({ subject, notes }) => (
              <FoldSection
                key={subject.name}
                variant="sub"
                storageKey={`notebook:fold:subject:${subject.name}`}
                title={subject.name}
                lead={<SubjectDot color={subject.color} className="w-2.5 h-2.5 shrink-0" />}
                count={notes.length}
                actions={
                  <PopoverMenu
                    label={`Options for ${subject.name}`}
                    items={[
                      { label: "Open subject", Icon: IconChevronRight, onClick: () => onSubjectFilter(subject.name) },
                      { label: "New note here", Icon: IconNotePlus, onClick: () => onCreateDoc(null, [subject.name]) },
                      onPlanSubject ? { label: "Plan with AI…", Icon: IconSparkle, onClick: () => onPlanSubject(subject.name) } : null,
                    ]}
                  />
                }
              >
                <NoteList notes={notes} layout={layout} ctx={ctx} />
              </FoldSection>
            ))}
          </div>
        </FoldSection>
      ) : null}

      {areaFolders.length ? (
        <FoldSection variant="main" storageKey="notebook:fold:main-areas" title="Areas" count={areaFolders.length} className={sectionClass}>
          <FolderGrid folders={areaFolders} ctx={ctx} />
        </FoldSection>
      ) : null}

      {otherFolders.length ? (
        <FoldSection variant="main" storageKey="notebook:fold:main-folders" title="Folders" count={otherFolders.length} className={sectionClass}>
          <FolderGrid folders={otherFolders} ctx={ctx} />
        </FoldSection>
      ) : null}

      {loose.length ? (
        <FoldSection variant="main" storageKey="notebook:fold:main-loose" title="No folder" count={loose.length} className={sectionClass}>
          <NoteList notes={loose} layout={layout} ctx={ctx} />
        </FoldSection>
      ) : null}
    </div>
  );
}

function describeView(view, folderIndex) {
  const parts = [];
  if (view.folder) {
    const folder = folderIndex.byId.get(view.folder);
    parts.push(folder ? `in “${folder.name}”` : "in a deleted folder");
  }
  if (view.subjects?.length) parts.push(`tagged ${view.subjects.join(", ")}`);
  return parts.length ? `Notes ${parts.join(" and ")}.` : "Every note.";
}

export default function NotesView({
  mode,
  view,
  folderId,
  docs,
  folders,
  folderIndex,
  settings,
  search,
  onClearSearch,
  subjectFilter,
  onSubjectFilter,
  onOpenDoc,
  onOpenFolder,
  onCreateDoc,
  onCreateFolder,
  onRenameDoc,
  onMoveDoc,
  onDeleteDoc,
  onTogglePin,
  onRenameFolder,
  onColorFolder,
  onDeleteFolder,
  onEditView,
  onNewView = null,
  onPlanSubject = null,
}) {
  const [layoutPref, setLayoutPref] = usePref("notebook:layout", "grid");
  const [sortPref, setSortPref] = usePref("notebook:sort", "updated");
  const [renaming, setRenaming] = useState(null);
  const [renamingFolder, setRenamingFolder] = useState(null);
  const [moving, setMoving] = useState(null);
  const [coloring, setColoring] = useState(null);
  const [results, setResults] = useState(null);

  const query = search.trim();
  const searching = query.length > 0;
  const layout = view ? view.layout : layoutPref;
  const sort = view ? view.sort : sortPref;

  // Local matches are instant; the server adds notes whose contents match.
  useEffect(() => {
    if (query.length < 2) {
      setResults(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await notebookApi(`/api/notebook/search?q=${encodeURIComponent(query)}`);
        if (!cancelled) setResults(data.results);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // The top level of Notes: no folder open, no saved view.
  const atRoot = (mode === "folders" || mode === "notes") && !folderId;
  const colorOf = useMemo(() => new Map(settings.subjects.map((s) => [s.name, s.color])), [settings.subjects]);
  const currentFolder = folderId ? folderIndex.byId.get(folderId) || null : null;
  const viewSubtree = useMemo(
    () => (view?.folder ? folderSubtreeIds(folderIndex, view.folder) : null),
    [view, folderIndex],
  );

  const { title, subtitle, list, snippets, subfolders, showFolder } = useMemo(() => {
    const snippets = new Map();
    const count = (n) => `${n} note${n === 1 ? "" : "s"}`;
    if (searching) {
      const local = docs.filter((d) => docMatchesQuery(d, query));
      const extra = (results || []).filter((r) => !local.some((l) => l.id === r.id));
      for (const r of results || []) if (r.snippet) snippets.set(r.id, r.snippet);
      const list = sortDocs([...local, ...extra], sort);
      return {
        title: `Results for “${query}”`,
        subtitle: results === null && query.length >= 2 ? "Searching note contents…" : count(list.length),
        list,
        snippets,
        subfolders: [],
        showFolder: true,
      };
    }
    if (atRoot) {
      const filtered = subjectFilter ? docs.filter((d) => d.subjects.includes(subjectFilter)) : docs;
      return {
        title: subjectFilter || "All notes",
        subtitle: subjectFilter ? `${count(filtered.length)} with this subject` : count(filtered.length),
        list: sortDocs(filtered, sort),
        snippets,
        subfolders: [],
        showFolder: true,
      };
    }
    if (mode === "custom" && view) {
      const filtered = docs.filter(
        (d) =>
          (!viewSubtree || (d.folder && viewSubtree.has(d.folder))) &&
          (!view.subjects.length || view.subjects.some((s) => d.subjects.includes(s))),
      );
      return {
        title: view.name,
        subtitle: `${describeView(view, folderIndex)} ${count(filtered.length)}.`,
        list: sortDocs(filtered, sort),
        snippets,
        subfolders: [],
        showFolder: true,
      };
    }
    const inFolder = docs.filter((d) => (d.folder || null) === (folderId || null));
    const children = folderChildren(folderIndex, folderId || null);
    return {
      title: currentFolder ? currentFolder.name : "Folders",
      subtitle: `${children.length ? `${children.length} folder${children.length === 1 ? "" : "s"} · ` : ""}${count(inFolder.length)}`,
      list: sortDocs(inFolder, sort),
      snippets,
      subfolders: children,
      showFolder: false,
    };
  }, [searching, query, results, docs, sort, mode, atRoot, subjectFilter, view, viewSubtree, folderIndex, folderId, currentFolder]);

  const newNote = () => {
    if (mode === "custom" && view) return onCreateDoc(view.folder || null, view.subjects || []);
    if (atRoot) return onCreateDoc(null, subjectFilter ? [subjectFilter] : []);
    return onCreateDoc(folderId || null, []);
  };

  const newFolder = async () => {
    const folder = await onCreateFolder(folderId || null);
    if (folder) setRenamingFolder(folder.id);
  };

  const ctx = {
    docs,
    folderIndex,
    colorOf,
    snippets,
    showFolder,
    renaming,
    setRenaming,
    renamingFolder,
    setRenamingFolder,
    setMoving,
    setColoring,
    onOpenDoc,
    onOpenFolder,
    onRenameDoc,
    onDeleteDoc,
    onTogglePin,
    onRenameFolder,
    onDeleteFolder,
  };

  const breadcrumb = mode === "folders" && !searching ? folderPath(folderIndex, folderId) : [];
  const HeaderIcon = searching ? IconSearch : mode === "custom" ? IconViews : IconNote;
  // All notes itself (no subject, no search): the sections.
  const grouped = atRoot && !subjectFilter && !searching;
  const canAddFolder = (mode === "folders" || atRoot) && !searching && !subjectFilter;

  return (
    <>
      <div className="px-4 sm:px-5 pt-3 pb-2.5 border-b border-edge flex flex-col gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="flex-1 min-w-0 flex items-center gap-1.5 text-base font-semibold text-fg" title={subtitle}>
            {currentFolder && !searching && mode === "folders" ? (
              <FolderIcon folder={currentFolder} />
            ) : atRoot && subjectFilter && !searching ? (
              <SubjectDot color={colorOf.get(subjectFilter)} className="w-3 h-3 mx-0.5" />
            ) : (
              <HeaderIcon className="w-4 h-4 text-primary shrink-0" />
            )}
            {breadcrumb.length ? (
              <nav aria-label="Folder path" className="min-w-0 flex items-center gap-1">
                <button type="button" onClick={() => onOpenFolder(null)} className="shrink-0 text-fg-subtle font-medium hover:text-fg transition-colors">
                  All notes
                </button>
                {breadcrumb.length > 2 ? <><IconChevronRight className="w-3 h-3 shrink-0 text-fg-subtle" /><span className="shrink-0 text-fg-subtle">…</span></> : null}
                {breadcrumb.slice(-2).map((f, i, shown) => (
                  <React.Fragment key={f.id}>
                    <IconChevronRight className="w-3 h-3 shrink-0 text-fg-subtle" />
                    {i === shown.length - 1 ? (
                      <span className="truncate">{f.name}</span>
                    ) : (
                      <button type="button" onClick={() => onOpenFolder(f.id)} className="min-w-0 truncate text-fg-subtle font-medium hover:text-fg transition-colors">
                        {f.name}
                      </button>
                    )}
                  </React.Fragment>
                ))}
              </nav>
            ) : (
              <span className="truncate">{title}</span>
            )}
            <span className="shrink-0 text-xs font-normal tabular-nums text-fg-subtle">{list.length || ""}</span>
          </h2>
          {searching ? (
            <ActionButton size="sm" onClick={onClearSearch}>
              Clear
            </ActionButton>
          ) : null}
          {!view ? (
            <PopoverMenu
              label="Sort and layout"
              trigger={layout === "grid" ? <IconGrid className="w-4 h-4" /> : <IconList className="w-4 h-4" />}
              className="p-1.5 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors"
              items={[
                ...SORTS.map((o) => ({ label: `${sort === o.value ? "✓ " : ""}Sort: ${o.label}`, onClick: () => setSortPref(o.value) })),
                { label: `${layout === "grid" ? "✓ " : ""}Cards`, Icon: IconGrid, onClick: () => setLayoutPref("grid") },
                { label: `${layout === "list" ? "✓ " : ""}Rows`, Icon: IconList, onClick: () => setLayoutPref("list") },
                onNewView ? { divider: true } : null,
                onNewView ? { label: "New view…", Icon: IconViews, onClick: onNewView } : null,
              ]}
            />
          ) : null}
          {mode === "custom" && view && !searching ? (
            <PopoverMenu
              label={`Options for ${view.name}`}
              items={[{ label: "Edit view", Icon: IconEdit, onClick: () => onEditView(view) }]}
            />
          ) : null}
          {canAddFolder ? (
            <ActionButton size="sm" Icon={IconFolderPlus} onClick={newFolder} className="shrink-0" title="New folder">
              Folder
            </ActionButton>
          ) : null}
          {onPlanSubject && atRoot && subjectFilter && !searching ? (
            <ActionButton size="sm" Icon={IconSparkle} onClick={() => onPlanSubject(subjectFilter)} className="shrink-0" title="Plan this subject with AI">
              Plan
            </ActionButton>
          ) : null}
          <ActionButton size="sm" tone="primary" Icon={IconNotePlus} onClick={newNote} className="shrink-0" title="New note">
            Note
          </ActionButton>
        </div>

        {atRoot && subjectFilter && !searching && settings.subjects.length ? (
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-0.5 px-0.5">
            <button
              type="button"
              onClick={() => onSubjectFilter(null)}
              className={`shrink-0 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors ${
                !subjectFilter ? "bg-primary-soft border-primary/40 text-primary" : "bg-surface-2 border-edge text-fg-muted hover:text-fg"
              }`}
            >
              All subjects
            </button>
            {settings.subjects.map((s) => (
              <SubjectChip
                key={s.name}
                name={s.name}
                color={s.color}
                active={subjectFilter === s.name}
                onClick={() => onSubjectFilter(subjectFilter === s.name ? null : s.name)}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 space-y-3 [scrollbar-width:thin]">
        {mode === "folders" && folderId && !currentFolder && !searching ? (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-warning/40 bg-warning-soft text-warning text-sm">
            <span>This folder no longer exists.</span>
            <ActionButton size="sm" onClick={() => onOpenFolder(null)}>
              Back to All notes
            </ActionButton>
          </div>
        ) : null}

        {subfolders.length ? (
          <section aria-label="Folders">
            <FolderGrid folders={subfolders} ctx={ctx} />
          </section>
        ) : null}

        {grouped && (list.length || folders.length) ? (
          <RootSections
            docs={docs}
            folderIndex={folderIndex}
            subjects={settings.subjects}
            sort={sort}
            layout={layout}
            ctx={ctx}
            onSubjectFilter={onSubjectFilter}
            onCreateDoc={onCreateDoc}
            onPlanSubject={onPlanSubject}
          />
        ) : list.length ? (
          <section aria-label="Notes">
            <NoteList notes={list} layout={layout} ctx={ctx} />
          </section>
        ) : (
          <EmptyState
            Icon={searching ? IconSearch : IconNote}
            title={
              searching
                ? results === null && query.length >= 2
                  ? "Searching…"
                  : "No notes match"
                : atRoot && subjectFilter
                  ? `No notes with ${subjectFilter} yet`
                  : mode === "folders" && !subfolders.length
                  ? currentFolder
                    ? "This folder is empty"
                    : "Your notebook is empty"
                  : "No notes here yet"
            }
            hint={
              searching
                ? "Try another word. Titles, subjects and note contents are searched."
                : atRoot && subjectFilter
                  ? "New notes made here get this subject. You can also drag a note onto it in the column."
                  : mode === "custom"
                  ? "Notes matching this view's folder and subjects show up here."
                  : "Create a note to start writing. Each note can have tabs and subtabs."
            }
            action={
              !searching ? (
                <ActionButton tone="primary" Icon={IconNotePlus} onClick={newNote}>
                  New note
                </ActionButton>
              ) : null
            }
          />
        )}
      </div>

      <MoveDialog
        open={!!moving}
        title={moving ? `Move "${moving.title}" to…` : ""}
        folderIndex={folderIndex}
        currentFolderId={moving?.folder || null}
        onPick={(id) => {
          if (moving) onMoveDoc(moving.id, id);
          setMoving(null);
        }}
        onClose={() => setMoving(null)}
      />
      <FolderColorDialog folder={coloring} onPick={(f, color) => onColorFolder?.(f.id, color)} onClose={() => setColoring(null)} />
    </>
  );
}
