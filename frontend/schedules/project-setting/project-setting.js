import { requireAuth } from "../../scripts/auth/session.js";
import { loadProject } from "../../scripts/data/source.js";

const PROJECT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const projectId = new URLSearchParams(window.location.search).get("project");
const projectName = document.getElementById("project-name");
const projectIdLabel = document.getElementById("project-id");
const pageMessage = document.getElementById("page-message");
const backLink = document.getElementById("back-link");
const schedulesLink = document.getElementById("schedules-link");

const session = await requireAuth();
if (!session) {
  pageMessage.textContent = "Sign in to view project settings.";
  pageMessage.dataset.error = "true";
} else if (!projectId || !PROJECT_ID_PATTERN.test(projectId)) {
  pageMessage.textContent = "Choose a project to view its settings.";
  pageMessage.dataset.error = "true";
} else {
  const projectUrl = `/schedules?project=${encodeURIComponent(projectId)}`;
  backLink.href = projectUrl;
  schedulesLink.href = projectUrl;
  projectIdLabel.textContent = `Project ID: ${projectId}`;

  try {
    const project = await loadProject(projectId);
    if (!project) {
      pageMessage.textContent = "This project could not be found or you no longer have access to it.";
      pageMessage.dataset.error = "true";
    } else {
      projectName.textContent = project.project_name || "Untitled project";
      document.title = `${projectName.textContent} settings | Bzade`;
      pageMessage.hidden = true;
    }
  } catch (error) {
    console.error("Could not load the project settings context:", error);
    pageMessage.textContent = error.message || "Could not load this project. Try again.";
    pageMessage.dataset.error = "true";
  }
}
