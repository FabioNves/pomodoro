"use client";

// The Brain's graph, drawn as a glowing network on a canvas. Subjects are the
// lit hubs (core, halo and an orbit ring), notes hang off the subjects they
// carry, and [[links]] between notes are the curved, dashed lines that carry
// a moving signal when one end is in focus. Same physics as the first
// The graph: drag nodes, pan the canvas, scroll or pinch to zoom; click
// selects, double-click opens a note. The ref exposes zoomIn, zoomOut and fit
// for the control dock; `onHover` reports the node under the pointer with its
// place on screen, for the hover card. With reduced motion nothing animates
// once the layout has settled.

import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";

const REPULSION = 2600;
const SPRING = 0.03;
const GRAVITY = 0.004;
const DAMPING = 0.82;
const ALPHA_DECAY = 0.985;
const ALPHA_MIN = 0.008;
const FRAME_MS = 1000 / 30; // the ambient animation runs at about 30 fps

function cssVar(name, fallback) {
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

function parseHex(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** "#60a5fa" + 0.4 → "rgba(96,165,250,0.4)"; anything else passes through. */
function rgba(color, a) {
  const rgb = parseHex(color);
  return rgb ? `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})` : color;
}

function luminance(color) {
  const rgb = parseHex(color);
  if (!rgb) return 1;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
}

function readColors() {
  let font = "sans-serif";
  try {
    font = getComputedStyle(document.body).fontFamily || font;
  } catch {
    /* ignore */
  }
  const surface = cssVar("--surface", "#ffffff");
  return {
    bg: cssVar("--bg", "#f4f6f9"),
    surface,
    surface2: cssVar("--surface-2", "#eeeeee"),
    fg: cssVar("--fg", "#111111"),
    fgMuted: cssVar("--fg-muted", "#555555"),
    fgSubtle: cssVar("--fg-subtle", "#999999"),
    borderStrong: cssVar("--border-strong", "#999999"),
    primary: cssVar("--primary", "#333333"),
    accent: cssVar("--accent", "#dc602e"),
    dark: luminance(surface) < 0.45,
    font,
  };
}

function prefersReducedMotion() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// A small stable number per id, so each edge's signal starts somewhere else.
function phaseOf(id) {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) % 997;
  return h / 997;
}

const keep = (n) => ({ label: n.label, color: n.color, r: n.r, kind: n.kind, count: n.count, docId: n.docId });

// The control point that bows a link a little to one side.
function bow(a, b) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { x: mx - dy * 0.12, y: my + dx * 0.12 };
}

function pointOnQuad(a, c, b, t) {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}

const NeuralGraph = forwardRef(function NeuralGraph({ nodes, edges, selectedId, onSelect, onOpen, onHover, themeKey }, ref) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const sim = useRef({
    nodes: [],
    edges: [],
    byId: new Map(),
    alpha: 0,
    transform: { x: 0, y: 0, k: 1 },
    center: { x: 400, y: 300 },
    size: { w: 0, h: 0 },
    hover: null,
    drag: null,
    pan: null,
    pointer: null,
    pinch: null,
    touches: new Map(),
    colors: null,
    raf: 0,
    ambient: 0,
    lastFrame: 0,
    autoFit: false,
    still: false,
  });
  const selectedRef = useRef(selectedId);
  const cb = useRef({ onSelect, onOpen, onHover });
  selectedRef.current = selectedId;
  cb.current = { onSelect, onOpen, onHover };

  /* ── drawing ─────────────────────────────────────────── */

  const draw = useCallback((time = performance.now()) => {
    const canvas = canvasRef.current;
    const s = sim.current;
    if (!canvas || !s.size.w || !s.size.h) return;
    if (!s.colors) s.colors = readColors();
    const col = s.colors;
    const ctx = canvas.getContext("2d");
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = s.size;
    const t = s.still ? 0 : time;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const { x: tx, y: ty, k } = s.transform;
    ctx.translate(tx, ty);
    ctx.scale(k, k);

    const focus = selectedRef.current || s.hover;
    const near = new Set();
    if (focus) {
      near.add(focus);
      for (const e of s.edges) {
        if (e.a.id === focus) near.add(e.b.id);
        if (e.b.id === focus) near.add(e.a.id);
      }
    }
    const haloScale = col.dark ? 1 : 0.6;

    /* edges */
    ctx.lineCap = "round";
    for (const e of s.edges) {
      const lit = !focus || e.a.id === focus || e.b.id === focus;
      const strong = focus && lit;
      if (e.kind === "subject") {
        const from = e.a.color || col.primary;
        const to = e.b.color || e.color || col.borderStrong;
        const grad = ctx.createLinearGradient(e.a.x, e.a.y, e.b.x, e.b.y);
        const alpha = strong ? 0.85 : lit ? 0.34 : 0.06;
        grad.addColorStop(0, rgba(from, alpha * 0.55));
        grad.addColorStop(1, rgba(to, alpha));
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(0.6, (strong ? 1.8 : 1.15) / k);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(e.a.x, e.a.y);
        ctx.lineTo(e.b.x, e.b.y);
        ctx.stroke();
      } else {
        const c = bow(e.a, e.b);
        ctx.strokeStyle = rgba(col.primary, strong ? 0.95 : lit ? 0.55 : 0.08);
        ctx.lineWidth = Math.max(0.6, (strong ? 1.6 : 1.1) / k);
        ctx.setLineDash([4 / k, 5 / k]);
        ctx.lineDashOffset = -(t / 60) / k;
        ctx.beginPath();
        ctx.moveTo(e.a.x, e.a.y);
        ctx.quadraticCurveTo(c.x, c.y, e.b.x, e.b.y);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    /* signals travelling along the edges of the node in focus */
    if (focus && !s.still) {
      for (const e of s.edges) {
        if (e.a.id !== focus && e.b.id !== focus) continue;
        const p = ((t / 1400 + phaseOf(e.a.id + e.b.id)) % 1 + 1) % 1;
        // Signals flow out of the node in focus.
        const [from, to] = e.a.id === focus ? [e.a, e.b] : [e.b, e.a];
        const pt = e.kind === "subject"
          ? { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p }
          : pointOnQuad(from, bow(e.a, e.b), to, p);
        const color = e.kind === "subject" ? to.color || from.color || col.primary : col.primary;
        const r = 5 / k;
        const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r * 2.2);
        glow.addColorStop(0, rgba(color, 0.95));
        glow.addColorStop(0.35, rgba(color, 0.45));
        glow.addColorStop(1, rgba(color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /* nodes */
    for (const n of s.nodes) {
      const dim = focus && !near.has(n.id);
      const color = n.color || col.primary;
      const isSel = n.id === selectedRef.current;
      const isHover = n.id === s.hover;
      ctx.globalAlpha = dim ? 0.18 : 1;

      // Halo: subjects breathe slowly.
      const breathe = n.kind === "subject" && !s.still ? 1 + 0.08 * Math.sin(t / 900 + phaseOf(n.id) * 6.28) : 1;
      const haloR = n.r * (n.kind === "subject" ? 3.1 : 2.4) * breathe * (isSel || isHover ? 1.25 : 1);
      const halo = ctx.createRadialGradient(n.x, n.y, n.r * 0.4, n.x, n.y, haloR);
      halo.addColorStop(0, rgba(color, (n.kind === "subject" ? 0.5 : 0.32) * haloScale));
      halo.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(n.x, n.y, haloR, 0, Math.PI * 2);
      ctx.fill();

      if (n.kind === "subject") {
        // Core with a lit centre.
        const core = ctx.createRadialGradient(n.x - n.r * 0.35, n.y - n.r * 0.35, n.r * 0.1, n.x, n.y, n.r);
        core.addColorStop(0, rgba("#ffffff", col.dark ? 0.85 : 0.7));
        core.addColorStop(0.35, color);
        core.addColorStop(1, color);
        ctx.fillStyle = core;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
        // Orbit ring.
        ctx.strokeStyle = rgba(color, 0.55);
        ctx.lineWidth = 1 / k;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r + 4.5, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = col.dark ? col.surface2 : col.surface;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6 / k;
        ctx.strokeStyle = color;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(1.2, n.r * 0.38), 0, Math.PI * 2);
        ctx.fill();
      }

      // Selection: a turning dashed orbit in the accent colour; hover: a thin ring.
      if (isSel || isHover) {
        const ringR = n.r + (n.kind === "subject" ? 9 : 6) / Math.max(k, 0.6);
        ctx.strokeStyle = isSel ? col.accent : rgba(col.primary, 0.9);
        ctx.lineWidth = (isSel ? 2 : 1.4) / k;
        if (isSel) {
          ctx.setLineDash([6 / k, 4 / k]);
          ctx.lineDashOffset = -(t / 40) / k;
        }
        ctx.beginPath();
        ctx.arc(n.x, n.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    /* labels */
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    // Note labels first, hub labels last, so a hub's name is never covered.
    const order = [...s.nodes.filter((n) => n.kind !== "subject"), ...s.nodes.filter((n) => n.kind === "subject")];
    for (const n of order) {
      const dim = focus && !near.has(n.id);
      const show =
        n.kind === "subject" || k >= 0.85 || n.id === s.hover || n.id === selectedRef.current || (focus && near.has(n.id));
      if (!show) continue;
      ctx.globalAlpha = dim ? 0.22 : 1;
      const size = (n.kind === "subject" ? 12.5 : 11) / Math.max(k, 0.9);
      ctx.font = `${n.kind === "subject" ? 650 : 500} ${size}px ${col.font}`;
      const text = n.label.length > 30 ? `${n.label.slice(0, 29)}…` : n.label;
      const y = n.y + n.r + (n.kind === "subject" ? 8 : 4) / k;
      ctx.lineJoin = "round";
      ctx.lineWidth = 3.5 / k;
      ctx.strokeStyle = rgba(col.bg, 0.85);
      ctx.strokeText(text, n.x, y);
      ctx.fillStyle = n.kind === "subject" ? col.fg : col.fgMuted;
      ctx.fillText(text, n.x, y);
    }
    ctx.globalAlpha = 1;
  }, []);

  const fit = useCallback(() => {
    const s = sim.current;
    if (!s.nodes.length || !s.size.w) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of s.nodes) {
      minX = Math.min(minX, n.x - n.r);
      minY = Math.min(minY, n.y - n.r);
      maxX = Math.max(maxX, n.x + n.r);
      maxY = Math.max(maxY, n.y + n.r);
    }
    const pad = 64;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const k = Math.min(1.6, Math.max(0.2, Math.min((s.size.w - pad * 2) / bw, (s.size.h - pad * 2) / bh)));
    s.transform = {
      k,
      x: s.size.w / 2 - ((minX + maxX) / 2) * k,
      y: s.size.h / 2 - ((minY + maxY) / 2) * k,
    };
    draw();
  }, [draw]);

  /* ── simulation ──────────────────────────────────────── */

  const tick = useCallback(() => {
    const s = sim.current;
    const N = s.nodes;
    const alpha = s.alpha;
    for (let i = 0; i < N.length; i += 1) {
      const a = N[i];
      for (let j = i + 1; j < N.length; j += 1) {
        const b = N[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d2 = dx * dx + dy * dy;
        if (d2 < 1) {
          dx = Math.random() - 0.5;
          dy = Math.random() - 0.5;
          d2 = 1;
        }
        const d = Math.sqrt(d2);
        // Hubs keep a wider space around them, so their labels stay clear.
        const minD = a.r + b.r + (a.kind === "subject" || b.kind === "subject" ? 40 : 22);
        let f = (REPULSION * alpha) / d2;
        if (d < minD) f += (minD - d) * 0.5 * alpha;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        if (!a.fixed) {
          a.vx -= fx;
          a.vy -= fy;
        }
        if (!b.fixed) {
          b.vx += fx;
          b.vy += fy;
        }
      }
    }
    for (const e of s.edges) {
      const { a, b } = e;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const rest = e.kind === "subject" ? 100 : 80;
      const f = (d - rest) * SPRING * alpha;
      const fx = (dx / d) * f;
      const fy = (dy / d) * f;
      if (!a.fixed) {
        a.vx += fx;
        a.vy += fy;
      }
      if (!b.fixed) {
        b.vx -= fx;
        b.vy -= fy;
      }
    }
    for (const n of N) {
      if (n.fixed) continue;
      n.vx += (s.center.x - n.x) * GRAVITY * alpha;
      n.vy += (s.center.y - n.y) * GRAVITY * alpha;
      n.vx *= DAMPING;
      n.vy *= DAMPING;
      n.x += n.vx;
      n.y += n.vy;
    }
    s.alpha *= ALPHA_DECAY;
  }, []);

  // One loop does both: the physics while the layout settles, then the
  // ambient animation (breathing halos, dashes, signals) at ~30 fps. With
  // reduced motion, or the tab hidden, it stops once the layout settles.
  const start = useCallback(() => {
    const s = sim.current;
    if (s.raf) return;
    const loop = (time) => {
      const settling = s.alpha > ALPHA_MIN;
      if (settling) tick();
      if (!settling && s.autoFit) {
        s.autoFit = false;
        fit();
      }
      const ambient = !s.still && typeof document !== "undefined" && document.visibilityState === "visible";
      if (settling || time - s.lastFrame >= FRAME_MS) {
        s.lastFrame = time;
        draw(time);
      }
      if (settling || ambient) {
        s.raf = requestAnimationFrame(loop);
      } else {
        s.raf = 0;
        draw(time);
      }
    };
    s.raf = requestAnimationFrame(loop);
  }, [tick, draw, fit]);

  // Reduced motion, and the tab coming back into view.
  useEffect(() => {
    const s = sim.current;
    s.still = prefersReducedMotion();
    let mq = null;
    const onChange = () => {
      s.still = prefersReducedMotion();
      start();
      draw();
    };
    try {
      mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener?.("change", onChange);
    } catch {
      mq = null;
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") start();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      mq?.removeEventListener?.("change", onChange);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [start, draw]);

  // Simulation nodes follow the data; nodes that already exist keep their place.
  useEffect(() => {
    const s = sim.current;
    const prev = s.byId;
    const next = [];
    const map = new Map();
    const subjects = nodes.filter((n) => n.kind === "subject");
    const c = s.center;
    const ring = 150 + subjects.length * 8;
    subjects.forEach((n, i) => {
      const old = prev.get(n.id);
      const angle = (i / Math.max(1, subjects.length)) * Math.PI * 2;
      const node = old
        ? Object.assign(old, keep(n))
        : { ...n, x: c.x + Math.cos(angle) * ring, y: c.y + Math.sin(angle) * ring, vx: 0, vy: 0 };
      next.push(node);
      map.set(n.id, node);
    });
    for (const n of nodes) {
      if (n.kind === "subject") continue;
      const old = prev.get(n.id);
      if (old) {
        next.push(Object.assign(old, keep(n)));
        map.set(n.id, old);
        continue;
      }
      const anchor = n.anchor ? map.get(n.anchor) : null;
      const node = {
        ...n,
        x: (anchor ? anchor.x : c.x) + (Math.random() - 0.5) * 140,
        y: (anchor ? anchor.y : c.y) + (Math.random() - 0.5) * 140,
        vx: 0,
        vy: 0,
      };
      next.push(node);
      map.set(n.id, node);
    }
    const changed = next.length !== s.nodes.length || next.some((n) => !prev.has(n.id));
    s.nodes = next;
    s.byId = map;
    s.edges = edges
      .map((e) => ({ kind: e.kind, color: e.color, a: map.get(e.source), b: map.get(e.target) }))
      .filter((e) => e.a && e.b && e.a !== e.b);
    if (changed) {
      s.alpha = 1;
      if (!prev.size) s.autoFit = true;
    } else {
      s.alpha = Math.max(s.alpha, 0.25);
    }
    if (s.hover && !map.has(s.hover)) {
      s.hover = null;
      cb.current.onHover?.(null);
    }
    start();
  }, [nodes, edges, start]);

  // A new selection redraws at once (and restarts the ambient loop if it slept).
  useEffect(() => {
    draw();
    start();
  }, [selectedId, draw, start]);

  // Theme colours come from the CSS variables; re-read them when the theme changes.
  useEffect(() => {
    sim.current.colors = readColors();
    draw();
  }, [themeKey, draw]);

  // Size the canvas to its container (device-pixel aware).
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return undefined;
    const observer = new ResizeObserver(() => {
      const rect = wrap.getBoundingClientRect();
      const s = sim.current;
      const first = !s.size.w;
      s.size = { w: rect.width, h: rect.height };
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(rect.width * dpr));
      canvas.height = Math.max(1, Math.round(rect.height * dpr));
      if (first) fit();
      draw();
    });
    observer.observe(wrap);
    return () => observer.disconnect();
  }, [draw, fit]);

  useEffect(
    () => () => {
      if (sim.current.raf) cancelAnimationFrame(sim.current.raf);
    },
    [],
  );

  /* ── interaction ─────────────────────────────────────── */

  const toWorld = (clientX, clientY) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const s = sim.current;
    return {
      x: (clientX - rect.left - s.transform.x) / s.transform.k,
      y: (clientY - rect.top - s.transform.y) / s.transform.k,
    };
  };

  const nodeAt = (p) => {
    const s = sim.current;
    const slack = 6 / s.transform.k;
    for (let i = s.nodes.length - 1; i >= 0; i -= 1) {
      const n = s.nodes[i];
      if (Math.hypot(n.x - p.x, n.y - p.y) <= n.r + slack) return n;
    }
    return null;
  };

  const reportHover = (node) => {
    const s = sim.current;
    if (!node) {
      cb.current.onHover?.(null);
      return;
    }
    const { x, y, k } = s.transform;
    cb.current.onHover?.({ id: node.id, x: node.x * k + x, y: node.y * k + y, r: node.r * k, w: s.size.w, h: s.size.h });
  };

  const setHover = (node, canvas) => {
    const s = sim.current;
    const id = node ? node.id : null;
    if (id === s.hover) return;
    s.hover = id;
    if (canvas) canvas.style.cursor = node ? "pointer" : "grab";
    reportHover(node);
    draw();
    start();
  };

  const zoomAt = (mx, my, factor) => {
    const s = sim.current;
    const k = Math.min(4, Math.max(0.15, s.transform.k * factor));
    const ratio = k / s.transform.k;
    s.transform = {
      k,
      x: mx - (mx - s.transform.x) * ratio,
      y: my - (my - s.transform.y) * ratio,
    };
    if (s.hover) reportHover(s.byId.get(s.hover));
    draw();
  };

  useImperativeHandle(ref, () => ({
    zoomIn: () => zoomAt(sim.current.size.w / 2, sim.current.size.h / 2, 1.3),
    zoomOut: () => zoomAt(sim.current.size.w / 2, sim.current.size.h / 2, 1 / 1.3),
    fit,
  }));

  // Wheel zoom needs preventDefault, so it is attached as a non-passive listener.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (e) => {
    const s = sim.current;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    s.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Two fingers: pinch to zoom, nothing else.
    if (s.touches.size === 2) {
      const [p1, p2] = [...s.touches.values()];
      s.pinch = { d: Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1 };
      if (s.drag) s.drag.node.fixed = false;
      s.drag = null;
      s.pan = null;
      s.pointer = null;
      return;
    }
    const p = toWorld(e.clientX, e.clientY);
    const node = nodeAt(p);
    s.pointer = { x: e.clientX, y: e.clientY, node, moved: false };
    if (node) {
      s.drag = { node, dx: node.x - p.x, dy: node.y - p.y };
      node.fixed = true;
    } else {
      s.pan = { x: e.clientX - s.transform.x, y: e.clientY - s.transform.y };
    }
  };

  const onPointerMove = (e) => {
    const s = sim.current;
    if (s.touches.has(e.pointerId)) s.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (s.pinch && s.touches.size === 2) {
      const [p1, p2] = [...s.touches.values()];
      const d = Math.hypot(p1.x - p2.x, p1.y - p2.y) || 1;
      const rect = canvasRef.current.getBoundingClientRect();
      zoomAt((p1.x + p2.x) / 2 - rect.left, (p1.y + p2.y) / 2 - rect.top, d / s.pinch.d);
      s.pinch.d = d;
      return;
    }
    if (s.pointer && Math.hypot(e.clientX - s.pointer.x, e.clientY - s.pointer.y) > 4) {
      if (!s.pointer.moved && s.hover) setHover(null, e.currentTarget);
      s.pointer.moved = true;
    }
    if (s.drag) {
      const p = toWorld(e.clientX, e.clientY);
      s.drag.node.x = p.x + s.drag.dx;
      s.drag.node.y = p.y + s.drag.dy;
      s.drag.node.vx = 0;
      s.drag.node.vy = 0;
      s.alpha = Math.max(s.alpha, 0.3);
      start();
      return;
    }
    if (s.pan) {
      s.transform = { ...s.transform, x: e.clientX - s.pan.x, y: e.clientY - s.pan.y };
      draw();
      return;
    }
    if (e.pointerType === "touch") return;
    setHover(nodeAt(toWorld(e.clientX, e.clientY)), e.currentTarget);
  };

  const endPointer = (e) => {
    const s = sim.current;
    s.touches.delete(e.pointerId);
    if (s.pinch) {
      if (s.touches.size < 2) s.pinch = null;
      return;
    }
    if (s.drag) {
      s.drag.node.fixed = false;
      s.drag = null;
      s.alpha = Math.max(s.alpha, 0.2);
      start();
    }
    s.pan = null;
    const pointer = s.pointer;
    s.pointer = null;
    if (pointer && !pointer.moved && e.type === "pointerup") {
      cb.current.onSelect?.(pointer.node ? pointer.node.id : null);
    }
  };

  const onDoubleClick = (e) => {
    const node = nodeAt(toWorld(e.clientX, e.clientY));
    if (node) cb.current.onOpen?.(node.id);
  };

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Graph of subjects and notes"
        className="block w-full h-full touch-none select-none cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={(e) => {
          if (sim.current.hover && !sim.current.drag) setHover(null, e.currentTarget);
        }}
        onDoubleClick={onDoubleClick}
      />
    </div>
  );
});

export default NeuralGraph;
