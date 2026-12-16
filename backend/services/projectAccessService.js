import { supabase } from "../config/supabase.js";
import { resolveProjectRole } from "../utils/projectMembership.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ProjectAccessError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function listAccessibleProjects(userId, { allowedStatuses = ["active", "paused"] } = {}) {
  const { data: memberships, error: membershipError } = await supabase
    .from("workspace_memberships")
    .select("owner_user_id, user_id, project_id, role")
    .eq("user_id", userId)
    .is("removed_at", null);
  if (membershipError) throw membershipError;

  const ownerIds = [...new Set((memberships || [])
    .filter((membership) => membership.project_id === null)
    .map((membership) => membership.owner_user_id))];
  const projectIds = [...new Set((memberships || [])
    .filter((membership) => membership.project_id)
    .map((membership) => membership.project_id))];
  let memberProjects = [];

  if (ownerIds.length) {
    const { data, error } = await supabase
      .from("projects")
      .select("id, user_id")
      .in("user_id", ownerIds)
      .in("status", allowedStatuses);
    if (error) throw error;
    memberProjects.push(...(data || []));
  }
  if (projectIds.length) {
    const { data, error } = await supabase
      .from("projects")
      .select("id, user_id")
      .in("id", projectIds)
      .in("status", allowedStatuses);
    if (error) throw error;
    memberProjects.push(...(data || []));
  }

  const projectIdsToLoad = [...new Set(memberProjects.map((project) => project.id))];
  const { data: ownedProjects, error: ownedError } = await supabase
    .from("projects")
    .select("id, project_name, business_name, project_type, status, created_at, user_id")
    .eq("user_id", userId)
    .in("status", allowedStatuses)
    .order("created_at", { ascending: true });
  if (ownedError) throw ownedError;

  let sharedProjects = [];
  if (projectIdsToLoad.length) {
    const { data, error } = await supabase
      .from("projects")
      .select("id, project_name, business_name, project_type, status, created_at, user_id")
      .in("id", projectIdsToLoad)
      .in("status", allowedStatuses)
      .order("created_at", { ascending: true });
    if (error) throw error;
    sharedProjects = data || [];
  }

  const roles = new Map((ownedProjects || []).map((project) => [project.id, "owner"]));
  for (const project of sharedProjects) {
    const role = resolveProjectRole(userId, project.user_id, project.id, memberships);
    roles.set(project.id, role);
  }

  const projects = new Map();
  for (const project of [...(ownedProjects || []), ...sharedProjects]) {
    const visibleProject = { ...project };
    delete visibleProject.user_id;
    projects.set(project.id, { ...visibleProject, access_role: roles.get(project.id) });
  }
  return [...projects.values()].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export async function assertProjectAccess(
  userId,
  projectId,
  { allowedStatuses = ["active"], allowedRoles } = {},
) {
  if (!UUID_PATTERN.test(String(projectId || ""))) {
    throw new ProjectAccessError(400, "INVALID_PROJECT", "A valid project is required.");
  }

  const { data, error } = await supabase
    .from("projects")
    .select("id, status, user_id")
    .eq("id", projectId)
    .in("status", allowedStatuses)
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new ProjectAccessError(
      404,
      "NOT_FOUND",
      "Project not found or you do not have permission to access it.",
    );
  }

  let role = data.user_id === userId ? "owner" : null;
  if (!role) {
    const { data: memberships, error: membershipError } = await supabase
      .from("workspace_memberships")
      .select("user_id, owner_user_id, role, project_id")
      .eq("user_id", userId)
      .eq("owner_user_id", data.user_id)
      .is("removed_at", null)
      .or(`project_id.eq.${projectId},project_id.is.null`);

    if (membershipError) throw membershipError;
    role = resolveProjectRole(userId, data.user_id, projectId, memberships);
  }

  if (!role || (allowedRoles && !allowedRoles.includes(role))) {
    throw new ProjectAccessError(
      404,
      "NOT_FOUND",
      "Project not found or you do not have permission to access it.",
    );
  }
  return { ...data, role };
}
