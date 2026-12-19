"use client";

// Notebook navigator: the sections (Notes · Saved · Quotes) with the search
// icon in the same row, the
// Notes modes (All notes | Brain) with the saved views, the folder tree and
// the subjects. Rendered in the left column on desktop and, for the folder tree, as a
// slide-over on phones (then `onClose` is set and the switches are left out:
// the phone has them on the page itself).

import React, { useRef } from "react";
import FolderTree from "@/components/notebook/FolderTree";
import SubjectList from "@/components/notebook/SubjectList";
import { NotesModeBar, SectionRow } from "@/components/notebook/NotebookNav";
import {
  IconFolderPlus,
  IconNotePlus,
  IconSearch,
  IconSidebar,
  IconX,
} from "@/components/notebook/notebookUi";

function SectionHeader({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-2 px-2 mb-1">
      <span className="text-xs font-semibold text-fg-muted">{label}</span>
      <div className="flex items-center gap-0.5">{children}</div>
    </div>
  );
}

function HeaderButton({ label, Icon, onClick }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors"
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}

export default function NotebookSidebar({
  section,
  onSelectSection,
  views,
  activeViewKey,
  counts = { quotes: 0, saved: 0 },
  onSelectView,
  onNewView,
  onEditView,
  onDeleteView,
  folders,
  folderIndex,
  docs,
  currentFolderId,
  openDocId,
  search,
  onSearch,
  onOpenDoc,
  onOpenFolder,
  onCreateDoc,
  onCreateFolder,
  onRenameFolder,
  onColorFolder,
  onMoveFolder,
  onDeleteFolder,
  onRenameDoc,
  onMoveDoc,
  onDeleteDoc,
  onTogglePin,
  subjects = [],
  activeSubject = null,
  onOpenSubject,
  onAddSubject,
  onRenameSubject,
  onDeleteSubject,
  onTagDoc,
  onCreateDocWithSubject,
  onPlanSubject = null,
  onClose = null,
  // Desktop: folds the column into a strip of section icons.
  onCollapse = null,
}) {
  const treeRef = useRef(null);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3 border-b border-edge space-y-2">
        {onClose ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-fg">Folders</span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover"
              >
                <IconX className="w-4 h-4" />
              </button>
            </div>
            <label className="relative block">
              <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Search notes…"
                aria-label="Search notes"
                className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus [&::-webkit-search-cancel-button]:appearance-none"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => onSearch("")}
                  aria-label="Clear search"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-fg-subtle hover:text-fg"
                >
                  <IconX className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </label>
          </>
        ) : (
          <SectionRow
            section={section}
            counts={counts}
            onSelect={onSelectSection}
            search={search}
            onSearch={onSearch}
            extra={
              onCollapse ? (
                <button
                  type="button"
                  onClick={onCollapse}
                  aria-label="Hide the notebook column"
                  title="Hide the column"
                  className="shrink-0 h-[42px] w-8 grid place-items-center rounded-xl text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors"
                >
                  <IconSidebar className="w-4 h-4" />
                </button>
              ) : null
            }
          />
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-4 [scrollbar-width:thin]">
        {onClose ? null : (
          <NotesModeBar
            className="px-1"
            activeViewKey={activeViewKey}
            views={views}
            onSelectView={onSelectView}
            onNewView={onNewView}
            onEditView={onEditView}
            onDeleteView={onDeleteView}
          />
        )}

        <section>
          <SectionHeader label="Folders">
            <HeaderButton
              label="New note"
              Icon={IconNotePlus}
              onClick={() => onCreateDoc(null)}
            />
            <HeaderButton
              label="New folder"
              Icon={IconFolderPlus}
              onClick={() =>
                treeRef.current
                  ? treeRef.current.createFolder(null)
                  : onCreateFolder(null)
              }
            />
          </SectionHeader>
          <FolderTree
            ref={treeRef}
            folders={folders}
            folderIndex={folderIndex}
            docs={docs}
            currentFolderId={currentFolderId}
            openDocId={openDocId}
            onOpenDoc={onOpenDoc}
            onOpenFolder={onOpenFolder}
            onCreateDoc={onCreateDoc}
            onCreateFolder={onCreateFolder}
            onRenameFolder={onRenameFolder}
            onColorFolder={onColorFolder}
            onMoveFolder={onMoveFolder}
            onDeleteFolder={onDeleteFolder}
            onRenameDoc={onRenameDoc}
            onMoveDoc={onMoveDoc}
            onDeleteDoc={onDeleteDoc}
            onTogglePin={onTogglePin}
          />
        </section>

        {onOpenSubject ? (
          <SubjectList
            subjects={subjects}
            docs={docs}
            activeSubject={activeSubject}
            onOpenSubject={onOpenSubject}
            onAddSubject={onAddSubject}
            onRenameSubject={onRenameSubject}
            onDeleteSubject={onDeleteSubject}
            onTagDoc={onTagDoc}
            onCreateDoc={onCreateDocWithSubject}
            onPlanSubject={onPlanSubject}
          />
        ) : null}
      </div>
    </div>
  );
}
