"use client";

// "Save to…": shown right after a post is saved (a share from another app,
// an upload, a link) or from a card's menu. The post is already stored; this
// sheet only changes its title and which playlists it is in. A bottom sheet
// on phones, a dialog on wider screens. Skip keeps it as it is.

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import toast from "react-hot-toast";
import { notebookApi } from "@/lib/notebook/client";
import { onSaveTo } from "@/lib/notebook/saveTo";
import { PLAYLIST_LIMITS, byRecentUse, cleanPlaylistName } from "@/lib/notebook/playlists";
import { POST_LIMITS } from "@/lib/notebook/posts";
import { IconCheck, IconPlus, IconX, Spinner } from "@/components/notebook/notebookUi";

export function SaveToSheet({ request, onClose }) {
  const { kind, item } = request;
  const [title, setTitle] = useState(kind === "post" ? item.title || "" : "");
  const [playlists, setPlaylists] = useState(null);
  const [picked, setPicked] = useState(() => new Set(item.playlists || []));
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const newRef = useRef(null);

  useEffect(() => {
    let alive = true;
    notebookApi("/api/notebook/playlists")
      .then((d) => alive && setPlaylists(byRecentUse(d.playlists || [])))
      .catch(() => alive && setPlaylists([]));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (adding) newRef.current?.focus();
  }, [adding]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (id) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const createPlaylist = async () => {
    const name = cleanPlaylistName(newName);
    if (!name) return;
    try {
      const { playlist } = await notebookApi("/api/notebook/playlists", { method: "POST", body: { name } });
      setPlaylists((prev) => [playlist, ...(prev || []).filter((p) => p.id !== playlist.id)]);
      setPicked((prev) => new Set(prev).add(playlist.id));
      setNewName("");
      setAdding(false);
    } catch (e) {
      toast.error(e.message || "Could not create the playlist.");
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      let updated = { ...item, playlists: [...picked] };
      if (kind === "post" && title.trim() !== (item.title || "")) {
        const data = await notebookApi("/api/notebook/posts", { method: "PATCH", body: { id: item.id, title: title.trim().slice(0, POST_LIMITS.title) } });
        updated = { ...data.post, playlists: [...picked] };
      }
      const before = new Set(item.playlists || []);
      const changed = before.size !== picked.size || [...picked].some((id) => !before.has(id));
      if (changed) {
        await notebookApi("/api/notebook/playlists/members", {
          method: "POST",
          body: { [kind === "post" ? "posts" : "bookmarks"]: [item.id], set: [...picked] },
        });
      }
      const names = (playlists || []).filter((p) => picked.has(p.id)).map((p) => p.name);
      toast.success(names.length ? `Saved to ${names.slice(0, 2).join(", ")}${names.length > 2 ? ` +${names.length - 2}` : ""}` : "Saved");
      request.onDone?.(updated);
      onClose();
    } catch (e) {
      toast.error(e.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <motion.div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label="Save to"
        className="w-full sm:max-w-md bg-surface border border-edge shadow-2xl rounded-t-2xl sm:rounded-2xl max-h-[85vh] flex flex-col pb-[env(safe-area-inset-bottom)]"
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 40, opacity: 0 }}
        transition={{ type: "spring", duration: 0.35 }}
      >
        <div className="sm:hidden mx-auto mt-2 h-1 w-10 rounded-full bg-edge-strong" aria-hidden="true" />
        <header className="flex items-center justify-between gap-3 px-5 pt-3 pb-2">
          <h2 className="text-base font-semibold text-fg">Save to…</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover">
            <IconX className="w-4 h-4" />
          </button>
        </header>
        <div className="px-5 pb-3 space-y-4 overflow-y-auto">
          {kind === "post" ? (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-fg-muted">Title</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={POST_LIMITS.title}
                placeholder="Name this post"
                className="w-full px-3 py-2 rounded-lg bg-surface-2 border border-edge text-sm text-fg outline-none focus:border-focus"
              />
            </label>
          ) : null}
          <div className="space-y-2">
            <span className="text-xs font-medium text-fg-muted">Playlists</span>
            {!playlists ? (
              <div className="flex items-center gap-2 text-sm text-fg-subtle">
                <Spinner className="w-4 h-4" /> Loading playlists…
              </div>
            ) : (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Playlists">
                {playlists.map((p) => {
                  const on = picked.has(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(p.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-sm transition-colors ${
                        on ? "bg-primary text-primary-fg border-primary" : "bg-surface-2 border-edge text-fg-muted hover:text-fg"
                      }`}
                    >
                      {on ? <IconCheck className="w-3.5 h-3.5" /> : null}
                      {p.name}
                    </button>
                  );
                })}
                {adding ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-primary/50 bg-surface-2 pl-3 pr-1 py-0.5">
                    <input
                      ref={newRef}
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          createPlaylist();
                        }
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          setAdding(false);
                        }
                      }}
                      maxLength={PLAYLIST_LIMITS.name}
                      placeholder="Playlist name"
                      aria-label="New playlist name"
                      className="w-32 bg-transparent text-sm text-fg outline-none"
                    />
                    <button type="button" onClick={createPlaylist} aria-label="Create playlist" className="p-1 rounded-full text-primary hover:bg-primary-soft">
                      <IconCheck className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAdding(true)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-dashed border-edge-strong text-sm text-fg-muted hover:text-fg hover:border-primary"
                  >
                    <IconPlus className="w-3.5 h-3.5" /> New playlist
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        <footer className="flex items-center justify-end gap-2 px-5 py-3 border-t border-edge">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-lg text-sm text-fg-muted hover:text-fg hover:bg-surface-hover">
            Skip
          </button>
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-fg text-sm font-semibold disabled:opacity-60"
          >
            {busy ? <Spinner className="w-4 h-4" /> : null} Save
          </button>
        </footer>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

/** Mounted once (NativeBridge): opens the sheet whenever openSaveTo() is called. */
export default function SaveToHost() {
  const [request, setRequest] = useState(null);
  useEffect(() => onSaveTo((r) => setRequest({ ...r, key: `${r.kind}:${r.item.id}:${Date.now()}` })), []);
  return <AnimatePresence>{request ? <SaveToSheet key={request.key} request={request} onClose={() => setRequest(null)} /> : null}</AnimatePresence>;
}
