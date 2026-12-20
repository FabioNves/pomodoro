"use client";

// The Notes column: All notes | Brain with the search icon and the saved
// views on top, then foldable sections: Areas (open), Subjects (folded by
// default), Folders, No folder (all but Subjects drawn by FolderTree). Notes only: Saved and Quotes have no
// column, and the sections (Notes · Saved · Quotes) sit in the title row.
// On phones it is the slide-over behind the folder button (then `onClose` is
// set and the mode switch is left out: the phone has it on the page).

import React from "react";
import FolderTree from "@/components/notebook/FolderTree";
import SubjectList from "@/components/notebook/SubjectList";
import { NotesModeBar } from "@/components/notebook/NotebookNav";
import { IconSearch, IconSidebar, IconX } from "@/components/notebook/notebookUi";

export default function NotebookSidebar({
  views,
  activeViewKey,
  onSelectView,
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
  // Desktop: folds the column into a strip of icons.
  onCollapse = null,
  searchStartsOpen = false,
}) {
  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-3 border-b border-edge space-y-2">
        {onClose ? (
          <>
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-fg">Notes</span>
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
          <NotesModeBar
            activeViewKey={activeViewKey}
            views={views}
            onSelectView={onSelectView}
            onEditView={onEditView}
            onDeleteView={onDeleteView}
            search={search}
            onSearch={onSearch}
            searchStartsOpen={searchStartsOpen}
            actions={
              onCollapse ? (
                <button
                  type="button"
                  onClick={onCollapse}
                  aria-label="Hide the notes column"
                  title="Hide the column"
                  className="shrink-0 h-[30px] w-7 grid place-items-center rounded-lg text-fg-subtle hover:text-fg hover:bg-surface-hover transition-colors"
                >
                  <IconSidebar className="w-4 h-4" />
                </button>
              ) : null
            }
          />
        )}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-2 pb-6 space-y-3 [scrollbar-width:thin]">
        <FolderTree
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
          between={
            onOpenSubject ? (
              <SubjectList
                subjects={subjects}
                docs={docs}
                activeSubject={activeSubject}
                openDocId={openDocId}
                onOpenSubject={onOpenSubject}
                onOpenDoc={onOpenDoc}
                onAddSubject={onAddSubject}
                onRenameSubject={onRenameSubject}
                onDeleteSubject={onDeleteSubject}
                onTagDoc={onTagDoc}
                onCreateDoc={onCreateDocWithSubject}
                onPlanSubject={onPlanSubject}
              />
            ) : null
          }
        />
      </div>
    </div>
  );
}
