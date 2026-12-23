// What the Plan (Gantt) is drawn from, in the areas → projects → tasks
// model: top groups are areas (Planner projects: Lexis Hub, UniEuropeia…),
// carrying the linked business's target, link and Studio org, plus each
// business that has no area yet, for its classic work items. Pure, shared
// by the schedule route and the tests.
//
//   areas      [{ id, name, dates }]
//   businesses [{ id, name, area, currency, target, link, studioOrg }]
//   tasks      open Planner tasks [{ id, area, project, topic, title, status, estimate, crash, order, idea, link, waitsOn, dates }]
//   items      open classic work items not moved [{ id, business, title, phase, status, estimate, crash, order, idea, link }]
//   milestones [{ id, area, name, kind, status, target, dates }]
//   itemEdges  [{ item, dependsOn }] between work items
//
// `dates` are the ones the user typed ({ start, end } as "YYYY-MM-DD", or
// null); the chart draws them as a thin line under the worked-out bars.
//
// A task is planned (in the Plan) when it has a time, a project, a topic or
// dates: everyday tasks with none of these stay in the Planner only. An area
// or project with dates of its own is on the chart even with no task yet.

/** { start, end } of two "YYYY-MM-DD" days, either of which may be missing; null without any. */
export function typedDates(start, end) {
  if (!start && !end) return null;
  const s = start || end;
  const e = end || start;
  return s <= e ? { start: s, end: e } : { start: e, end: s };
}

/**
 * What planSchedule() needs from a GET /api/business/schedule reply. Always
 * all of it: one area's dates depend on the time the others take. Always one
 * person at a time ("solo"), whatever was saved before: no task says who
 * does it, so there is nothing to run side by side.
 */
export function planInputOf(data, today) {
  return {
    businesses: data.businesses,
    projects: data.projects || [],
    items: data.items,
    dependencies: data.dependencies,
    mode: "solo",
    hoursPerDay: data.settings.hoursPerDay,
    workdays: data.settings.workdays,
    today,
  };
}

export function isPlannedTask(task) {
  return Boolean(task.estimate || task.project || task.topic || task.dates);
}

export function buildPlanGroups({ areas = [], businesses = [], tasks = [], items = [], milestones = [], itemEdges = [] } = {}) {
  const areaIds = new Set(areas.map((a) => a.id));
  const businessByArea = new Map();
  for (const b of businesses) if (b.area && areaIds.has(b.area) && !businessByArea.has(b.area)) businessByArea.set(b.area, b);
  const groupOfBusiness = (b) => (b.area && areaIds.has(b.area) && businessByArea.get(b.area) === b ? b.area : b.id);
  const businessById = new Map(businesses.map((b) => [b.id, b]));

  const plannedTasks = tasks.filter((t) => areaIds.has(t.area) && isPlannedTask(t));
  const taskItems = plannedTasks.map((t) => ({
    id: t.id,
    source: "task",
    business: t.area,
    project: t.project || null,
    title: t.title,
    phase: null,
    status: t.status,
    estimate: t.estimate || null,
    crash: t.crash || null,
    order: t.order ?? 0,
    idea: t.idea || null,
    link: t.link || null,
    dates: t.dates || null,
    areaId: t.area,
    businessId: null,
  }));
  const workItems = items
    .filter((i) => businessById.has(i.business))
    .map((i) => ({
      id: i.id,
      source: "item",
      business: groupOfBusiness(businessById.get(i.business)),
      project: null,
      title: i.title,
      phase: i.phase,
      status: i.status,
      estimate: i.estimate || null,
      crash: i.crash || null,
      // Classic items after the area's own tasks.
      order: 1e3 + (i.order ?? 0),
      idea: i.idea || null,
      link: i.link || null,
      areaId: null,
      // The classic business the item still belongs to (for its link).
      businessId: i.business,
    }));

  // A finished project's dates say nothing about what is still to do.
  const datesOf = (m) => (m.status === "completed" ? null : m.dates || null);
  const used = new Set([
    ...[...taskItems, ...workItems].map((i) => i.business),
    ...areas.filter((a) => a.dates).map((a) => a.id),
    ...milestones.filter(datesOf).map((m) => m.area),
  ]);
  const groups = [
    ...areas
      .filter((a) => used.has(a.id) || businessByArea.has(a.id))
      .map((a) => {
        const b = businessByArea.get(a.id) || null;
        return {
          id: a.id,
          name: a.name,
          kind: "area",
          color: a.color || null,
          dates: a.dates || null,
          areaId: a.id,
          businessId: b ? b.id : null,
          businessName: b ? b.name : null,
          currency: b?.currency || "EUR",
          target: b?.target || null,
          link: b?.link || null,
          studioOrg: b?.studioOrg || null,
        };
      }),
    ...businesses
      .filter((b) => groupOfBusiness(b) === b.id)
      .map((b) => ({
        id: b.id,
        name: b.name,
        kind: "business",
        areaId: null,
        businessId: b.id,
        businessName: b.name,
        currency: b.currency || "EUR",
        target: b.target || null,
        link: b.link || null,
        studioOrg: b.studioOrg || null,
      })),
  ];
  const groupIds = new Set(groups.map((g) => g.id));
  const projects = milestones
    .filter((m) => groupIds.has(m.area))
    .map((m) => ({
      id: m.id,
      business: m.area,
      name: m.name,
      kind: m.kind || "project",
      target: m.target || null,
      dates: datesOf(m),
      progress: m.progress || null,
      status: m.status || null,
    }));

  const all = [...taskItems, ...workItems].filter((i) => groupIds.has(i.business));
  const ids = new Set(all.map((i) => i.id));
  const taskEdges = plannedTasks.flatMap((t) => (t.waitsOn || []).map((d) => ({ item: t.id, dependsOn: String(d) })));
  const dependencies = [...itemEdges, ...taskEdges].filter((d) => ids.has(d.item) && ids.has(d.dependsOn));

  return { businesses: groups, projects, items: all, dependencies };
}
