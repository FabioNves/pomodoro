"use client";

// A link out to where the work happens (a movez-studio org, the Lexis admin,
// any site) or to a page of this app, with an inline editor. Used on work
// items and in the Plan; saved through `onSave(link | null)`, which returns
// whether it worked.

import React, { useState } from "react";
import Link from "next/link";
import { isSafeHref, isExternalHref, linkLabel } from "@/lib/business/links";
import { ActionButton, IconEdit, IconExternal, IconPlus, inputClass } from "@/components/business/businessUi";

/** The link itself: a new tab when it leaves the app. */
export function OutLink({ link, className = "", children = null, ...rest }) {
  if (!link?.href) return null;
  const content = children ?? (
    <>
      <IconExternal className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">{link.label}</span>
    </>
  );
  return isExternalHref(link.href) ? (
    <a href={link.href} target="_blank" rel="noopener noreferrer" className={className} {...rest}>
      {content}
    </a>
  ) : (
    <Link href={link.href} className={className} {...rest}>
      {content}
    </Link>
  );
}

export default function LinkField({ value, onSave, addLabel = "Add a link to where the work happens" }) {
  const [editing, setEditing] = useState(false);
  const [href, setHref] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const open = () => {
    setHref(value?.href || "");
    setLabel(value?.label && value.label !== linkLabel(value.href) ? value.label : "");
    setError("");
    setEditing(true);
  };

  const save = async (next) => {
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (ok !== false) setEditing(false);
  };

  const submit = (e) => {
    e.preventDefault();
    const clean = href.trim();
    if (!clean) return save(null);
    if (!isSafeHref(clean)) return setError("Use a web address (https://…) or a page of this app (/…).");
    save({ href: clean, label: label.trim() || linkLabel(clean) });
  };

  if (!editing) {
    return value?.href ? (
      <div className="flex items-center gap-2 min-w-0">
        <OutLink
          link={value}
          className="min-w-0 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline underline-offset-2"
        />
        <button type="button" onClick={open} className="p-1 rounded-md text-fg-subtle hover:text-fg hover:bg-surface-hover" aria-label="Change the link">
          <IconEdit className="w-3.5 h-3.5" />
        </button>
      </div>
    ) : (
      <button type="button" onClick={open} className="inline-flex items-center gap-1.5 text-sm text-fg-muted hover:text-fg">
        <IconPlus className="w-3.5 h-3.5" />
        {addLabel}
      </button>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
      <input
        className={`${inputClass} flex-1 min-w-[12rem]`}
        value={href}
        onChange={(e) => {
          setHref(e.target.value);
          setError("");
        }}
        placeholder="https://…"
        maxLength={300}
        autoFocus
        aria-label="Link"
        aria-invalid={!!error}
      />
      <input
        className={`${inputClass} w-36`}
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        placeholder={href.trim() ? linkLabel(href.trim()) : "Name (optional)"}
        maxLength={60}
        aria-label="Link name"
      />
      <ActionButton type="submit" size="sm" tone="primary" busy={busy}>
        Save
      </ActionButton>
      {value?.href ? (
        <ActionButton size="sm" tone="ghost" onClick={() => save(null)} disabled={busy}>
          Remove
        </ActionButton>
      ) : null}
      <ActionButton size="sm" tone="ghost" onClick={() => setEditing(false)} disabled={busy}>
        Cancel
      </ActionButton>
      {error ? <span className="basis-full text-xs text-danger">{error}</span> : null}
    </form>
  );
}
