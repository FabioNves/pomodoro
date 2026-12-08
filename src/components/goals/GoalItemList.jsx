"use client";

import React, { useEffect, useRef } from "react";

export default function GoalItemList({ label, itemLabel, value, onChange, placeholder, disabled }) {
  const fieldset = useRef(null), focusIndex = useRef(null);
  useEffect(() => {
    if (focusIndex.current == null) return;
    fieldset.current?.querySelectorAll("input")[focusIndex.current]?.focus();
    focusIndex.current = null;
  }, [value.length]);
  function add(after = value.length - 1) {
    if (value.length >= 50) return;
    focusIndex.current = after + 1;
    onChange([...value.slice(0, after + 1), "", ...value.slice(after + 1)]);
  }
  return <fieldset ref={fieldset} disabled={disabled} className="space-y-2">
    <legend className="text-sm font-semibold mb-2">{label}</legend>
    {value.map((item, index) => <div key={index} className="flex items-center gap-2">
      <span className="w-4 shrink-0 text-xs text-fg-subtle text-center" aria-hidden="true">{index + 1}.</span>
      <input type="text" aria-label={`${itemLabel} ${index + 1}`} maxLength={4000} value={item} placeholder={placeholder} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); add(index); } }} onChange={(e) => onChange(value.map((entry, at) => at === index ? e.target.value : entry))} className="min-w-0 flex-1 rounded-xl border border-edge bg-surface px-3 py-2 text-sm text-fg focus:outline-none focus:ring-2 focus:ring-primary/40" />
      <button type="button" aria-label={`Remove ${itemLabel.toLowerCase()} ${index + 1}`} onClick={() => onChange(value.filter((_, at) => at !== index))} className="rounded-lg p-2 text-fg-subtle hover:text-fg hover:bg-surface-hover">×</button>
    </div>)}
    <button type="button" disabled={disabled || value.length >= 50} onClick={() => add()} className="rounded-lg px-2 py-1 text-sm text-primary hover:bg-primary-soft disabled:opacity-40">+ Add {itemLabel.toLowerCase()}</button>
  </fieldset>;
}
