"use client";

// AI notes (feature `ai_notes`, admin only for now):
//   AiOutlineDialog - a subject's fields, suggested by the AI, reviewed here
//                     (rename, remove, reorder, add) before any note exists.
//   AiWriteDialog   - a draft for the open tab, previewed here, then added
//                     below the text or put in its place.
// Both can look things up on the web first (the server's MCP search); the
// draft then lists its sources at the end. Nothing is stored by the AI
// routes: creating and inserting go through the normal note routes.

import React, { useEffect, useState } from "react";
import { notebookApi } from "@/lib/notebook/client";
import { sanitizeHtml } from "@/lib/notebook/sanitize";
import { AI_NOTE_LIMITS, DRAFT_LENGTHS, OUTLINE_SHAPES, cleanOutline } from "@/lib/notebook/aiNotes";
import { useFeatureGate } from "@/lib/access/client";
import {
  ActionButton,
  IconAlert,
  IconArrowDown,
  IconArrowUp,
  IconGlobe,
  IconPlus,
  IconSparkle,
  IconX,
  Modal,
  Segmented,
  Spinner,
  inputClass,
} from "@/components/notebook/notebookUi";

/* ── what the server can do ────────────────────────────── */

let abilityPromise = null;

/** null while unknown; { ai, web } once asked; false when the feature is not the reader's. */
export function useAiNotes() {
  const gate = useFeatureGate("ai_notes");
  const [ability, setAbility] = useState(null);
  useEffect(() => {
    if (!gate.allowed) return undefined;
    let live = true;
    abilityPromise ||= notebookApi("/api/notebook/ai").catch(() => {
      abilityPromise = null;
      return { ai: false, web: false };
    });
    abilityPromise.then((a) => live && setAbility(a));
    return () => {
      live = false;
    };
  }, [gate.allowed]);
  if (!gate.allowed) return false;
  return ability;
}

/* ── shared bits ───────────────────────────────────────── */

function WebToggle({ checked, onChange, available }) {
  return (
    <label
      className={`inline-flex items-center gap-2 text-sm ${available ? "text-fg-muted cursor-pointer" : "text-fg-subtle cursor-not-allowed"}`}
      title={available ? "Search the web and read a few pages first" : "No search server is set up on this server"}
    >
      <input
        type="checkbox"
        checked={checked && available}
        disabled={!available}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-[var(--primary)]"
      />
      <IconGlobe className="w-4 h-4" />
      Search the web
    </label>
  );
}

function Notice({ tone = "info", children }) {
  const tones = {
    info: "border-edge bg-surface-2/60 text-fg-muted",
    warn: "border-warning/40 bg-warning-soft text-warning",
    error: "border-danger/40 bg-danger-soft text-danger",
  };
  return (
    <div className={`flex items-start gap-2 p-3 rounded-xl border text-sm ${tones[tone]}`}>
      {tone === "info" ? <Spinner className="w-4 h-4 mt-0.5 shrink-0" /> : <IconAlert className="w-4 h-4 mt-0.5 shrink-0" />}
      <span>{children}</span>
    </div>
  );
}

function Sources({ sources }) {
  if (!sources?.length) return null;
  return (
    <details className="text-xs text-fg-subtle">
      <summary className="cursor-pointer hover:text-fg">
        From {sources.length} web page{sources.length === 1 ? "" : "s"}
      </summary>
      <ul className="mt-1.5 space-y-1 pl-4 list-disc">
        {sources.map((s) => (
          <li key={s.url}>
            <a href={s.url} target="_blank" rel="noreferrer" className="hover:text-fg underline-offset-2 hover:underline">
              {s.title || s.domain || s.url}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

const iconButton = "p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover disabled:opacity-30 disabled:pointer-events-none transition-colors";

/* ── outline ───────────────────────────────────────────── */

export function AiOutlineDialog({ subject, ability, onCreate, onClose }) {
  const open = Boolean(subject);
  const [focus, setFocus] = useState("");
  const [useWeb, setUseWeb] = useState(false);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null); // { sources, warnings }
  const [fields, setFields] = useState(null);
  const [shape, setShape] = useState("notes");

  useEffect(() => {
    if (!open) return;
    setFocus("");
    setError(null);
    setResult(null);
    setFields(null);
    setShape("notes");
  }, [open, subject]);

  const webOk = Boolean(ability?.web);

  const suggest = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await notebookApi("/api/notebook/ai/outline", {
        method: "POST",
        body: { subject, focus: focus.trim() || undefined, useWeb: useWeb && webOk },
      });
      setResult({ sources: data.sources, warnings: data.warnings });
      setFields(data.outline.fields);
      if (!data.outline.fields.length) setError("No fields came back. Add a few words about what it is for and try again.");
    } catch (e) {
      setError(e.message || "Could not make an outline.");
    } finally {
      setBusy(false);
    }
  };

  const update = (fn) => setFields((prev) => fn(prev.map((f) => ({ ...f, children: [...f.children] }))));
  const move = (i, by) =>
    update((list) => {
      const j = i + by;
      if (j < 0 || j >= list.length) return list;
      [list[i], list[j]] = [list[j], list[i]];
      return list;
    });

  const kept = fields ? cleanOutline({ fields }).fields : [];
  const create = async () => {
    if (!kept.length) return;
    setCreating(true);
    const ok = await onCreate({ shape, outline: { fields: kept } });
    setCreating(false);
    if (ok) onClose();
  };
  const createLabel =
    shape === "tabs"
      ? `Create a note with ${kept.length} tab${kept.length === 1 ? "" : "s"}`
      : `Create ${kept.length} note${kept.length === 1 ? "" : "s"}`;

  return (
    <Modal
      open={open}
      size="lg"
      title={`Plan ${subject || ""} with AI`}
      onClose={busy || creating ? undefined : onClose}
      footer={
        fields ? (
          <>
            <ActionButton onClick={suggest} busy={busy} disabled={creating}>
              Suggest again
            </ActionButton>
            <ActionButton tone="primary" onClick={create} busy={creating} disabled={busy || !kept.length}>
              {createLabel}
            </ActionButton>
          </>
        ) : (
          <ActionButton tone="primary" Icon={IconSparkle} onClick={suggest} busy={busy} disabled={ability && !ability.ai}>
            {busy ? "Thinking…" : "Suggest fields"}
          </ActionButton>
        )
      }
    >
      <div className="space-y-3">
        <textarea
          value={focus}
          onChange={(e) => setFocus(e.target.value)}
          maxLength={AI_NOTE_LIMITS.focus}
          rows={fields ? 1 : 3}
          placeholder="What is it for? Level, goal, angle… (optional)"
          className={`${inputClass} resize-none`}
        />
        <WebToggle checked={useWeb} onChange={setUseWeb} available={webOk} />

        {ability && !ability.ai ? <Notice tone="error">AI is not set up on this server.</Notice> : null}
        {busy ? <Notice>{useWeb && webOk ? "Searching the web and reading the pages…" : "Asking the AI for an outline…"}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {result?.warnings?.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}

        {fields && fields.length ? (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <Segmented label="How to create them" value={shape} options={OUTLINE_SHAPES} onChange={setShape} />
              <Sources sources={result?.sources} />
            </div>
            <ol className="space-y-2">
              {fields.map((f, i) => (
                <li key={i} className="rounded-xl border border-edge bg-surface-2/40 p-2 space-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="w-5 text-center text-xs tabular-nums text-fg-subtle">{i + 1}</span>
                    <input
                      value={f.title}
                      maxLength={AI_NOTE_LIMITS.title}
                      onChange={(e) => update((list) => ((list[i].title = e.target.value), list))}
                      aria-label={`Field ${i + 1}`}
                      className="flex-1 min-w-0 px-2 py-1 rounded-md bg-transparent border border-transparent hover:border-edge focus:border-focus text-sm font-semibold text-fg outline-none"
                    />
                    <button type="button" className={iconButton} aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      <IconArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" className={iconButton} aria-label="Move down" disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                      <IconArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" className={iconButton} aria-label={`Remove ${f.title}`} onClick={() => update((list) => (list.splice(i, 1), list))}>
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {f.summary ? <p className="pl-7 text-xs text-fg-subtle">{f.summary}</p> : null}
                  {f.children.length ? (
                    <ul className="pl-7 space-y-0.5">
                      {f.children.map((c, j) => (
                        <li key={j} className="flex items-center gap-1.5">
                          <span className="w-1.5 h-1.5 rounded-full bg-edge-strong shrink-0" />
                          <input
                            value={c.title}
                            maxLength={AI_NOTE_LIMITS.title}
                            onChange={(e) => update((list) => ((list[i].children[j] = { ...c, title: e.target.value }), list))}
                            aria-label={`Sub-field of ${f.title}`}
                            className="flex-1 min-w-0 px-2 py-0.5 rounded-md bg-transparent border border-transparent hover:border-edge focus:border-focus text-sm text-fg-muted outline-none"
                          />
                          <button
                            type="button"
                            className={iconButton}
                            aria-label={`Remove ${c.title}`}
                            onClick={() => update((list) => (list[i].children.splice(j, 1), list))}
                          >
                            <IconX className="w-3 h-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {f.children.length < AI_NOTE_LIMITS.children ? (
                    <button
                      type="button"
                      onClick={() => update((list) => (list[i].children.push({ title: "", summary: "" }), list))}
                      className="ml-7 inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg"
                    >
                      <IconPlus className="w-3 h-3" /> Sub-field
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
            {fields.length < AI_NOTE_LIMITS.fields ? (
              <button
                type="button"
                onClick={() => update((list) => [...list, { title: "", summary: "", children: [] }])}
                className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
              >
                <IconPlus className="w-4 h-4" /> Add a field
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

/* ── write a tab ───────────────────────────────────────── */

export function AiWriteDialog({ target, ability, onInsert, onClose }) {
  // target: { docId, tabId, tabTitle, currentText }
  const open = Boolean(target);
  const hasText = Boolean(target?.currentText?.trim());
  const [instructions, setInstructions] = useState("");
  const [length, setLength] = useState("medium");
  const [mode, setMode] = useState("add");
  const [useWeb, setUseWeb] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(null); // { html, sources, warnings }

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDraft(null);
    setMode("add");
  }, [open, target?.tabId]);

  const webOk = Boolean(ability?.web);

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await notebookApi("/api/notebook/ai/draft", {
        method: "POST",
        body: {
          docId: target.docId,
          tabId: target.tabId,
          instructions: instructions.trim() || undefined,
          length,
          mode: hasText ? mode : "replace",
          useWeb: useWeb && webOk,
          currentText: target.currentText || "",
        },
      });
      setDraft({ ...data, html: sanitizeHtml(data.html) });
      if (!data.html) setError("Nothing came back. Try again, or add a few words of instruction.");
    } catch (e) {
      setError(e.message || "Could not write the text.");
    } finally {
      setBusy(false);
    }
  };

  const insert = () => {
    if (!draft?.html) return;
    onInsert(draft.html, hasText ? mode : "replace");
    onClose();
  };

  return (
    <Modal
      open={open}
      size="lg"
      title={`Write “${target?.tabTitle || "this tab"}” with AI`}
      onClose={busy ? undefined : onClose}
      footer={
        draft?.html ? (
          <>
            <ActionButton onClick={write} busy={busy}>
              Try again
            </ActionButton>
            <ActionButton tone="primary" onClick={insert} disabled={busy}>
              {hasText && mode === "add" ? "Add below the text" : hasText ? "Replace the text" : "Insert"}
            </ActionButton>
          </>
        ) : (
          <ActionButton tone="primary" Icon={IconSparkle} onClick={write} busy={busy} disabled={ability && !ability.ai}>
            {busy ? "Writing…" : "Write"}
          </ActionButton>
        )
      }
    >
      <div className="space-y-3">
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          maxLength={AI_NOTE_LIMITS.instructions}
          rows={draft ? 1 : 3}
          placeholder="Anything to focus on? Examples, level, tone… (optional)"
          className={`${inputClass} resize-none`}
        />
        <div className="flex items-center gap-2 flex-wrap">
          <Segmented label="Length" value={length} options={DRAFT_LENGTHS} onChange={setLength} />
          {hasText ? (
            <Segmented
              label="What to do with the text there"
              value={mode}
              options={[
                { value: "add", label: "Add to it" },
                { value: "replace", label: "Replace it" },
              ]}
              onChange={setMode}
            />
          ) : null}
          <WebToggle checked={useWeb} onChange={setUseWeb} available={webOk} />
        </div>

        {ability && !ability.ai ? <Notice tone="error">AI is not set up on this server.</Notice> : null}
        {busy ? <Notice>{useWeb && webOk ? "Searching the web and reading the pages…" : "Writing…"}</Notice> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {draft?.warnings?.map((w) => (
          <Notice key={w} tone="warn">
            {w}
          </Notice>
        ))}

        {draft?.html ? (
          <div className="rounded-xl border border-edge bg-surface-2/40 max-h-[45vh] overflow-y-auto [scrollbar-width:thin]">
            {/* Sanitised with the notebook's allow-list above. */}
            <div className="nb-editor px-4 py-3 text-sm text-fg" dangerouslySetInnerHTML={{ __html: draft.html }} />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
