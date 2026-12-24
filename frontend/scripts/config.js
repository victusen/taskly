// frontend/scripts/config.js

const isLocalDevelopment = ["localhost", "127.0.0.1"].includes(window.location.hostname);

export const BACKEND_URL = isLocalDevelopment
  ? "http://localhost:3000"
  : "https://api.bzade.app";

export const BACKUP_BACKEND_URL = isLocalDevelopment
  ? ""
  : "https://taskly.pxxl.click";

export const ROUTES = {
  home: "/",
  pricing: "/pricing",
  login: "/login",
  signup: "/signup",
  resetPassword: "/reset-password",
  app: "/app",
  mailAccounts: "/app/mail-accounts",
  jobs: (projectId) => `/app/jobs?project=${encodeURIComponent(projectId)}`,
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  dataProtection: "/legal/data-protection",
};
