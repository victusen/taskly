// import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.116.0/+esm"
import { ensureNetworkConnection } from '../utils/network.js';

// console.log(createClient);

const SUPABASE_URL = 'https://xpawzghnnydtjtloxxvt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_hmxDBByNrcbAjzTKAJlRUA_aB8XZFlt';
const AUTH_RETURN_TO_KEY = "bzade.auth.returnTo";

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY
);

// Silence console.log in production
if (typeof window !== "undefined" && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
  console.log = () => {};
}

export function getAppRedirectUrl(targetFile = "dashboard") {
  return `${window.location.origin}/${targetFile.replace(/^\/+/, "")}`;
}

function getSafeInternalPath(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname.startsWith("//")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function setAuthReturnTo(path) {
  const safePath = getSafeInternalPath(path);
  if (!safePath) return false;
  try {
    window.sessionStorage.setItem(AUTH_RETURN_TO_KEY, safePath);
    return true;
  } catch (error) {
    console.warn("[AUTH] Could not store the sign-in return path:", error);
    return false;
  }
}

export function setAuthReturnToFromUrl() {
  const returnTo = new URLSearchParams(window.location.search).get("returnTo");
  if (returnTo) setAuthReturnTo(returnTo);
}

export function getAuthRedirectUrl({ consume = true } = {}) {
  let path = null;
  try {
    path = getSafeInternalPath(window.sessionStorage.getItem(AUTH_RETURN_TO_KEY));
    if (consume) window.sessionStorage.removeItem(AUTH_RETURN_TO_KEY);
  } catch (error) {
    console.warn("[AUTH] Could not read the sign-in return path:", error);
  }
  return `${window.location.origin}${path || "/dashboard"}`;
}

async function signInWithProvider(provider, options = {}) {
  ensureNetworkConnection();
  const { data, error } = await supabase.auth.signInWithOAuth({ provider, options });
  if (error) throw error;
  return data;
}

export async function signInWithGoogle() {
  return signInWithProvider('google', {
    redirectTo: getAuthRedirectUrl(),
    scopes: 'openid email'
  });
}

export async function signInWithGithub() {
  return signInWithProvider('github', {
    redirectTo: getAuthRedirectUrl()
  });
}

export async function signInWithFacebook() {
  return signInWithProvider('facebook', {
    redirectTo: getAuthRedirectUrl()
  });
}

export async function signInWithX() {
  return signInWithProvider('x', {
    redirectTo: getAuthRedirectUrl()
  });
}

export async function signIn(email, password) {
  ensureNetworkConnection();
  const { 
    data, error 
  } = await supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function signUp(email, password, firstName, lastName) {
  ensureNetworkConnection();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { first_name: firstName, last_name: lastName },
      emailRedirectTo: getAuthRedirectUrl({ consume: false })
    }
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function resetPassword(email) {
  ensureNetworkConnection();
  const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: getAppRedirectUrl('/reset-password')
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function signOut() {
  ensureNetworkConnection();
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw error;
  }
}

export async function updatePassword(newPassword) {
  ensureNetworkConnection();
  const { data, error } = await supabase.auth.updateUser({
    password: newPassword
  });

  if (error) {
    throw error;
  }

  return data;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();

  if (error) throw error;

  return data.session;
}

export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error) throw error;

  return data.user;
}

export async function getUserProfile(userId) {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw error;

  return data;
}