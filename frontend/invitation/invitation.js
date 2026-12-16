import { getCurrentSession } from "../scripts/auth/session.js";
import { acceptInvitation } from "../scripts/api/invitations.js";
import { signOut } from "../scripts/auth/auth.js";

const params = new URLSearchParams(window.location.search);
const token = params.get("token");
const returnTo = `/invitation?token=${encodeURIComponent(token || "")}`;
const signInUrl = new URL("/login", window.location.origin);
signInUrl.searchParams.set("returnTo", returnTo);

const acceptButton = document.getElementById("accept-button");
const signInLink = document.getElementById("sign-in-link");
const switchAccountButton = document.getElementById("switch-account-button");
const signedInEmail = document.getElementById("signed-in-email");
const message = document.getElementById("message");
const errorMessage = document.getElementById("error");
const projectLink = document.getElementById("project-link");

window.history.replaceState({}, document.title, window.location.pathname);

function showError(text) {
  errorMessage.textContent = text;
  errorMessage.hidden = false;
}

if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
  showError("This invitation link is invalid or incomplete. Ask the sender to send a new invitation.");
} else {
  try {
    const session = await getCurrentSession();
    if (!session) {
      signInLink.href = signInUrl.href;
      signInLink.hidden = false;
      message.textContent = "You’ll return here after signing in.";
    } else {
      signedInEmail.textContent = `Signed in as ${session.user.email || "an account without an email address"}.`;
      signedInEmail.hidden = false;
      acceptButton.hidden = false;
      acceptButton.addEventListener("click", async () => {
        acceptButton.disabled = true;
        acceptButton.textContent = "Accepting...";
        errorMessage.hidden = true;
        message.textContent = "Confirming your access...";
        try {
          const response = await acceptInvitation(token);
          const accepted = response.data;
          message.textContent = accepted.scope === "project"
            ? "Invitation accepted. You now have access to the project."
            : "Invitation accepted. You now have access to the workspace.";
          acceptButton.hidden = true;
          projectLink.href = accepted.project_id
            ? `/schedules?project=${encodeURIComponent(accepted.project_id)}`
            : "/dashboard";
          projectLink.textContent = accepted.project_id ? "Open project" : "Go to dashboard";
          projectLink.hidden = false;
        } catch (error) {
          message.textContent = "";
          showError(error.message || "Could not accept this invitation.");
          if (error.code === "INVITATION_EMAIL_MISMATCH") {
            switchAccountButton.hidden = false;
          }
          acceptButton.disabled = false;
          acceptButton.textContent = "Try again";
        }
      });
      switchAccountButton.addEventListener("click", async () => {
        switchAccountButton.disabled = true;
        try {
          await signOut();
          window.location.assign(signInUrl.href);
        } catch (error) {
          showError(error.message || "Could not sign out. Please try again.");
          switchAccountButton.disabled = false;
        }
      });
    }
  } catch (error) {
    showError(error.message || "Could not check your sign-in status. Refresh and try again.");
  }
}
