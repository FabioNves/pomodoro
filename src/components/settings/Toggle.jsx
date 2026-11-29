"use client";

import React from "react";

/** On/off switch drawn with the theme tokens. */
export default function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-11 h-6 rounded-full border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus/50 ${
        checked ? "bg-primary border-primary" : "bg-edge border-edge"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full shadow transition-transform ${
          checked ? "translate-x-5 bg-primary-fg" : "bg-surface"
        }`}
      />
    </button>
  );
}
