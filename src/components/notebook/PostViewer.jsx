"use client";

// Full-screen viewer for a saved post: the image or video large, its note
// and link beside it, and arrow keys to move through the collection. A link
// post from a site with a player (embedFor()) plays in the viewer too.
// Pin and edit are optional: Bookmarks leaves them out. A post with several
// files (screenshots) shows them as a strip under the media; with onAddFiles /
// onRemoveFile the strip also adds and removes them.

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { apiUrl, openExternal } from "@/lib/platform";
import { embedFor, platformLabel, formatBytes, formatDuration } from "@/lib/notebook/posts";
import {
  ActionButton,
  IconChevronRight,
  IconEdit,
  IconExternal,
  IconPin,
  IconTrash,
  IconX,
  formatDate,
} from "@/components/notebook/notebookUi";

export default function PostViewer({
  post,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  onEdit = null,
  onDelete,
  onTogglePin = null,
  deleteLabel = "Delete post",
  onAddFiles = null,
  onRemoveFile = null,
}) {
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const picker = useRef(null);
  const postId = post?.id;
  useEffect(() => setActive(0), [postId]);
  useEffect(() => {
    if (!post) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && hasPrev) onPrev();
      else if (e.key === "ArrowRight" && hasNext) onNext();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [post, hasPrev, hasNext, onPrev, onNext, onClose]);

  if (typeof document === "undefined") return null;

  // A link from YouTube, Vimeo, Instagram or TikTok plays right here.
  const embed = post && !post.url ? embedFor(post.sourceUrl) : null;
  // The file on stage: one of the post's files, or the post itself (older DTOs).
  const files = post?.files?.length ? post.files : post?.url ? [{ index: 0, kind: post.kind, url: post.url, thumbUrl: post.thumbUrl }] : [];
  const cur = files[Math.min(active, Math.max(0, files.length - 1))] || null;
  const showStrip = !!post && (files.length > 1 || !!onAddFiles);
  const addPicked = async (e) => {
    const list = [...(e.target.files || [])];
    e.target.value = "";
    if (!list.length || !onAddFiles) return;
    setBusy(true);
    try {
      const count = await onAddFiles(post, list);
      if (count) setActive(files.length);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <AnimatePresence>
      {post ? (
        <motion.div
          className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex flex-col"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <header className="flex items-center gap-2 px-4 py-3 text-white/90 shrink-0">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold truncate">{post.title || "Untitled post"}</p>
              <p className="text-[11px] text-white/60 truncate">
                {platformLabel(post.platform)} · {formatDate(post.createdAt)}
                {post.size ? ` · ${formatBytes(post.size)}` : ""}
                {post.duration ? ` · ${formatDuration(post.duration)}` : ""}
                {post.width ? ` · ${post.width}×${post.height}` : ""}
              </p>
            </div>
            {onTogglePin ? (
              <button
                type="button"
                onClick={() => onTogglePin(post)}
                title={post.pinned ? "Unpin" : "Pin to top"}
                aria-label={post.pinned ? "Unpin" : "Pin to top"}
                className={`p-2 rounded-lg hover:bg-white/10 transition-colors ${post.pinned ? "text-accent" : "text-white/80"}`}
              >
                <IconPin className="w-4 h-4" />
              </button>
            ) : null}
            {onEdit ? (
              <button
                type="button"
                onClick={() => onEdit(post)}
                title="Edit details"
                aria-label="Edit details"
                className="p-2 rounded-lg text-white/80 hover:bg-white/10 transition-colors"
              >
                <IconEdit className="w-4 h-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onDelete(post)}
              title={deleteLabel}
              aria-label={deleteLabel}
              className="p-2 rounded-lg text-white/80 hover:bg-white/10 hover:text-danger transition-colors"
            >
              <IconTrash className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-lg text-white/80 hover:bg-white/10 transition-colors"
            >
              <IconX className="w-5 h-5" />
            </button>
          </header>

          <div className="flex-1 min-h-0 flex items-center gap-2 px-2 sm:px-4 pb-2">
            <button
              type="button"
              onClick={onPrev}
              disabled={!hasPrev}
              aria-label="Previous post"
              className="shrink-0 p-2 rounded-full text-white/80 hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent transition-colors"
            >
              <IconChevronRight className="w-6 h-6 rotate-180" />
            </button>

            <motion.div
              key={post.id}
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.18 }}
              className="flex-1 min-w-0 h-full flex items-center justify-center"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {cur?.kind === "video" && cur.url ? (
                // apiUrl(): the shells serve the page from the bundle, so a
                // relative media path has to point back at the API.
                <video
                  key={cur.url}
                  src={apiUrl(cur.url)}
                  poster={cur.thumbUrl ? apiUrl(cur.thumbUrl) : undefined}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-full max-w-full rounded-xl bg-black"
                />
              ) : cur?.kind === "image" && cur.url ? (
                <img src={apiUrl(cur.url)} alt={post.title || "Saved post"} className="max-h-full max-w-full rounded-xl object-contain" />
              ) : embed ? (
                // A size container, so the player can be as large as the
                // space allows in either direction and keep its shape.
                <div className="w-full h-full flex items-center justify-center" style={{ containerType: "size" }}>
                  <iframe
                    key={embed.src}
                    src={embed.src}
                    title={post.title || `${platformLabel(post.platform)} post`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; fullscreen; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                    // YouTube refuses to play in a frame that sends no referrer.
                    referrerPolicy="strict-origin-when-cross-origin"
                    className="block rounded-xl bg-black border-0"
                    style={{
                      width: `min(100cqw, calc(100cqh * ${embed.ratio}))`,
                      aspectRatio: String(embed.ratio),
                    }}
                  />
                </div>
              ) : (
                <div className="max-w-md w-full rounded-2xl bg-surface border border-edge p-6 text-center space-y-3">
                  <p className="text-sm text-fg">{post.title || post.sourceUrl}</p>
                  {post.sourceUrl ? (
                    <ActionButton tone="primary" Icon={IconExternal} onClick={() => openExternal(post.sourceUrl)}>
                      Open the post
                    </ActionButton>
                  ) : null}
                </div>
              )}
            </motion.div>

            <button
              type="button"
              onClick={onNext}
              disabled={!hasNext}
              aria-label="Next post"
              className="shrink-0 p-2 rounded-full text-white/80 hover:bg-white/10 disabled:opacity-20 disabled:hover:bg-transparent transition-colors"
            >
              <IconChevronRight className="w-6 h-6" />
            </button>
          </div>

          {showStrip ? (
            <div className="shrink-0 px-4 pb-2 flex items-center gap-2 overflow-x-auto [scrollbar-width:thin]" onMouseDown={(e) => e.stopPropagation()} aria-label="Files of this post">
              {files.map((f, i) => (
                <div key={f.url || i} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setActive(i)}
                    aria-label={`Show file ${i + 1} of ${files.length}`}
                    aria-current={cur === f || undefined}
                    className={`block w-14 h-14 rounded-lg overflow-hidden border-2 transition-colors ${cur === f ? "border-primary" : "border-white/15 hover:border-white/40"}`}
                  >
                    {f.thumbUrl || f.kind === "image" ? (
                      <img src={apiUrl(f.thumbUrl || f.url)} alt="" className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      <span className="w-full h-full flex items-center justify-center bg-white/10 text-[10px] text-white/80">Video</span>
                    )}
                  </button>
                  {onRemoveFile && (files.length > 1 || post.sourceUrl) ? (
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm("Remove this file from the post?")) return;
                        await onRemoveFile(post, i);
                        setActive((a) => Math.max(0, Math.min(a, files.length - 2)));
                      }}
                      aria-label={`Remove file ${i + 1}`}
                      title="Remove"
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-black/80 text-white/90 hover:bg-danger flex items-center justify-center"
                    >
                      <IconX className="w-3 h-3" />
                    </button>
                  ) : null}
                </div>
              ))}
              {onAddFiles ? (
                <>
                  <input ref={picker} type="file" accept="image/*,video/*" multiple hidden onChange={addPicked} />
                  <button
                    type="button"
                    disabled={busy || files.length >= 12}
                    onClick={() => picker.current?.click()}
                    className="shrink-0 h-14 px-3 rounded-lg border-2 border-dashed border-white/25 text-xs text-white/85 hover:border-white/50 disabled:opacity-40"
                  >
                    {busy ? "Adding…" : "+ Add screenshots"}
                  </button>
                </>
              ) : null}
            </div>
          ) : null}

          {post.note || post.sourceUrl || post.tags?.length ? (
            <footer
              className="shrink-0 px-4 py-3 bg-black/40 text-white/85 space-y-2"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {post.note ? <p className="text-sm whitespace-pre-wrap max-w-3xl max-h-32 overflow-y-auto [scrollbar-width:thin]">{post.note}</p> : null}
              <div className="flex flex-wrap items-center gap-2">
                {post.tags?.map((t) => (
                  <span key={t} className="px-2 py-0.5 rounded-full bg-white/10 text-[11px]">
                    #{t}
                  </span>
                ))}
                {post.sourceUrl ? (
                  <button
                    type="button"
                    onClick={() => openExternal(post.sourceUrl)}
                    className="inline-flex items-center gap-1 text-xs text-white/80 hover:text-white underline underline-offset-2"
                  >
                    <IconExternal className="w-3.5 h-3.5" />
                    Original post
                  </button>
                ) : null}
              </div>
            </footer>
          ) : null}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
