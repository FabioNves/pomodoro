"use client";

import { useCallback, useEffect, useState } from "react";
import { apiJson } from "@/lib/plannerApi";

const EVENT = "pomo:time-blocks";
export function useTimeBlocks() {
  const [blocks, setBlocks] = useState([]);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    let active = true;
    apiJson("/api/time-blocks").then((data) => {
      if (active) { setBlocks(data); setError(""); }
    }).catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [revision]);
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
  const save = async (data, id) => {
    const saved = await apiJson("/api/time-blocks", { method: id ? "PATCH" : "POST", body: JSON.stringify({ ...data, ...(id ? { id } : {}) }) });
    setBlocks((current) => [...current.filter((block) => block._id !== saved._id), saved]);
    window.dispatchEvent(new Event(EVENT));
  };
  const remove = async (id) => {
    await apiJson("/api/time-blocks", { method: "DELETE", body: JSON.stringify({ id }) });
    setBlocks((current) => current.filter((block) => block._id !== id));
    window.dispatchEvent(new Event(EVENT));
  };
  return { blocks, error, reload, save, remove };
}
