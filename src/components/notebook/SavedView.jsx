"use client";

// Saved: the posts saved to PomoDRIVE (shared, uploaded, linked) and the
// Instagram bookmarks (imported from Instagram's export), in one grid,
// newest first. Filters: All · Shared · Instagram saves, the platform, a
// search, and playlists (a post or a bookmark can be in several). Saving
// anything opens the "Save to…" sheet (title + playlists). The cards, the
// editor and the viewer are PostsView's and BookmarksView's own.

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import { openExternal } from "@/lib/platform";
import { notebookApi } from "@/lib/notebook/client";
import { uploadPost, addFilesToPost, removePostFile } from "@/lib/notebook/postUpload";
import { PLATFORMS, mediaKindOf, mediaTypeOf } from "@/lib/notebook/posts";
import { BOOKMARK_LIMITS } from "@/lib/notebook/bookmarks";
import { isExportFile, readExport } from "@/lib/notebook/bookmarkImport";
import { PLAYLIST_LIMITS, cleanPlaylistName } from "@/lib/notebook/playlists";
import { openSaveTo } from "@/lib/notebook/saveTo";
import PostViewer from "@/components/notebook/PostViewer";
import { PostEditor, PostTile } from "@/components/notebook/PostsView";
import { BookmarkCard, ExportSteps, asPost } from "@/components/notebook/BookmarksView";
import {
  ActionButton,
  EmptyState,
  Field,
  IconAlert,
  IconBookmark,
  IconEdit,
  IconExternal,
  IconLink,
  IconList,
  IconPin,
  IconPlus,
  IconPosts,
  IconSearch,
  IconTrash,
  IconUpload,
  IconX,
  Modal,
  PopoverMenu,
  Segmented,
  Spinner,
  inputClass,
} from "@/components/notebook/notebookUi";

const PAGE = 48;
const SOURCES = [
  { value: "all", label: "All" },
  { value: "post", label: "Shared" },
  { value: "bookmark", label: "Instagram saves" },
];
const chip = (on) =>
  `inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium transition-colors ${
    on ? "bg-primary-soft border-primary/40 text-primary" : "bg-surface-2 border-edge text-fg-muted hover:text-fg"
  }`;
const sortTime = (it) => new Date(it.type === "post" ? it.data.createdAt : it.data.savedAt || it.data.importedAt || 0).getTime() || 0;

/** "Import Instagram saves": the export goes into a playlist named after the account (or another, or none). */
function ImportToPlaylist({ draft, playlists, onClose, onImport }) {
  const [target, setTarget] = useState("new");
  const [name, setName] = useState("");
  useEffect(() => {
    if (!draft) return;
    const suggested = cleanPlaylistName(draft.account || "") || "Instagram";
    const existing = playlists.find((p) => p.name.toLowerCase() === suggested.toLowerCase());
    setTarget(existing ? existing.id : "new");
    setName(suggested);
  }, [draft, playlists]);
  return (
    <Modal
      open={!!draft}
      title="Import Instagram saves"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <ActionButton onClick={onClose}>Cancel</ActionButton>
          <ActionButton tone="primary" onClick={() => onImport(target === "new" ? { name } : target === "none" ? null : { id: target })} disabled={target === "new" && !cleanPlaylistName(name)}>
            Import {draft?.items.length || 0}
          </ActionButton>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-fg-muted">{draft?.items.length || 0} posts in {draft?.name}. Ones already here are refreshed, not doubled.</p>
        <Field label="Playlist" hint="They also stay in any playlist they are in already.">
          <select value={target} onChange={(e) => setTarget(e.target.value)} className={inputClass}>
            <option value="new">New playlist…</option>
            {playlists.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
            <option value="none">No playlist</option>
          </select>
        </Field>
        {target === "new" ? (
          <Field label="New playlist name">
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={PLAYLIST_LIMITS.name} className={inputClass} />
          </Field>
        ) : null}
      </div>
    </Modal>
  );
}

export default function SavedView({ onCountChange }) {
  const [posts, setPosts] = useState([]);
  const [bookmarks, setBookmarks] = useState([]);
  const [playlists, setPlaylists] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [source, setSource] = useState("all");
  const [platform, setPlatform] = useState("all");
  const [playlist, setPlaylist] = useState("all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [viewingKey, setViewingKey] = useState(null);
  const [editing, setEditing] = useState(null);
  const [uploading, setUploading] = useState(0);
  const [importDraft, setImportDraft] = useState(null);
  const [importing, setImporting] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [naming, setNaming] = useState(null); // { playlist? } rename / new
  const fileRef = useRef(null);
  const exportRef = useRef(null);
  const mounted = useRef(true);
  const countRef = useRef(onCountChange);
  countRef.current = onCountChange;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const [p, b, l] = await Promise.all([
        notebookApi("/api/notebook/posts"),
        notebookApi("/api/notebook/bookmarks"),
        notebookApi("/api/notebook/playlists"),
      ]);
      if (!mounted.current) return;
      setPosts(p.posts || []);
      setBookmarks(b.bookmarks || []);
      setPlaylists(l.playlists || []);
    } catch (e) {
      if (mounted.current) setError(e.message || "Could not load what you saved.");
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    countRef.current?.(posts.length + bookmarks.length);
  }, [posts.length, bookmarks.length]);
  useEffect(() => setShown(PAGE), [source, platform, playlist, search]);

  const reloadPlaylists = useCallback(
    () => notebookApi("/api/notebook/playlists").then((l) => mounted.current && setPlaylists(l.playlists || [])).catch(() => {}),
    [],
  );

  /* ── one list ─────────────────────────────────────── */
  const items = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = [
      ...(source === "bookmark" ? [] : posts.map((data) => ({ type: "post", key: `p:${data.id}`, data }))),
      ...(source === "post" ? [] : bookmarks.map((data) => ({ type: "bookmark", key: `b:${data.id}`, data }))),
    ].filter(({ type, data }) => {
      const plat = type === "post" ? data.platform : "instagram";
      if (platform !== "all" && plat !== platform) return false;
      if (playlist !== "all" && !(data.playlists || []).includes(playlist)) return false;
      if (!needle) return true;
      const text = type === "post" ? `${data.title} ${data.note} ${(data.tags || []).join(" ")}` : `${data.caption} ${data.ownerUsername} ${data.ownerName}`;
      return text.toLowerCase().includes(needle);
    });
    return list.sort((a, b) => Number(Boolean(b.data.pinned)) - Number(Boolean(a.data.pinned)) || sortTime(b) - sortTime(a));
  }, [posts, bookmarks, source, platform, playlist, search]);

  const platformsPresent = useMemo(() => {
    const counts = new Map();
    if (source !== "bookmark") for (const p of posts) counts.set(p.platform, (counts.get(p.platform) || 0) + 1);
    if (source !== "post" && bookmarks.length) counts.set("instagram", (counts.get("instagram") || 0) + bookmarks.length);
    return PLATFORMS.filter((p) => counts.has(p.key)).map((p) => ({ ...p, count: counts.get(p.key) }));
  }, [posts, bookmarks, source]);

  const index = viewingKey ? items.findIndex((i) => i.key === viewingKey) : -1;
  const viewingItem = index >= 0 ? items[index] : null;

  /* ── saving ───────────────────────────────────────── */
  const replaceItem = (type, updated) => {
    if (type === "post") setPosts((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
    else setBookmarks((prev) => prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)));
  };
  const saveTo = (type, data) =>
    openSaveTo({
      kind: type,
      item: data,
      onDone: (updated) => {
        replaceItem(type, updated);
        reloadPlaylists();
      },
    });

  const addFiles = async (files) => {
    const media = [...files].filter((f) => mediaKindOf(mediaTypeOf(f))).slice(0, 25);
    if (!media.length) {
      toast.error("Choose images or videos.");
      return;
    }
    setUploading((n) => n + media.length);
    for (const file of media) {
      try {
        const { post } = await uploadPost(file, {});
        if (!mounted.current) return;
        setPosts((prev) => [post, ...prev]);
        if (media.length === 1) saveTo("post", post);
      } catch (e) {
        toast.error(e.message || `Could not upload ${file.name || "the file"}.`);
      } finally {
        if (mounted.current) setUploading((n) => n - 1);
      }
    }
  };

  const savePost = async (fields) => {
    const post = editing?.id ? editing : null;
    try {
      if (post) {
        const data = await notebookApi("/api/notebook/posts", { method: "PATCH", body: { id: post.id, ...fields } });
        replaceItem("post", data.post);
      } else {
        const data = await notebookApi("/api/notebook/posts", { method: "POST", body: fields });
        setPosts((prev) => [data.post, ...prev]);
        setEditing(null);
        saveTo("post", data.post);
      }
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the post.");
      return false;
    }
  };

  const togglePin = async (post) => {
    replaceItem("post", { ...post, pinned: !post.pinned });
    try {
      await notebookApi("/api/notebook/posts", { method: "PATCH", body: { id: post.id, pinned: !post.pinned } });
    } catch (e) {
      replaceItem("post", post);
      toast.error(e.message || "Could not update the post.");
    }
  };

  const deletePost = async (post) => {
    if (!window.confirm(`Delete “${post.title || "this post"}”? The file is removed too.`)) return;
    try {
      await notebookApi("/api/notebook/posts", { method: "DELETE", body: { id: post.id } });
      setPosts((prev) => prev.filter((p) => p.id !== post.id));
      setViewingKey(null);
    } catch (e) {
      toast.error(e.message || "Could not delete the post.");
    }
  };

  const removeBookmark = async (bookmark) => {
    try {
      await notebookApi("/api/notebook/bookmarks", { method: "DELETE", body: { ids: [bookmark.id] } });
      setBookmarks((prev) => prev.filter((b) => b.id !== bookmark.id));
      setViewingKey(null);
    } catch (e) {
      toast.error(e.message || "Could not remove the bookmark.");
    }
  };

  /* ── playlists ────────────────────────────────────── */
  const namePlaylist = async (value) => {
    const name = cleanPlaylistName(value);
    if (!name) return false;
    try {
      if (naming?.playlist) {
        const { playlist: p } = await notebookApi("/api/notebook/playlists", { method: "PATCH", body: { id: naming.playlist.id, name } });
        setPlaylists((prev) => prev.map((x) => (x.id === p.id ? { ...x, name: p.name } : x)));
      } else {
        const { playlist: p } = await notebookApi("/api/notebook/playlists", { method: "POST", body: { name } });
        setPlaylists((prev) => [...prev.filter((x) => x.id !== p.id), p]);
        setPlaylist(p.id);
      }
      setNaming(null);
      return true;
    } catch (e) {
      toast.error(e.message || "Could not save the playlist.");
      return false;
    }
  };
  const deletePlaylist = async (p) => {
    if (!window.confirm(`Delete the playlist “${p.name}”? Its posts stay in Saved.`)) return;
    try {
      await notebookApi("/api/notebook/playlists", { method: "DELETE", body: { id: p.id } });
      setPlaylists((prev) => prev.filter((x) => x.id !== p.id));
      const drop = (list) => list.map((x) => ({ ...x, playlists: (x.playlists || []).filter((id) => id !== p.id) }));
      setPosts(drop);
      setBookmarks(drop);
      setPlaylist("all");
    } catch (e) {
      toast.error(e.message || "Could not delete the playlist.");
    }
  };

  /* ── Instagram import ─────────────────────────────── */
  const takeExport = async (files) => {
    const file = [...files].find(isExportFile);
    if (!file) {
      toast.error("Choose the ZIP from Instagram, or saved_posts.html / .json from inside it.");
      return;
    }
    setImporting({ name: file.name, done: 0, total: 0 });
    try {
      const { items: list, account } = await readExport(file);
      if (mounted.current) setImportDraft({ name: file.name, items: list, account });
    } catch (e) {
      toast.error(e.message || "Could not read that file.");
    } finally {
      if (mounted.current) setImporting(null);
    }
  };
  const runImport = async (target) => {
    const { name, items: list } = importDraft;
    setImportDraft(null);
    setImporting({ name, done: 0, total: list.length });
    try {
      let playlistId = target?.id || null;
      if (target?.name) playlistId = (await notebookApi("/api/notebook/playlists", { method: "POST", body: { name: target.name } })).playlist.id;
      let added = 0;
      for (let i = 0; i < list.length; i += BOOKMARK_LIMITS.batch) {
        const batch = list.slice(i, i + BOOKMARK_LIMITS.batch);
        const data = await notebookApi("/api/notebook/bookmarks", { method: "POST", body: { playlist: playlistId, items: batch } });
        added += data.added;
        if (mounted.current) setImporting({ name, done: i + batch.length, total: list.length });
      }
      toast.success(added ? `${added} new Instagram saves imported.` : `Nothing new: all ${list.length} were already here.`);
      await load({ quiet: true });
      if (playlistId) setPlaylist(playlistId);
    } catch (e) {
      toast.error(e.message || "Could not import that file.");
      load({ quiet: true });
    } finally {
      if (mounted.current) setImporting(null);
    }
  };

  /* ── render ───────────────────────────────────────── */
  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-sm text-fg-muted">
        <Spinner className="w-4 h-4" /> Loading what you saved…
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="flex items-start gap-3 p-4 rounded-2xl border border-danger/40 bg-danger-soft text-danger text-sm max-w-md">
          <IconAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <ActionButton size="sm" onClick={() => load()}>Retry</ActionButton>
        </div>
      </div>
    );
  }

  const postCtx = {
    onOpen: (post) => setViewingKey(`p:${post.id}`),
    menu: (post) =>
      [
        { label: "Save to playlist…", Icon: IconList, onClick: () => saveTo("post", post) },
        { label: post.pinned ? "Unpin" : "Pin to top", Icon: IconPin, onClick: () => togglePin(post) },
        { label: "Edit details", Icon: IconEdit, onClick: () => setEditing(post) },
        post.sourceUrl ? { label: "Open the original", Icon: IconExternal, onClick: () => openExternal(post.sourceUrl) } : null,
        { divider: true },
        { label: "Delete post", Icon: IconTrash, danger: true, onClick: () => deletePost(post) },
      ].filter(Boolean),
  };
  const bookmarkMenu = (b) => [
    { label: "Save to playlist…", Icon: IconList, onClick: () => saveTo("bookmark", b) },
    { label: "Open on Instagram", Icon: IconExternal, onClick: () => openExternal(b.url) },
    { divider: true },
    { label: "Remove", Icon: IconTrash, danger: true, onClick: () => removeBookmark(b) },
  ];
  const current = playlists.find((p) => p.id === playlist);
  const total = posts.length + bookmarks.length;
  const viewing = viewingItem ? (viewingItem.type === "post" ? viewingItem.data : asPost(viewingItem.data)) : null;

  return (
    <div
      className="relative flex-1 min-h-0 flex flex-col"
      onDragOver={(e) => {
        if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
      }}
      onDrop={(e) => {
        const files = [...(e.dataTransfer?.files || [])];
        if (!files.length) return;
        e.preventDefault();
        if (files.some(isExportFile)) takeExport(files);
        else addFiles(files);
      }}
    >
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-edge flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-fg leading-tight">Saved</h2>
            <p className="text-[11px] text-fg-subtle">
              {posts.length} shared · {bookmarks.length} Instagram saves
              {uploading ? ` · uploading ${uploading}…` : ""}
              {importing ? ` · importing ${importing.done}/${importing.total || "…"}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <label className="relative">
              <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-fg-subtle pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                aria-label="Search saved"
                className="w-32 sm:w-44 pl-8 pr-2 py-1.5 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none placeholder:text-fg-subtle focus:border-focus [&::-webkit-search-cancel-button]:appearance-none"
              />
            </label>
            <ActionButton size="sm" Icon={IconLink} onClick={() => setEditing({ draft: {} })}>
              Link
            </ActionButton>
            <ActionButton size="sm" tone="primary" Icon={IconUpload} onClick={() => fileRef.current?.click()}>
              Files
            </ActionButton>
            <PopoverMenu
              label="More ways to add"
              items={[
                { label: "Import Instagram saves", Icon: IconBookmark, onClick: () => exportRef.current?.click() },
                { label: "How to get the Instagram file", Icon: IconAlert, onClick: () => setHelpOpen(true) },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Segmented label="Source" value={source} onChange={setSource} options={SOURCES} />
          {platformsPresent.length > 1 && source !== "bookmark" ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {platformsPresent.map((p) => (
                <button key={p.key} type="button" onClick={() => setPlatform(platform === p.key ? "all" : p.key)} className={chip(platform === p.key)} aria-pressed={platform === p.key}>
                  {p.label}
                  <span className="text-[10px] tabular-nums text-fg-subtle">{p.count}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] -mx-1 px-1" role="group" aria-label="Playlists">
          <IconList className="w-4 h-4 shrink-0 text-fg-subtle" />
          <button type="button" onClick={() => setPlaylist("all")} className={chip(playlist === "all")} aria-pressed={playlist === "all"}>
            Everything
          </button>
          {playlists.map((p) => (
            <button key={p.id} type="button" onClick={() => setPlaylist(playlist === p.id ? "all" : p.id)} className={`${chip(playlist === p.id)} shrink-0`} aria-pressed={playlist === p.id}>
              {p.name}
              <span className="text-[10px] tabular-nums text-fg-subtle">{(p.posts || 0) + (p.bookmarks || 0)}</span>
            </button>
          ))}
          <button type="button" onClick={() => setNaming({})} className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-dashed border-edge-strong text-xs text-fg-muted hover:text-fg">
            <IconPlus className="w-3 h-3" /> Playlist
          </button>
          {current ? (
            <PopoverMenu
              label={`Options for ${current.name}`}
              items={[
                { label: "Rename", Icon: IconEdit, onClick: () => setNaming({ playlist: current }) },
                { divider: true },
                { label: "Delete playlist", Icon: IconTrash, danger: true, onClick: () => deletePlaylist(current) },
              ]}
            />
          ) : null}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 [scrollbar-width:thin]">
        {items.length ? (
          <>
            <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {items.slice(0, shown).map((it) =>
                it.type === "post" ? (
                  <PostTile key={it.key} post={it.data} ctx={postCtx} layout="grid" />
                ) : (
                  <BookmarkCard key={it.key} bookmark={it.data} selecting={false} selected={false} onActivate={() => setViewingKey(it.key)} menu={bookmarkMenu(it.data)} />
                ),
              )}
            </div>
            {items.length > shown ? (
              <div className="flex justify-center pt-4">
                <ActionButton size="sm" onClick={() => setShown((n) => n + PAGE)}>Show more ({items.length - shown} left)</ActionButton>
              </div>
            ) : null}
          </>
        ) : total ? (
          <EmptyState
            Icon={IconSearch}
            title="Nothing matches"
            hint={current ? `Nothing in “${current.name}” matches. Add posts from their ⋯ menu → Save to playlist.` : "Try another filter or search."}
            action={
              <ActionButton size="sm" Icon={IconX} onClick={() => { setSearch(""); setPlatform("all"); setPlaylist("all"); setSource("all"); }}>
                Clear filters
              </ActionButton>
            }
          />
        ) : (
          <EmptyState
            Icon={IconPosts}
            title="Nothing saved yet"
            hint="Share a post to PomoDRIVE from your phone, drop images or videos here, add a link, or import your Instagram saves."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ActionButton size="sm" tone="primary" Icon={IconUpload} onClick={() => fileRef.current?.click()}>Choose files</ActionButton>
                <ActionButton size="sm" Icon={IconLink} onClick={() => setEditing({ draft: {} })}>Add a link</ActionButton>
                <ActionButton size="sm" Icon={IconBookmark} onClick={() => exportRef.current?.click()}>Import Instagram saves</ActionButton>
              </div>
            }
          />
        )}
      </div>

      <input ref={fileRef} type="file" accept="image/*,video/*" multiple className="hidden" onChange={(e) => { addFiles(e.target.files || []); e.target.value = ""; }} />
      <input ref={exportRef} type="file" accept=".zip,.html,.htm,.json,application/zip,text/html,application/json" className="hidden" onChange={(e) => { takeExport(e.target.files || []); e.target.value = ""; }} />

      <PostViewer
        post={viewing}
        hasPrev={index > 0}
        hasNext={index >= 0 && index < items.length - 1}
        onPrev={() => index > 0 && setViewingKey(items[index - 1].key)}
        onNext={() => index >= 0 && index < items.length - 1 && setViewingKey(items[index + 1].key)}
        onClose={() => setViewingKey(null)}
        onEdit={viewingItem?.type === "post" ? (post) => setEditing(post) : null}
        onTogglePin={viewingItem?.type === "post" ? togglePin : null}
        onDelete={() => (viewingItem?.type === "post" ? deletePost(viewingItem.data) : removeBookmark(viewingItem.data))}
        deleteLabel={viewingItem?.type === "bookmark" ? "Remove bookmark" : "Delete post"}
        onAddFiles={
          viewingItem?.type === "post"
            ? async (post, files) => {
                const media = [...files].filter((f) => mediaKindOf(mediaTypeOf(f)));
                if (!media.length) return 0;
                try {
                  const data = await addFilesToPost(post.id, media);
                  replaceItem("post", data.post);
                  return media.length;
                } catch (e) {
                  toast.error(e.message || "Could not add the files.");
                  return 0;
                }
              }
            : null
        }
        onRemoveFile={
          viewingItem?.type === "post"
            ? async (post, i) => {
                try {
                  replaceItem("post", (await removePostFile(post.id, i)).post);
                } catch (e) {
                  toast.error(e.message || "Could not remove the file.");
                }
              }
            : null
        }
      />

      <PostEditor
        key={editing?.id || editing?.draft?.sourceUrl || "new"}
        open={!!editing}
        post={editing?.id ? editing : null}
        draft={editing?.draft || null}
        title={editing?.id ? "Edit post" : "Save a post by link"}
        onClose={() => setEditing(null)}
        onSave={savePost}
      />

      <ImportToPlaylist draft={importDraft} playlists={playlists} onClose={() => setImportDraft(null)} onImport={runImport} />

      <Modal open={helpOpen} title="Get your Instagram saves" onClose={() => setHelpOpen(false)}>
        <ExportSteps />
      </Modal>

      <PlaylistNameDialog naming={naming} onClose={() => setNaming(null)} onSave={namePlaylist} />
    </div>
  );
}

function PlaylistNameDialog({ naming, onClose, onSave }) {
  const [name, setName] = useState("");
  useEffect(() => setName(naming?.playlist?.name || ""), [naming]);
  return (
    <Modal
      open={!!naming}
      title={naming?.playlist ? "Rename playlist" : "New playlist"}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <ActionButton onClick={onClose}>Cancel</ActionButton>
          <ActionButton tone="primary" onClick={() => onSave(name)} disabled={!cleanPlaylistName(name)}>Save</ActionButton>
        </div>
      }
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSave(name)}
        maxLength={PLAYLIST_LIMITS.name}
        placeholder="e.g. Reels to remake"
        aria-label="Playlist name"
        className={inputClass}
      />
    </Modal>
  );
}
