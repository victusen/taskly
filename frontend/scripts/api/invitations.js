import { authenticatedFetch } from "../auth/api.js";

export function createInvitations(invitation) {
  return authenticatedFetch("/api/invitations", {
    method: "POST",
    body: JSON.stringify(invitation),
  });
}

export function acceptInvitation(token) {
  return authenticatedFetch("/api/invitations/accept", {
    method: "POST",
    body: JSON.stringify({ token }),
  });
}

export function getProjectMembers(projectId) {
  return authenticatedFetch(`/api/invitations/projects/${encodeURIComponent(projectId)}/members`);
}

export function removeProjectMember(projectId, membershipId) {
  return authenticatedFetch(
    `/api/invitations/projects/${encodeURIComponent(projectId)}/members/${encodeURIComponent(membershipId)}`,
    { method: "DELETE" },
  );
}
