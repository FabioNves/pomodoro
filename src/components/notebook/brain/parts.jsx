"use client";

// The pieces around the Brain's graph: the stage behind it (glow + dot grid),
// the glass bars (stats, legend, the control dock), the hover card and the
// empty state. Colours come from the theme tokens, so every theme works.

import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { IconBrain, IconFit, IconLink, IconZoomIn, IconZoomOut, SubjectDot, relativeTime } from "@/components/notebook/notebookUi";

export const glass =
  "bg-surface/70 supports-[backdrop-filter]:bg-surface/55 backdrop-blur-xl border border-edge/70 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.35)]";

const mix = (token, pct) => `color-mix(in srgb, var(${token}) ${pct}%, transparent)`;

/** Deep backdrop: two soft glows in the theme's colours and a fading dot grid. */
export function Stage() {
  return (
    <div aria-hidden="true" className="absolute inset-0 overflow-hidden pointer-events-none">
      <div
        className="absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 70% 60% at 18% 12%, ${mix("--primary", 16)}, transparent 70%), radial-gradient(ellipse 60% 55% at 88% 92%, ${mix("--accent", 13)}, transparent 70%), var(--bg)`,
        }}
      />
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(${mix("--fg", 16)} 1px, transparent 1.3px)`,
          backgroundSize: "22px 22px",
          maskImage: "radial-gradient(ellipse 75% 70% at 50% 50%, black 30%, transparent 85%)",
          WebkitMaskImage: "radial-gradient(ellipse 75% 70% at 50% 50%, black 30%, transparent 85%)",
        }}
      />
      {/* A faint scan line across the top edge. */}
      <div className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, transparent, ${mix("--primary", 55)}, transparent)` }} />
    </div>
  );
}

function Stat({ value, label }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span className="text-sm font-semibold tabular-nums text-fg">{value}</span>
      <span className="text-[11px] text-fg-subtle">{label}</span>
    </span>
  );
}

/** Top bar: the brain mark and what the graph holds. */
export function StatsBar({ notes, subjects, links, help }) {
  return (
    <div className={`inline-flex items-center gap-3 pl-1.5 pr-2 py-1.5 rounded-2xl ${glass}`}>
      <span
        className="w-7 h-7 rounded-xl grid place-items-center text-primary"
        style={{ background: mix("--primary", 14), boxShadow: `0 0 18px ${mix("--primary", 35)}` }}
      >
        <IconBrain className="w-4 h-4" />
      </span>
      <Stat value={notes} label={notes === 1 ? "note" : "notes"} />
      <span className="w-px h-4 bg-edge" />
      <Stat value={subjects} label={subjects === 1 ? "subject" : "subjects"} />
      <span className="hidden min-[420px]:block w-px h-4 bg-edge" />
      <span className="hidden min-[420px]:inline-flex">
        <Stat value={links} label={links === 1 ? "link" : "links"} />
      </span>
      {help}
    </div>
  );
}

/** What the shapes mean. */
export function Legend() {
  return (
    <div className={`pointer-events-none inline-flex items-center gap-3 px-3 py-1.5 rounded-xl text-[11px] text-fg-muted ${glass}`}>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="w-2.5 h-2.5 rounded-full shadow-[0_0_8px_var(--primary)]"
          style={{ background: "conic-gradient(#60a5fa, #f472b6, #fbbf24, #34d399, #60a5fa)" }}
        />{" "}
        Subject
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-2.5 h-2.5 rounded-full border-2 border-primary bg-surface grid place-items-center">
          <span className="w-0.5 h-0.5 rounded-full bg-primary" />
        </span>
        Note
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="w-4 border-t-2 border-dashed border-primary/70" /> Link
      </span>
    </div>
  );
}

function DockButton({ label, onClick, active = false, children }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active || undefined}
      onClick={onClick}
      className={`w-8 h-8 sm:w-9 sm:h-9 grid place-items-center rounded-xl transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/50 ${
        active ? "text-primary bg-primary-soft shadow-[0_0_14px_-2px_var(--primary)]" : "text-fg-muted hover:text-fg hover:bg-surface-hover"
      }`}
    >
      {children}
    </button>
  );
}

function IconLoose({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="8.5" strokeDasharray="2.5 3.5" />
    </svg>
  );
}

/** Floating controls: zoom, fit, and whether loose notes are drawn. */
export function Dock({ onZoomIn, onZoomOut, onFit, showOrphans, onToggleOrphans }) {
  return (
    <div className={`inline-flex items-center gap-0.5 p-1 rounded-2xl ${glass}`}>
      <DockButton label="Zoom out" onClick={onZoomOut}>
        <IconZoomOut className="w-4 h-4" />
      </DockButton>
      <DockButton label="Zoom in" onClick={onZoomIn}>
        <IconZoomIn className="w-4 h-4" />
      </DockButton>
      <DockButton label="Fit to view" onClick={onFit}>
        <IconFit className="w-4 h-4" />
      </DockButton>
      <span className="w-px h-5 mx-1 bg-edge" />
      <DockButton
        label={showOrphans ? "Hide notes without subjects or links" : "Show notes without subjects or links"}
        onClick={onToggleOrphans}
        active={showOrphans}
      >
        <IconLoose className="w-4 h-4" />
      </DockButton>
    </div>
  );
}

/** The card over the node under the pointer. */
export function HoverCard({ hover, doc, subject, subjectColors, linkCount, noteCount, folderLabel }) {
  const reduce = useReducedMotion();
  const show = Boolean(hover && (doc || subject));
  // Above the node, or below it when it is near the top edge.
  const below = hover ? hover.y < 140 : false;
  const left = hover ? Math.min(Math.max(hover.x, 130), hover.w - 130) : 0;
  const top = hover ? (below ? hover.y + hover.r + 14 : hover.y - hover.r - 14) : 0;
  return (
    <AnimatePresence>
      {show ? (
        <div
          key={hover.id}
          className="pointer-events-none absolute z-20 w-60"
          style={{ left, top, transform: `translate(-50%, ${below ? "0%" : "-100%"})` }}
        >
        <motion.div
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: below ? -6 : 6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.1 } }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className={`rounded-2xl p-3 ${glass}`}
        >
          {doc ? (
            <>
              <p className="text-sm font-semibold text-fg leading-snug line-clamp-2">{doc.title || "Untitled"}</p>
              <p className="mt-0.5 text-[11px] text-fg-subtle truncate">
                {folderLabel ? `${folderLabel} · ` : ""}
                {relativeTime(doc.updatedAt)}
              </p>
              {doc.preview ? <p className="mt-1.5 text-xs text-fg-muted line-clamp-2">{doc.preview}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {doc.subjects.slice(0, 4).map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-2/80 text-[10px] text-fg-muted">
                    <SubjectDot color={subjectColors.get(s)} className="w-1.5 h-1.5" />
                    {s}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1 text-[10px] text-fg-subtle tabular-nums">
                  <IconLink className="w-3 h-3" />
                  {linkCount}
                </span>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full shrink-0" style={{ background: subject.color, boxShadow: `0 0 10px ${subject.color}` }} />
              <p className="flex-1 min-w-0 text-sm font-semibold text-fg truncate">{subject.name}</p>
              <span className="text-xs tabular-nums text-fg-subtle">
                {noteCount} {noteCount === 1 ? "note" : "notes"}
              </span>
            </div>
          )}
        </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}

/** Nothing yet: a quiet pulsing mark. */
export function EmptyBrain() {
  const reduce = useReducedMotion();
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
      <div className="text-center">
        <div className="relative w-20 h-20 mx-auto grid place-items-center">
          {reduce
            ? null
            : [0, 1].map((i) => (
                <motion.span
                  key={i}
                  className="absolute inset-0 rounded-full border border-primary/40"
                  initial={{ scale: 0.6, opacity: 0.7 }}
                  animate={{ scale: 1.4, opacity: 0 }}
                  transition={{ duration: 2.4, repeat: Infinity, delay: i * 1.2, ease: "easeOut" }}
                />
              ))}
          <span
            className="w-12 h-12 rounded-2xl grid place-items-center text-primary"
            style={{ background: mix("--primary", 14), boxShadow: `0 0 28px ${mix("--primary", 40)}` }}
          >
            <IconBrain className="w-6 h-6" />
          </span>
        </div>
        <p className="mt-3 text-sm font-semibold text-fg">Your second brain starts here</p>
      </div>
    </div>
  );
}
