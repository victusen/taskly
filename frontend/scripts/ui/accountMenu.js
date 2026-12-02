import { getCurrentSession, resolveUserInitial, applyUserAvatar } from "../auth/session.js";
import { signOut } from "../auth/auth.js";
import { showToast } from "./toast.js";

const STYLE_ID = "account-menu-style";

function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    .avatar-menu-wrap { position: relative; display: inline-flex; }
    .avatar-menu {
      display: none; position: fixed; top: 12px; left: 12px;
      width: min(236px, calc(100vw - 24px)); max-width: calc(100vw - 24px);
      max-height: calc(100vh - 24px); overflow-y: auto; overscroll-behavior: contain;
      padding: 6px; box-sizing: border-box; background: #fff;
      border: 1px solid #e5e7eb; border-radius: 3px;
      box-shadow: 0 12px 32px rgba(17,24,39,.16); z-index: 1000;
    }
    .avatar-menu.open { display: block; }
    .avatar-account-info { display: flex; align-items: center; gap: 10px; min-width: 0; padding: 8px 8px 12px; border-bottom: 1px solid #e5e7eb; margin-bottom: 5px; }
    .avatar-account-initial { width: 34px; height: 34px; flex: 0 0 34px; display: grid; place-items: center; border-radius: 50%; background: #111827; color: #fff; font-size: 13px; font-weight: 650; }
    .avatar-account-details { min-width: 0; }
    .avatar-account-details strong, .avatar-account-details span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .avatar-account-details strong { color: #111827; font-size: 13px; font-weight: 650; }
    .avatar-account-details span { margin-top: 2px; color: #6b7280; font-size: 11px; }
    .avatar-menu-action { width: 100%; min-width: 0; min-height: 36px; display: flex; align-items: center; gap: 10px; padding: 8px 9px; border: 0; border-radius: 2px; background: transparent; color: #374151; font: inherit; font-size: 13px; line-height: 1.35; text-align: left; text-decoration: none; cursor: pointer; box-sizing: border-box; }
    .avatar-menu-action:hover { background: #f3f4f6; color: #111827; }
    .avatar-menu-action:focus-visible { outline: 2px solid #344054; outline-offset: -2px; }
    .avatar-menu-icon { width: 16px; height: 16px; flex: 0 0 16px; color: #667085; }
    .avatar-menu-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .avatar-menu-chevron { width: 14px; height: 14px; flex: 0 0 14px; margin-left: auto; color: #98a2b3; }
    .avatar-menu-check { width: 16px; flex: 0 0 16px; color: #111827; font-weight: 700; text-align: center; }
    .avatar-menu-action--sign-out { margin-top: 5px; border-top: 1px solid #e5e7eb; padding-top: 10px; }
    .avatar-menu-view-heading { padding: 4px 9px 8px; color: #667085; font-size: 11px; font-weight: 650; }
    .avatar-theme-view[hidden], .avatar-main-view[hidden] { display: none; }
    body[data-theme="dark"] .avatar-menu { background: #1f2937; color: #f9fafb; border-color: #374151; }
    body[data-theme="dark"] .avatar-account-info, body[data-theme="dark"] .avatar-menu-action--sign-out { border-color: #374151; }
    body[data-theme="dark"] .avatar-account-details strong, body[data-theme="dark"] .avatar-menu-action { color: #f9fafb; }
    body[data-theme="dark"] .avatar-account-details span, body[data-theme="dark"] .avatar-menu-view-heading { color: #9ca3af; }
    body[data-theme="dark"] .avatar-menu-icon, body[data-theme="dark"] .avatar-menu-chevron { color: #9ca3af; }
    body[data-theme="dark"] .avatar-menu-check { color: #f9fafb; }
    body[data-theme="dark"] .avatar-menu-action:hover { background: #374151; color: #fff; }
    body[data-theme="dark"] .avatar-menu-action:focus-visible { outline-color: #d1d5db; }
    @supports (height: 100dvh) {
      .avatar-menu { max-height: calc(100dvh - 24px); }
    }
  `;
  document.head.appendChild(style);
}

function createMenu() {
  const menu = document.createElement("div");
  menu.className = "avatar-menu";
  menu.id = "avatar-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Account menu");
  menu.innerHTML = `
    <div class="avatar-main-view" id="avatar-main-view">
      <div class="avatar-account-info">
        <div class="avatar-account-initial" id="avatar-account-initial">U</div>
        <div class="avatar-account-details">
          <strong id="avatar-account-name">Account</strong>
          <span id="avatar-account-email"></span>
        </div>
      </div>
      <a class="avatar-menu-action" href="/account/settings" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3"/>
          <path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"/>
        </svg>
        <span class="avatar-menu-label">Settings</span>
      </a>
      <button type="button" class="avatar-menu-action" id="avatar-theme-open" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4"/>
          <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>
        </svg>
        <span class="avatar-menu-label">Theme</span>
        <svg class="avatar-menu-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
      </button>
      <button type="button" class="avatar-menu-action" id="avatar-invite" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
          <circle cx="10" cy="7" r="4"/>
          <path d="M19 8v6m-3-3h6"/>
        </svg>
        <span class="avatar-menu-label">Invite someone</span>
      </button>
      <button type="button" class="avatar-menu-action avatar-menu-action--sign-out" id="avatar-sign-out" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M10 17l5-5-5-5m5 5H3"/>
          <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>
        </svg>
        <span class="avatar-menu-label">Sign out</span>
      </button>
    </div>
    <div class="avatar-theme-view" id="avatar-theme-view" hidden>
      <button type="button" class="avatar-menu-action" id="avatar-theme-back" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/><path d="M9 12h12"/></svg>
        <span class="avatar-menu-label">Back</span>
      </button>
      <div class="avatar-menu-view-heading">Appearance</div>
      <button type="button" class="avatar-menu-action" data-theme-choice="system" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="13" rx="1"/><path d="M8 21h8m-4-4v4"/>
        </svg>
        <span class="avatar-menu-label">System</span>
        <span class="avatar-menu-check" data-theme-check aria-hidden="true"></span>
      </button>
      <button type="button" class="avatar-menu-action" data-theme-choice="dark" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/></svg>
        <span class="avatar-menu-label">Dark</span>
        <span class="avatar-menu-check" data-theme-check aria-hidden="true"></span>
      </button>
      <button type="button" class="avatar-menu-action" data-theme-choice="light" role="menuitem">
        <svg class="avatar-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>
        </svg>
        <span class="avatar-menu-label">Light</span>
        <span class="avatar-menu-check" data-theme-check aria-hidden="true"></span>
      </button>
    </div>
  `;
  return menu;
}

export function initAccountMenu({
  triggerId = "avatar-btn",
  session: initialSession = null,
  onInvite = null,
} = {}) {
  const trigger = document.getElementById(triggerId);
  if (!trigger) return;

  injectStyles();
  try {
    document.body.dataset.theme = localStorage.getItem("bzade_theme") === "dark" ? "dark" : "";
  } catch (error) {
    console.error("Could not load theme preference:", error);
  }

  let wrap = trigger.closest(".avatar-menu-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "avatar-menu-wrap";
    trigger.parentNode.insertBefore(wrap, trigger);
    wrap.appendChild(trigger);
  }

  const existingMenu = wrap.querySelector(".avatar-menu") || document.getElementById("avatar-menu");
  const menu = createMenu();
  existingMenu?.replaceWith(menu);
  document.body.appendChild(menu);

  if (trigger.tagName !== "BUTTON") {
    trigger.setAttribute("role", "button");
    trigger.setAttribute("tabindex", "0");
  }
  trigger.setAttribute("aria-haspopup", "true");
  trigger.setAttribute("aria-expanded", "false");

  const mainView = menu.querySelector("#avatar-main-view");
  const themeView = menu.querySelector("#avatar-theme-view");
  const showView = (showTheme) => {
    mainView.hidden = showTheme;
    themeView.hidden = !showTheme;
  };
  const closeMenu = () => {
    menu.classList.remove("open");
    trigger.setAttribute("aria-expanded", "false");
    showView(false);
  };
  const positionMenu = () => {
    if (!menu.classList.contains("open")) return;
    const triggerRect = trigger.getBoundingClientRect();
    menu.style.maxHeight = "";
    const menuRect = menu.getBoundingClientRect();
    const viewportMargin = 12;
    const gap = 8;
    const maxLeft = Math.max(viewportMargin, window.innerWidth - menuRect.width - viewportMargin);
    const left = Math.min(Math.max(triggerRect.right - menuRect.width, viewportMargin), maxLeft);
    const belowTop = triggerRect.bottom + gap;
    const roomBelow = window.innerHeight - viewportMargin - belowTop;
    const roomAbove = triggerRect.top - gap - viewportMargin;
    let top;

    if (menuRect.height <= roomBelow) {
      top = belowTop;
    } else if (menuRect.height <= roomAbove) {
      top = triggerRect.top - gap - menuRect.height;
    } else if (roomBelow >= roomAbove && roomBelow > 0) {
      menu.style.maxHeight = `${roomBelow}px`;
      top = belowTop;
    } else if (roomAbove > 0) {
      menu.style.maxHeight = `${roomAbove}px`;
      top = triggerRect.top - gap - roomAbove;
    } else {
      menu.style.maxHeight = `${Math.max(0, window.innerHeight - viewportMargin * 2)}px`;
      top = viewportMargin;
    }

    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  };
  const refreshThemeSelection = () => {
    try {
      const currentTheme = localStorage.getItem("bzade_theme") || "system";
      themeView.querySelectorAll("[data-theme-choice]").forEach((option) => {
        option.querySelector("[data-theme-check]").textContent =
          option.dataset.themeChoice === currentTheme ? "✓" : "";
      });
    } catch (error) {
      console.error("Could not read theme preference:", error);
      showToast("error", "Could not load your theme preference.");
    }
  };
  const loadAccount = async () => {
    try {
      const session = initialSession || await getCurrentSession();
      const user = session?.user;
      if (!user) throw new Error("No signed-in account was returned.");
      const metadata = user.user_metadata || {};
      const name = metadata.full_name || metadata.name || metadata.first_name || user.email?.split("@")[0] || "Account";
      const initial = resolveUserInitial(session);
      menu.querySelector("#avatar-account-name").textContent = name;
      menu.querySelector("#avatar-account-email").textContent = user.email || "";
      menu.querySelector("#avatar-account-initial").textContent = initial;
      applyUserAvatar(initial, metadata.avatar_url, { userId: user.id });
    } catch (error) {
      console.error("Could not load account information:", error);
      showToast("error", error.message || "Could not load your account information.");
    }
  };

  trigger.addEventListener("click", async (event) => {
    event.stopPropagation();
    const open = !menu.classList.contains("open");
    menu.classList.toggle("open", open);
    trigger.setAttribute("aria-expanded", String(open));
    showView(false);
    if (open) {
      requestAnimationFrame(positionMenu);
      await loadAccount();
    }
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      trigger.click();
    }
  });
  document.addEventListener("click", (event) => {
    if (!wrap.contains(event.target) && !menu.contains(event.target)) closeMenu();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenu();
  });
  menu.querySelector("#avatar-theme-open").addEventListener("click", () => {
    showView(true);
    refreshThemeSelection();
    requestAnimationFrame(positionMenu);
  });
  menu.querySelector("#avatar-theme-back").addEventListener("click", () => {
    showView(false);
    requestAnimationFrame(positionMenu);
  });
  window.addEventListener("resize", positionMenu, { passive: true });
  document.addEventListener("scroll", positionMenu, { capture: true, passive: true });
  themeView.querySelectorAll("[data-theme-choice]").forEach((option) => {
    option.addEventListener("click", () => {
      if (option.dataset.themeChoice === "light") return;
      try {
        localStorage.setItem("bzade_theme", option.dataset.themeChoice);
        document.body.dataset.theme = option.dataset.themeChoice === "dark" ? "dark" : "";
        refreshThemeSelection();
      } catch (error) {
        console.error("Could not save theme preference:", error);
        showToast("error", "Could not save your theme preference.");
      }
    });
  });
  menu.querySelector("#avatar-invite").addEventListener("click", () => {
    closeMenu();
    if (onInvite) {
      onInvite();
    } else {
      document.getElementById("btn-header-invite")?.click();
    }
  });
  menu.querySelector("#avatar-sign-out").addEventListener("click", async () => {
    try {
      await signOut();
      window.location.href = new URL("/", window.location.origin).href;
    } catch (error) {
      console.error("[LOGOUT]", error);
      showToast("error", "Could not sign out. Please try again.");
    }
  });
}
