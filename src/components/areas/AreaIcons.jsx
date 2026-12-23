"use client";

/*
 * The icons of areas, projects and tasks (and Budget, for the Operations
 * sidebar), thin outlines (picked 2026-12-22): an area is stacked layers, a
 * project a folder, a task a ticked box. Wherever an area, a project or a
 * task is marked, it gets its icon in its colour instead of a dot: the
 * area's colour (`areaText()`), or in a pick list `{ icon, colorClass }` on
 * the option (Dropdown draws it, `textOfSwatch()`). A project has no colour
 * of its own: it takes its area's (the Timeline uses shades of it).
 */

import React from "react";
import { getProjectColorMeta } from "@/lib/projectColors";

function Svg({ className = "w-4 h-4", style, children }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function IconArea(props) {
  return (
    <Svg {...props}>
      <path d="M12 3 3 7.5l9 4.5 9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </Svg>
  );
}

export function IconProject(props) {
  return (
    <Svg {...props}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
    </Svg>
  );
}

export function IconTask(props) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="m8 12.5 2.8 2.8L16.5 9" />
    </Svg>
  );
}

export function IconBudget(props) {
  return (
    <Svg {...props}>
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3" />
      <rect x="4" y="7.5" width="16.5" height="11.5" rx="2.5" />
      <path d="M16 13.2h.01" />
    </Svg>
  );
}

/** The text colour class of an area (its `headerColor`), for its icons. */
export const areaText = (headerColor) => getProjectColorMeta(headerColor).textClass;
