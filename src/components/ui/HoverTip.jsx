"use client";

/*
 * A hover card in the app's style, for anything that needs more than a
 * `title` can say (lists, colours, bold dates). One host per screen:
 *
 *   const [tip, tipHost] = useHoverTip();
 *   <div {...tip(() => <Card … />)} />   // rendered only while shown
 *   {tipHost}
 *
 * It follows the pointer, flips to stay on screen, never takes the pointer
 * itself, and also opens on keyboard focus. Moving the pointer re-renders
 * only the host, not the screen that uses it.
 */

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const TipHost = forwardRef(function TipHost(_, ref) {
  const [tip, setTip] = useState(null); // { render, x, y }
  const [pos, setPos] = useState(null);
  const card = useRef(null);

  useImperativeHandle(
    ref,
    () => ({
      show: (render, x, y) => setTip({ render, x, y }),
      move: (x, y) => setTip((t) => (t ? { ...t, x, y } : t)),
      hide: () => setTip(null),
    }),
    [],
  );

  useLayoutEffect(() => {
    if (!tip || !card.current) return setPos(null);
    const { width, height } = card.current.getBoundingClientRect();
    const gap = 14;
    let left = tip.x + gap;
    let top = tip.y + gap;
    if (left + width > window.innerWidth - 8) left = Math.max(8, tip.x - gap - width);
    if (top + height > window.innerHeight - 8) top = Math.max(8, tip.y - gap - height);
    setPos({ left, top });
  }, [tip]);

  useEffect(() => {
    if (!tip) return;
    const hide = () => setTip(null);
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [tip]);

  if (!tip || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={card}
      role="tooltip"
      style={{ position: "fixed", left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? "visible" : "hidden" }}
      className="z-[9999] pointer-events-none w-max max-w-[320px] rounded-xl border border-edge bg-surface shadow-xl p-3 text-xs text-fg"
    >
      {typeof tip.render === "function" ? tip.render() : tip.render}
    </div>,
    document.body,
  );
});

export function useHoverTip() {
  const host = useRef(null);
  const bind = useCallback(
    (render) => ({
      onMouseEnter: (e) => host.current?.show(render, e.clientX, e.clientY),
      onMouseMove: (e) => host.current?.move(e.clientX, e.clientY),
      onMouseLeave: () => host.current?.hide(),
      onFocus: (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        host.current?.show(render, r.left + Math.min(r.width, 40), r.bottom);
      },
      onBlur: () => host.current?.hide(),
    }),
    [],
  );
  return [bind, <TipHost key="hover-tip" ref={host} />];
}
