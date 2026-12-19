// Web research for AI notes, through the MCP layer. Server only.
//
// Runs a few searches, fetches the strongest pages and hands their text to
// the AI layer as numbered MATERIAL (src/lib/ai/notes.js). Nothing here
// interprets the pages; it only retrieves them. Same shape as the quote
// research (quoteResearch.js), without its quote-site ranking.

import { searchWeb, fetchPage, isMcpConfigured } from "@/lib/mcp";

export { isMcpConfigured };

async function pool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next;
      next += 1;
      try {
        results[i] = await tasks[i]();
      } catch (error) {
        results[i] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

/**
 * @param {{ queries: string[], pages?: number, pageChars?: number, deadlineAt?: number|null }} params
 * @returns {Promise<{ material: { id, title, url, domain, text }[], error: string|null }>}
 */
export async function researchTopic({ queries, pages = 5, pageChars = 6000, deadlineAt = null }) {
  const list = [...new Set((queries || []).map((q) => String(q || "").trim()).filter(Boolean))].slice(0, 3);
  if (!list.length) return { material: [], error: null };

  const searches = await Promise.all(
    list.map((q) => searchWeb(q, { maxResults: 8, recencyDays: null, timeoutMs: 20000, deadlineAt })),
  );
  const failed = searches.filter((s) => !s.ok);
  const byKey = new Map();
  searches.forEach((s) => {
    if (!s.ok) return;
    s.results.forEach((r, index) => {
      const seen = byKey.get(r.key);
      if (seen) {
        seen.count += 1;
        return;
      }
      byKey.set(r.key, { ...r, count: 1, rank: index });
    });
  });

  // Pages several searches found rank first, then search order.
  const ranked = [...byKey.values()]
    .map((r) => ({ ...r, weight: r.count + Math.max(0, 0.5 - r.rank * 0.05) }))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, pages);

  const fetched = await pool(
    ranked.map((r) => async () => ({ r, res: await fetchPage(r.url, { maxChars: pageChars, timeoutMs: 20000, deadlineAt }) })),
    3,
  );

  const material = [];
  for (const f of fetched) {
    // A page that could not be fetched still has its search snippet.
    const text = f?.res?.ok && f.res.text?.trim() ? f.res.text : f?.r?.snippet || "";
    if (!text.trim()) continue;
    material.push({
      id: material.length + 1,
      title: f.res?.title || f.r.title || "",
      url: f.r.url,
      domain: f.r.domain || "",
      text,
    });
  }

  return {
    material,
    error: failed.length === searches.length ? failed[0]?.error?.message || "Web search failed" : null,
  };
}
