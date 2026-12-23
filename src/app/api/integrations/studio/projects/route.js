import { requireStudioHub } from "@/lib/integrations/server";
import { PROJECTS_SCOPE } from "@/lib/integrations/studioAuth";
import { connectToDB } from "@/lib/db";
import Project from "@/models/Project";
import ProjectMilestone from "@/models/ProjectMilestone";

// GET /api/integrations/studio/projects?org=<Studio org id>
// movez-studio tying a campaign or an agent job to a project: the projects of the areas linked to that
// organization (Project.studioOrg) in the PomoDRIVE account connected to the Studio user (hub token, scope
// "projects:read", "Allow Movez Studio" on). Open projects first, then the ones done in the last 90 days.
// → { projects: [{ id, name, status, kind, area: { id, name } }] }
export async function GET(req) {
  const auth = await requireStudioHub(req, { feature: "planner", scope: PROJECTS_SCOPE });
  if (!auth.ok) return auth.response;
  const org = (new URL(req.url).searchParams.get("org") || "").trim();
  if (!org || org.length > 40) return Response.json({ error: "Pass the organization's id.", code: "bad_org" }, { status: 400 });
  try {
    await connectToDB();
    const areas = await Project.find({ user: auth.userId, studioOrg: org }).select("name").lean();
    if (!areas.length) return Response.json({ projects: [] });
    const since = new Date(Date.now() - 90 * 86400000);
    const rows = await ProjectMilestone.find({
      user: auth.userId,
      project: { $in: areas.map((a) => a._id) },
      $or: [{ status: { $ne: "completed" } }, { completedAt: { $gte: since } }],
    }).select("name status kind project order").sort({ order: 1 }).limit(300).lean();
    const areaName = new Map(areas.map((a) => [String(a._id), a.name]));
    const rank = { active: 0, planned: 1, on_hold: 2, completed: 3 };
    const projects = rows
      .map((p) => ({ id: String(p._id), name: p.name, status: p.status, kind: p.kind || "project", area: { id: String(p.project), name: areaName.get(String(p.project)) || "" } }))
      .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
    return Response.json({ projects }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("GET studio projects:", error);
    return Response.json({ error: "Could not list the projects.", code: "error" }, { status: 500 });
  }
}
