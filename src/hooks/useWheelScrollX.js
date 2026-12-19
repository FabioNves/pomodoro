"use client";
import { useEffect, useRef } from "react";

/**
 * A row that scrolls sideways: a mouse wheel (which only scrolls up and down)
 * moves it left and right while it can still move, and the item marked
 * aria-current is scrolled into view when the row first draws. Returns the
 * ref for the scrolling element.
 */
export function useWheelScrollX() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const current = el.querySelector('[aria-current="page"], [aria-current="true"]');
    if (current && el.scrollWidth > el.clientWidth) {
      const box = el.getBoundingClientRect();
      const item = current.getBoundingClientRect();
      if (item.left < box.left || item.right > box.right) {
        el.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
      }
    }
    const onWheel = (e) => {
      if (e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 0) return;
      const next = Math.min(max, Math.max(0, el.scrollLeft + e.deltaY));
      if (next === el.scrollLeft) return; // at the end: let the page scroll
      e.preventDefault();
      el.scrollLeft = next;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  return ref;
}
