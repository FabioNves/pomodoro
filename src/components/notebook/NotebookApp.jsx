"use client";

// The notebook screen: the title row holds the sections (Notes · Saved ·
// Quotes); in Notes a column (All notes | Brain, search, subjects and
// folders) sits next to either the selected view (All notes, a folder, a
// saved view, the Brain graph) or the open note; Saved and Quotes take the
// whole width. Data comes from /api/notebook/*; the view,
// folder, note and tab live in the query string so links and reloads keep
// their place. Quotes, Saved posts and Bookmarks load their own lists, so
// this screen only tracks how many there are for the sidebar.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import toast from "react-hot-toast";
import { notebookApi, patchParams } from "@/lib/notebook/client";
import { SUBJECTS_PER_NOTE, subjectKey } from "@/lib/notebook/subjects";
import { isBlankHtml } from "@/lib/notebook/sanitize";
import { buildFolderIndex, buildLinkIndex, tabChildren } from "@/lib/notebook/tree";
import NotebookSidebar from "@/components/notebook/NotebookSidebar";
import NotesView from "@/components/notebook/NotesView";
import BrainView from "@/components/notebook/BrainView";
import QuotesView from "@/components/notebook/QuotesView";
import SavedView from "@/components/notebook/SavedView";
import { NotesModeBar, NotesRail, SectionTabs, sectionOf } from "@/components/notebook/NotebookNav";
import DocumentEditor from "@/components/notebook/DocumentEditor";
import ViewEditor from "@/components/notebook/ViewEditor";
import { AiOutlineDialog, useAiNotes } from "@/components/notebook/AiNotes";
import NotebookTasks, { TasksToggle, useNotebookTasksOpen } from "@/components/notebook/NotebookTasks";
import {
  ActionButton,
  IconAlert,
  IconExternal,
  IconFolder,
  IconNotePlus,
  IconX,
  Spinner,
} from "@/components/notebook/notebookUi";

/** Summary shape (what the note lists hold) of a full note. */
function summaryOf(doc) {
  const { tabs, ...rest } = doc;
  return { ...rest, tabCount: tabs ? tabs.length : (rest.tabCount ?? 0) };
}

/** The tab a note was last read on, per device, so a note reopens where it was left. */
const LAST_TAB_KEY = "pomodrive.notebook.lastTab";
function readLastTab(docId) {
  try {
    return JSON.parse(localStorage.getItem(LAST_TAB_KEY) || "{}")[docId] || null;
  } catch {
    return null;
  }
}
function writeLastTab(docId, tabId) {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_TAB_KEY) || "{}");
    all[docId] = tabId;
    const keys = Object.keys(all);
    // Keep the 300 most recent notes.
    if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete all[k];
    localStorage.setItem(LAST_TAB_KEY, JSON.stringify(all));
  } catch {
    /* private mode: the note opens on its first tab */
  }
}

function Loading({ label = "Loading your notebook…" }) {
  return (
    <div className="flex-1 flex items-center justify-center gap-2 text-sm text-fg-muted">
      <Spinner className="w-4 h-4" />
      {label}
    </div>
  );
}

/** The notebook page: its place lives in the query string. */
export default function NotebookApp() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const setParams = useCallback(
    (patch, { push = false } = {}) => {
      const params = patchParams(searchParams, patch);
      const url = params.toString() ? `/notebook?${params.toString()}` : "/notebook";
      if (push) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    },
    [router, searchParams],
  );

  return <NotebookWorkspace params={searchParams} setParams={setParams} />;
}

// The desktop notebook column, folded or not, remembered per browser.
const COLUMN_KEY = "notebook:column-folded";
function useColumnFolded() {
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    try {
      setFolded(localStorage.getItem(COLUMN_KEY) === "1");
    } catch {
      /* private mode */
    }
  }, []);
  const set = useCallback((value) => {
    setFolded(value);
    try {
      localStorage.setItem(COLUMN_KEY, value ? "1" : "0");
    } catch {
      /* private mode */
    }
  }, []);
  return [folded, set];
}

/**
 * The notebook itself. `params` holds its place (view, folder, doc, tab,
 * subject) and `setParams(patch)` moves it: the page keeps them in the URL,
 * the floating quick notebook (`QuickNotebook`) in its own state, so it never
 * navigates away from the page it is opened over. `embedded` draws the
 * compact header that window needs, with `onExpand` and `onClose`.
 */
export function NotebookWorkspace({ params, setParams, embedded = false, onExpand = null, onClose = null }) {
  const [tasksOpen, setTasksOpen] = useNotebookTasksOpen();
  const viewParam = params.get("view") || "folders";
  const docId = params.get("doc");
  const tabParam = params.get("tab");
  const folderParam = params.get("folder");
  const subjectParam = params.get("subject");

  const [folders, setFolders] = useState([]);
  const [docs, setDocs] = useState([]);
  const [settings, setSettings] = useState({ subjects: [], views: [] });
  const [suggested, setSuggested] = useState([]);
  const [counts, setCounts] = useState({ quotes: 0, saved: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [columnFolded, setColumnFolded] = useColumnFolded();
  // The folded rail's search opens the column with the search box open.
  const [searchFromRail, setSearchFromRail] = useState(false);
  const [openDoc, setOpenDoc] = useState(null);
  const [openLoading, setOpenLoading] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [viewEditor, setViewEditor] = useState(null); // { view } to edit, {} to create
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /* ── state helpers ───────────────────────────────────── */

  const upsertSummary = useCallback((summary) => {
    setDocs((prev) =>
      prev.some((d) => d.id === summary.id)
        ? prev.map((d) => (d.id === summary.id ? { ...d, ...summary } : d))
        : [summary, ...prev],
    );
  }, []);

  const patchDoc = useCallback((id, patch) => {
    setDocs((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
    setOpenDoc((prev) => (prev && prev.id === id ? { ...prev, ...patch } : prev));
  }, []);

  /** Applies a tabs-route reply: full note when the structure changed, summary otherwise. */
  const applyDocResponse = useCallback(
    (data) => {
      if (data.document) {
        setOpenDoc((prev) => (prev && prev.id === data.document.id ? data.document : prev));
        upsertSummary(summaryOf(data.document));
      } else if (data.summary) {
        upsertSummary(data.summary);
      }
    },
    [upsertSummary],
  );

  /* ── loading ─────────────────────────────────────────── */

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await notebookApi("/api/notebook");
      if (!mountedRef.current) return;
      setFolders(data.folders);
      setDocs(data.documents);
      setSettings(data.settings);
      setSuggested(data.suggestedSubjects || []);
      const c = data.counts || {};
      setCounts({ quotes: c.quotes || 0, saved: (c.posts || 0) + (c.bookmarks || 0) });
    } catch (e) {
      if (!mountedRef.current) return;
      setLoadError(e.message || "Could not load your notebook.");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Open the note named in the URL (with its tab contents).
  useEffect(() => {
    if (!docId) {
      setOpenDoc(null);
      return undefined;
    }
    if (openDoc?.id === docId) return undefined;
    let cancelled = false;
    setOpenLoading(true);
    notebookApi(`/api/notebook/documents?id=${encodeURIComponent(docId)}`)
      .then((data) => {
        if (cancelled) return;
        setOpenDoc(data.document);
        upsertSummary(summaryOf(data.document));
      })
      .catch((e) => {
        if (cancelled) return;
        toast.error(e.message || "Could not open the note.");
        setParams({ doc: null, tab: null });
      })
      .finally(() => {
        if (!cancelled) setOpenLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [docId]);

  /* ── derived ─────────────────────────────────────────── */

  const folderIndex = useMemo(() => buildFolderIndex(folders), [folders]);
  const linkIndex = useMemo(() => buildLinkIndex(docs), [docs]);
  const customView = viewParam.startsWith("v:")
    ? settings.views.find((v) => v.id === viewParam.slice(2)) || null
    : null;
  const mode =
    viewParam === "brain"
      ? "brain"
      : viewParam === "quotes"
        ? "quotes"
        : viewParam === "posts" || viewParam === "bookmarks" || viewParam === "saved"
          ? "saved"
          : customView
                ? "custom"
                : "folders";
  const activeViewKey = mode === "custom" ? `v:${customView.id}` : mode;
  const section = sectionOf(mode);
  const hasTab = (id) => !!id && !!openDoc && openDoc.tabs.some((t) => t.id === id);
  const lastTab = openDoc && !hasTab(tabParam) ? readLastTab(openDoc.id) : null;
  const activeTabId = hasTab(tabParam) ? tabParam : hasTab(lastTab) ? lastTab : openDoc?.tabs[0]?.id || null;
  useEffect(() => {
    if (openDoc && activeTabId) writeLastTab(openDoc.id, activeTabId);
  }, [openDoc, activeTabId]);

  // Stable, so the two self-loading views never see a new callback.
  const setQuoteCount = useCallback((quotes) => setCounts((c) => ({ ...c, quotes })), []);
  const setSavedCount = useCallback((saved) => setCounts((c) => ({ ...c, saved })), []);

  /* ── navigation ──────────────────────────────────────── */

  const openDocById = useCallback(
    (id, tabId = null) => {
      setSidebarOpen(false);
      setParams({ doc: id, tab: tabId }, { push: true });
    },
    [setParams],
  );

  const selectView = (key) => {
    setSidebarOpen(false);
    setSearch("");
    setParams({ view: key === "folders" ? null : key, doc: null, tab: null, folder: null, subject: null });
  };

  /** Notes opens on the folders; Saved and Quotes are their own views. */
  const selectSection = (key) => selectView(key === "notes" ? "folders" : key);

  const openFolder = (id) => {
    setSidebarOpen(false);
    setSearch("");
    setParams({ view: null, folder: id, doc: null, tab: null, subject: null });
  };

  const showSubject = (name) => {
    setSidebarOpen(false);
    setParams({ view: null, subject: name, doc: null, tab: null, folder: null });
  };

  /* ── folders ─────────────────────────────────────────── */

  const createFolder = async (parent = null) => {
    try {
      const data = await notebookApi("/api/notebook/folders", {
        method: "POST",
        body: { name: "New folder", parent },
      });
      setFolders((prev) => [...prev, data.folder]);
      return data.folder;
    } catch (e) {
      toast.error(e.message || "Could not create the folder.");
      return null;
    }
  };

  const patchFolder = async (id, patch, failure) => {
    const before = folders;
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
    try {
      const data = await notebookApi("/api/notebook/folders", { method: "PATCH", body: { id, ...patch } });
      setFolders((prev) => prev.map((f) => (f.id === id ? data.folder : f)));
      return true;
    } catch (e) {
      setFolders(before);
      toast.error(e.message || failure);
      return false;
    }
  };

  const renameFolder = (id, name) => patchFolder(id, { name }, "Could not rename the folder.");
  const colorFolder = (id, color) => patchFolder(id, { color }, "Could not change the folder's colour.");
  const moveFolder = (id, parent) => patchFolder(id, { parent }, "Could not move the folder.");

  const deleteFolder = async (folder) => {
    const parentName = folder.parent ? folderIndex.byId.get(folder.parent)?.name : null;
    const hasSubfolders = folders.some((f) => f.parent === folder.id);
    const ok = window.confirm(
      `Delete folder "${folder.name}"${hasSubfolders ? " and its subfolders" : ""}? Notes inside will move to ${
        parentName ? `"${parentName}"` : "the top level"
      }.`,
    );
    if (!ok) return;
    try {
      const data = await notebookApi("/api/notebook/folders", { method: "DELETE", body: { id: folder.id } });
      const gone = new Set(data.deletedIds);
      setFolders((prev) => prev.filter((f) => !gone.has(f.id)));
      setDocs((prev) => prev.map((d) => (gone.has(d.folder) ? { ...d, folder: data.movedTo } : d)));
      setOpenDoc((prev) => (prev && gone.has(prev.folder) ? { ...prev, folder: data.movedTo } : prev));
      setSettings((s) => ({
        ...s,
        views: s.views.map((v) => (gone.has(v.folder) ? { ...v, folder: data.movedTo } : v)),
      }));
      if (folderParam && gone.has(folderParam)) setParams({ folder: data.movedTo });
      toast.success("Folder deleted.");
    } catch (e) {
      toast.error(e.message || "Could not delete the folder.");
    }
  };

  /* ── notes ───────────────────────────────────────────── */

  const createDoc = async ({ folder = null, subjects = [], title } = {}) => {
    try {
      const data = await notebookApi("/api/notebook/documents", {
        method: "POST",
        body: { folder, subjects, ...(title ? { title } : {}) },
      });
      const doc = data.document;
      upsertSummary(summaryOf(doc));
      setOpenDoc(doc);
      setSidebarOpen(false);
      setSearch("");
      setParams({ doc: doc.id, tab: doc.tabs[0]?.id || null }, { push: true });
      return doc;
    } catch (e) {
      toast.error(e.message || "Could not create the note.");
      return null;
    }
  };

  const updateDoc = async (id, patch) => {
    const before = docs.find((d) => d.id === id) || (openDoc?.id === id ? openDoc : null);
    patchDoc(id, patch);
    try {
      const data = await notebookApi("/api/notebook/documents", { method: "PATCH", body: { id, ...patch } });
      patchDoc(id, data.document);
      return true;
    } catch (e) {
      if (before) {
        const rollback = {};
        for (const key of Object.keys(patch)) rollback[key] = before[key];
        patchDoc(id, rollback);
      }
      toast.error(e.message || "Could not update the note.");
      return false;
    }
  };

  const renameDoc = (id, title) => updateDoc(id, { title });
  const moveDoc = (id, folder) => updateDoc(id, { folder });
  const togglePin = (doc) => updateDoc(doc.id, { pinned: !doc.pinned });
  const setDocSubjects = (id, subjects) => updateDoc(id, { subjects });

  /* ── AI notes ────────────────────────────────────────── */

  const aiNotes = useAiNotes();
  const [planning, setPlanning] = useState(null); // subject being outlined
  const planSubject = aiNotes ? (name) => setPlanning(name) : null;

  // The reviewed outline becomes notes with the subject, then the subject opens.
  const createFromOutline = async ({ shape, outline }) => {
    const subject = planning;
    try {
      const data = await notebookApi("/api/notebook/documents/structure", {
        method: "POST",
        body: { subject, shape, outline, noteTitle: subject },
      });
      setDocs((prev) => [...data.documents, ...prev]);
      toast.success(
        data.documents.length === 1 ? `Created “${data.documents[0].title}”.` : `Created ${data.documents.length} notes in ${subject}.`,
      );
      if (data.documents.length === 1) openDocById(data.documents[0].id);
      else showSubject(subject);
      return true;
    } catch (e) {
      toast.error(e.message || "Could not create the notes.");
      return false;
    }
  };

  // A note dropped on a subject in the column gets it; it does not move.
  const tagDoc = async (id, name) => {
    const doc = docs.find((d) => d.id === id);
    if (!doc) return;
    if (doc.subjects.includes(name)) {
      toast(`“${doc.title || "Untitled"}” already has ${name}.`);
      return;
    }
    if (doc.subjects.length >= SUBJECTS_PER_NOTE) {
      toast.error(`A note can have up to ${SUBJECTS_PER_NOTE} subjects.`);
      return;
    }
    const ok = await setDocSubjects(id, [...doc.subjects, name]);
    if (ok !== false) toast.success(`Added ${name} to “${doc.title || "Untitled"}”.`);
  };

  const deleteDoc = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    try {
      await notebookApi("/api/notebook/documents", { method: "DELETE", body: { id: doc.id } });
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
      if (docId === doc.id) {
        setOpenDoc(null);
        setParams({ doc: null, tab: null });
      }
      toast.success("Note deleted.");
    } catch (e) {
      toast.error(e.message || "Could not delete the note.");
    }
  };

  /* ── tabs ────────────────────────────────────────────── */

  const addTab = async (parent = null) => {
    if (!openDoc) return;
    try {
      const data = await notebookApi("/api/notebook/documents/tabs", {
        method: "POST",
        body: { docId: openDoc.id, parent },
      });
      applyDocResponse(data);
      setParams({ tab: data.tabId });
    } catch (e) {
      toast.error(e.message || "Could not add the tab.");
    }
  };

  const updateTab = async (tabId, patch) => {
    if (!openDoc) return false;
    try {
      const data = await notebookApi("/api/notebook/documents/tabs", {
        method: "PATCH",
        body: { docId: openDoc.id, tabId, ...patch },
      });
      applyDocResponse(data);
      return true;
    } catch (e) {
      toast.error(e.message || "Could not update the tab.");
      return false;
    }
  };

  // Called by the editor's autosave. Throws so the editor can show the failure.
  const saveTabContent = useCallback(
    async (docIdToSave, tabId, content, { keepalive = false } = {}) => {
      const data = await notebookApi("/api/notebook/documents/tabs", {
        method: "PATCH",
        body: { docId: docIdToSave, tabId, content },
        keepalive,
      });
      if (!mountedRef.current) return data;
      if (data.summary) upsertSummary(data.summary);
      setOpenDoc((prev) =>
        prev && prev.id === docIdToSave
          ? {
              ...prev,
              ...(data.summary || {}),
              tabs: prev.tabs.map((t) => (t.id === tabId ? { ...t, content } : t)),
            }
          : prev,
      );
      return data;
    },
    [upsertSummary],
  );

  const deleteTab = async (tab) => {
    if (!openDoc) return;
    const children = tabChildren(openDoc.tabs, tab.id).length;
    if (children || !isBlankHtml(tab.content)) {
      const ok = window.confirm(`Delete tab "${tab.title}"${children ? " and its subtabs" : ""}?`);
      if (!ok) return;
    }
    try {
      const data = await notebookApi("/api/notebook/documents/tabs", {
        method: "DELETE",
        body: { docId: openDoc.id, tabId: tab.id },
      });
      applyDocResponse(data);
      if (!data.document.tabs.some((t) => t.id === tabParam)) {
        setParams({ tab: data.document.tabs[0]?.id || null });
      }
    } catch (e) {
      toast.error(e.message || "Could not delete the tab.");
    }
  };

  /* ── subjects ────────────────────────────────────────── */

  const addSubject = async (name, color) => {
    try {
      const data = await notebookApi("/api/notebook/subjects", {
        method: "POST",
        body: { name, ...(color ? { color } : {}) },
      });
      setSettings(data.settings);
      const key = subjectKey(name);
      return data.settings.subjects.find((s) => subjectKey(s.name) === key) || null;
    } catch (e) {
      toast.error(e.message || "Could not add the subject.");
      return null;
    }
  };

  const renameSubject = async (name, newName) => {
    try {
      const data = await notebookApi("/api/notebook/subjects", {
        method: "PATCH",
        body: { name, newName },
      });
      setSettings(data.settings);
      const rename = (d) =>
        d.subjects?.includes(name) ? { ...d, subjects: d.subjects.map((s) => (s === name ? newName : s)) } : d;
      setDocs((prev) => prev.map(rename));
      setOpenDoc((prev) => (prev ? rename(prev) : prev));
      if (subjectParam === name) setParams({ subject: newName });
      return true;
    } catch (e) {
      toast.error(e.message || "Could not rename the subject.");
      return false;
    }
  };

  const deleteSubject = async (name) => {
    const count = docs.filter((d) => d.subjects.includes(name)).length;
    const ok = window.confirm(
      `Remove the subject "${name}"?${count ? ` It is removed from ${count} note${count === 1 ? "" : "s"}.` : ""}`,
    );
    if (!ok) return;
    try {
      const data = await notebookApi("/api/notebook/subjects", { method: "DELETE", body: { name } });
      setSettings(data.settings);
      const strip = (d) =>
        d.subjects?.includes(name) ? { ...d, subjects: d.subjects.filter((s) => s !== name) } : d;
      setDocs((prev) => prev.map(strip));
      setOpenDoc((prev) => (prev ? strip(prev) : prev));
      if (subjectParam === name) setParams({ subject: null });
    } catch (e) {
      toast.error(e.message || "Could not remove the subject.");
    }
  };

  /* ── saved views ─────────────────────────────────────── */

  const saveView = async (fields, existing) => {
    try {
      if (existing) {
        const data = await notebookApi("/api/notebook/views", { method: "PATCH", body: { id: existing.id, ...fields } });
        setSettings(data.settings);
      } else {
        const data = await notebookApi("/api/notebook/views", { method: "POST", body: fields });
        setSettings(data.settings);
        setParams({ view: `v:${data.viewId}`, doc: null, tab: null, folder: null, subject: null });
      }
      setViewEditor(null);
      toast.success(existing ? "View updated." : "View created.");
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the view.");
      return false;
    }
  };

  const deleteView = async (view) => {
    if (!window.confirm(`Delete the view "${view.name}"?`)) return;
    try {
      const data = await notebookApi("/api/notebook/views", { method: "DELETE", body: { id: view.id } });
      setSettings(data.settings);
      setViewEditor(null);
      if (activeViewKey === `v:${view.id}`) setParams({ view: null });
    } catch (e) {
      toast.error(e.message || "Could not delete the view.");
    }
  };

  /* ── render ──────────────────────────────────────────── */

  const newNoteHere = () =>
    createDoc({
      folder: mode === "folders" ? folderParam || null : customView?.folder || openDoc?.folder || null,
      subjects: subjectParam ? [subjectParam] : customView?.subjects || [],
    });

  const sidebarProps = {
    views: settings.views,
    activeViewKey,
    onSelectView: selectView,
    onEditView: (view) => setViewEditor({ view }),
    onDeleteView: deleteView,
    folders,
    folderIndex,
    docs,
    currentFolderId: mode === "folders" ? folderParam : null,
    openDocId: docId,
    search,
    onSearch: (value) => {
      setSearch(value);
      if (value && docId) setParams({ doc: null, tab: null });
      // The graph, the quotes, the posts and the bookmarks have no note list
      // to filter, so typing in the box takes the user back to the notes.
      if (value && (mode === "brain" || mode === "quotes" || mode === "saved")) {
        setParams({ view: null, doc: null, tab: null });
      }
    },
    onOpenDoc: openDocById,
    onOpenFolder: openFolder,
    onCreateDoc: (folder) => createDoc({ folder }),
    onCreateFolder: createFolder,
    onRenameFolder: renameFolder,
    onColorFolder: colorFolder,
    onMoveFolder: moveFolder,
    onDeleteFolder: deleteFolder,
    onRenameDoc: renameDoc,
    onMoveDoc: moveDoc,
    onDeleteDoc: deleteDoc,
    onTogglePin: togglePin,
    subjects: settings.subjects,
    activeSubject: mode === "folders" && !folderParam ? subjectParam : null,
    onOpenSubject: showSubject,
    onAddSubject: addSubject,
    onRenameSubject: renameSubject,
    onDeleteSubject: deleteSubject,
    onTagDoc: tagDoc,
    onCreateDocWithSubject: (name) => createDoc({ subjects: [name] }),
    onPlanSubject: planSubject,
  };

  let content;
  if (loading) {
    content = <Loading />;
  } else if (docId) {
    content =
      openDoc && openDoc.id === docId ? (
        <DocumentEditor
          key={openDoc.id}
          doc={openDoc}
          docs={docs}
          folders={folders}
          folderIndex={folderIndex}
          settings={settings}
          linkIndex={linkIndex}
          activeTabId={activeTabId}
          onSelectTab={(tabId) => setParams({ tab: tabId })}
          onBack={() => setParams({ doc: null, tab: null })}
          onRenameDoc={(title) => renameDoc(openDoc.id, title)}
          onMoveDoc={(folder) => moveDoc(openDoc.id, folder)}
          onTogglePin={() => togglePin(openDoc)}
          onDeleteDoc={() => deleteDoc(openDoc)}
          onSetSubjects={(subjects) => setDocSubjects(openDoc.id, subjects)}
          onAddSubject={addSubject}
          onAddTab={addTab}
          onRenameTab={(tabId, title) => updateTab(tabId, { title })}
          onMoveTab={(tabId, patch) => updateTab(tabId, patch)}
          onDeleteTab={deleteTab}
          onSaveTab={saveTabContent}
          onOpenDoc={openDocById}
          onOpenFolder={openFolder}
          onCreateDoc={(fields) => createDoc({ folder: openDoc.folder, ...fields })}
          onOpenSidebar={() => setSidebarOpen(true)}
          aiNotes={aiNotes}
        />
      ) : (
        <Loading label={openLoading ? "Opening note…" : "Loading…"} />
      );
  } else if (mode === "quotes") {
    content = <QuotesView onCountChange={setQuoteCount} />;
  } else if (mode === "saved") {
    content = <SavedView onCountChange={setSavedCount} />;
  } else if (mode === "brain") {
    content = (
      <BrainView
        docs={docs}
        settings={settings}
        suggested={suggested}
        linkIndex={linkIndex}
        folderIndex={folderIndex}
        onOpenDoc={openDocById}
        onAddSubject={addSubject}
        onRenameSubject={renameSubject}
        onDeleteSubject={deleteSubject}
        onSetDocSubjects={setDocSubjects}
        onShowSubject={showSubject}
        onCreateDoc={(subjects) => createDoc({ subjects })}
      />
    );
  } else {
    content = (
      <NotesView
        mode={mode}
        view={customView}
        folderId={mode === "folders" ? folderParam : null}
        docs={docs}
        folders={folders}
        folderIndex={folderIndex}
        settings={settings}
        search={search}
        onClearSearch={() => setSearch("")}
        subjectFilter={mode === "folders" && !folderParam ? subjectParam : null}
        onSubjectFilter={(name) => setParams({ subject: name })}
        onOpenDoc={openDocById}
        onOpenFolder={openFolder}
        onCreateDoc={(folder, subjects) => createDoc({ folder, subjects })}
        onCreateFolder={createFolder}
        onRenameDoc={renameDoc}
        onMoveDoc={moveDoc}
        onDeleteDoc={deleteDoc}
        onTogglePin={togglePin}
        onRenameFolder={renameFolder}
        onColorFolder={colorFolder}
        onDeleteFolder={deleteFolder}
        onEditView={(view) => setViewEditor({ view })}
        onNewView={() => setViewEditor({})}
        onPlanSubject={planSubject}
      />
    );
  }

  const newNoteButton =
    mode === "quotes" || mode === "saved" ? null : (
      <ActionButton tone="primary" Icon={IconNotePlus} onClick={newNoteHere} disabled={loading || !!loadError} title="New note" className="shrink-0">
        <span className="hidden sm:inline">New note</span>
      </ActionButton>
    );
  // Phones: All notes | Brain and the search sit on the page in Notes (no
  // menu to open first); the column (subjects, folders) is one button away.
  const phoneNav = docId || section !== "notes" ? null : (
    <div className="md:hidden px-3 pt-3 pb-2 border-b border-edge shrink-0">
      <NotesModeBar
        activeViewKey={activeViewKey}
        views={settings.views}
        onSelectView={selectView}
        onEditView={(view) => setViewEditor({ view })}
        onDeleteView={deleteView}
        search={search}
        onSearch={sidebarProps.onSearch}
        actions={
          <button
            type="button"
            aria-label="Subjects and folders"
            title="Subjects and folders"
            onClick={() => setSidebarOpen(true)}
            className="shrink-0 h-[30px] w-[30px] grid place-items-center rounded-lg border border-edge text-fg-muted hover:text-fg transition-colors"
          >
            <IconFolder className="w-4 h-4" />
          </button>
        }
      />
    </div>
  );
  const notesColumn = section === "notes";

  return (
    <div className={embedded ? "flex flex-col h-full min-h-0" : "w-full max-w-7xl mx-auto px-3 sm:px-4"}>
      {/* Header */}
      {embedded ? (
        <div className="flex items-center gap-2 px-3 sm:px-4 py-2.5 border-b border-edge shrink-0">
          <h2 className="hidden sm:block shrink-0 text-base font-semibold text-fg">Notebook</h2>
          <SectionTabs compact section={section} counts={counts} onSelect={selectSection} />
          <div className="flex-1" />
          <TasksToggle open={tasksOpen} onToggle={() => setTasksOpen(!tasksOpen)} />
          {newNoteButton}
          {onExpand ? (
            <button
              type="button"
              onClick={onExpand}
              className="p-2 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors"
              aria-label="Open the full notebook"
              title="Open the full notebook"
            >
              <IconExternal className="w-4 h-4" />
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-fg-muted hover:text-fg hover:bg-surface-hover transition-colors"
              aria-label="Close the notebook"
              title="Close (Esc)"
            >
              <IconX className="w-4 h-4" />
            </button>
          ) : null}
        </div>
      ) : (
      <div className="flex items-center gap-3 sm:gap-5 mb-3">
        <h1 className="shrink-0 text-xl sm:text-3xl font-bold bg-gradient-to-r from-gradient-start to-gradient-end bg-clip-text text-transparent leading-tight">
          Notebook
        </h1>
        <SectionTabs section={section} counts={counts} onSelect={selectSection} />
        <div className="flex-1 flex items-center justify-end gap-2 min-w-0">
          <TasksToggle open={tasksOpen} onToggle={() => setTasksOpen(!tasksOpen)} />
          {newNoteButton}
        </div>
      </div>
      )}

      {loadError ? (
        <div className={`flex items-start gap-3 p-4 rounded-2xl border border-danger/40 bg-danger-soft text-danger text-sm ${embedded ? "m-3" : ""}`}>
          <IconAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="flex-1">{loadError}</div>
          <ActionButton size="sm" onClick={load}>
            Retry
          </ActionButton>
        </div>
      ) : (
        <div
          className={
            embedded
              ? "flex flex-1 min-h-0 overflow-hidden"
              : "flex bg-surface/70 backdrop-blur-sm rounded-2xl border border-edge shadow-md overflow-hidden h-[calc(100dvh-14rem)] md:h-[calc(100dvh-10rem)] min-h-[520px] transition-colors duration-300"
          }
        >
          {!notesColumn ? null : columnFolded ? (
            <div className="hidden md:flex w-12 shrink-0 border-r border-edge flex-col min-h-0">
              <NotesRail
                activeViewKey={activeViewKey}
                onSelectView={selectView}
                onExpand={() => {
                  setSearchFromRail(false);
                  setColumnFolded(false);
                }}
                onSearch={() => {
                  setSearchFromRail(true);
                  setColumnFolded(false);
                }}
              />
            </div>
          ) : (
            <div className="hidden md:flex w-64 lg:w-72 shrink-0 border-r border-edge flex-col min-h-0">
              <NotebookSidebar {...sidebarProps} searchStartsOpen={searchFromRail} onCollapse={() => setColumnFolded(true)} />
            </div>
          )}

          <AnimatePresence>
            {sidebarOpen ? (
              <motion.div
                className="fixed inset-0 z-[60] md:hidden"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <div className="absolute inset-0 bg-black/40" onClick={() => setSidebarOpen(false)} />
                <motion.div
                  className="absolute inset-y-0 left-0 w-[85vw] max-w-sm bg-surface border-r border-edge shadow-2xl flex flex-col"
                  initial={{ x: -360 }}
                  animate={{ x: 0 }}
                  exit={{ x: -360 }}
                  transition={{ type: "spring", stiffness: 320, damping: 32 }}
                >
                  <NotebookSidebar {...sidebarProps} onClose={() => setSidebarOpen(false)} />
                </motion.div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {phoneNav}
            {content}
          </div>
          {tasksOpen ? (
            <div className="hidden md:block w-[280px] lg:w-[320px] shrink-0 min-h-0 p-2 border-l border-edge">
              <NotebookTasks onClose={() => setTasksOpen(false)} />
            </div>
          ) : null}
        </div>
      )}

      <ViewEditor
        open={!!viewEditor}
        view={viewEditor?.view || null}
        folders={folders}
        folderIndex={folderIndex}
        subjects={settings.subjects}
        onSave={(fields) => saveView(fields, viewEditor?.view || null)}
        onDelete={viewEditor?.view ? () => deleteView(viewEditor.view) : null}
        onClose={() => setViewEditor(null)}
      />
      {aiNotes ? (
        <AiOutlineDialog subject={planning} ability={aiNotes} onCreate={createFromOutline} onClose={() => setPlanning(null)} />
      ) : null}
    </div>
  );
}
