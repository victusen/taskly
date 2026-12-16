const ROLE_RANK = { viewer: 1, editor: 2, admin: 3, owner: 4 };

export function resolveProjectRole(userId, ownerUserId, projectId, memberships = []) {
  if (userId === ownerUserId) return "owner";

  return memberships
    .filter((membership) =>
      membership.user_id === userId &&
      membership.owner_user_id === ownerUserId &&
      membership.removed_at == null &&
      (membership.project_id === projectId || membership.project_id === null),
    )
    .reduce((best, membership) =>
      ROLE_RANK[membership.role] > (ROLE_RANK[best] || 0) ? membership.role : best, null);
}
