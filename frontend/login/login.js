import { getCurrentSession } from "../scripts/auth/session.js";
import { showToast } from "../scripts/ui/toast.js";
import {
  signIn,
  signInWithGoogle,
  signInWithFacebook,
  signInWithX,
  resetPassword,
  getAuthRedirectUrl,
  setAuthReturnToFromUrl,
} from '../scripts/auth/auth.js';

const form = document.querySelector('form');
const forgotPassword = document.querySelector('.forgot-password')
const facebookButton = document.querySelector('#facebook')
const googleButton = document.querySelector('#google')
const xButton = document.querySelector('#X')

setAuthReturnToFromUrl();
const postAuthRedirectUrl = getAuthRedirectUrl({ consume: false });

void getCurrentSession()
  .then((session) => {
    if (session) {
      getAuthRedirectUrl();
      window.location.replace(postAuthRedirectUrl);
    }
  })
  .catch((error) => console.warn("[LOGIN] Could not check the existing session:", error));

// Password visibility eye toggle
document.querySelectorAll('.eye-toggle').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const targetId = btn.getAttribute('data-target');
    const input = document.getElementById(targetId);
    if (!input) return;
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    const eyeShow = btn.querySelector('.eye-show');
    const eyeHide = btn.querySelector('.eye-hide');
    if (eyeShow && eyeHide) {
      eyeShow.style.display = isPassword ? 'none' : 'block';
      eyeHide.style.display = isPassword ? 'block' : 'none';
    }
  });
});

googleButton.addEventListener("click", async (event) => {
  event.preventDefault()
  try {
    await signInWithGoogle();
  } catch (error) {
    showToast('error', error.message || 'Google sign-in failed.');
  }
})

facebookButton.addEventListener("click", async (event) => {
  event.preventDefault();
  try {
    await signInWithFacebook();
  } catch (error) {
    showToast('error', error.message || 'Facebook sign-in failed.');
  }
});

xButton.addEventListener('click', async (event) => {
  event.preventDefault();
  try {
    await signInWithX();
  } catch (error) {
    showToast('error', error.message || 'X sign-in failed.');
  }
})

form.addEventListener('submit', async (event) => {
  event.preventDefault();

  const email = form.querySelector('input[type="email"]').value;
  const password = form.querySelector('input[type="password"]').value;

  try {
    const data = await signIn(email, password);
    const user = data?.user || data?.session?.user;
    const meta = user?.user_metadata || {};
    const firstName = meta.first_name || "";
    const fullName = meta.full_name || meta.name || "";
    const businessName = meta.business_name || (typeof localStorage !== "undefined" && localStorage.getItem("bzade_user_business")) || "";
    const chosen = firstName || fullName || businessName || email || "U";
    const initial = chosen.trim().charAt(0).toUpperCase();
    try {
      localStorage.setItem("bzade_user_initial", initial);
    } catch (_) {}

    showToast('success', 'Signed in successfully. Redirecting...');
    getAuthRedirectUrl();
    setTimeout(() => {
      window.location.replace(postAuthRedirectUrl);
    }, 400);
  } catch (error) {
    showToast('error', error.message || 'Invalid email or password.');
  }
});

forgotPassword.addEventListener('click', async (event) => {
  event.preventDefault();

  const email = form.querySelector('input[type="email"]').value;

  if (!email) {
    showToast('warn', 'Enter your email address in the field above first.');
    return;
  }

  try {
    await resetPassword(email);
    showToast('success', 'Password reset email sent. Check your inbox.');
  } catch (error) {
    showToast('error', error.message || 'Could not send reset email.');
  }
});