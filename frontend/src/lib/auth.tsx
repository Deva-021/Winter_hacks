"use client";
/**
 * Authentication.
 *
 * mock mode  (local dev, NEXT_PUBLIC_AUTH_MODE=mock): a fixed development
 *            identity. Clearly labelled everywhere — NEVER valid against AWS.
 * cognito    (AWS): authorization-code flow with PKCE against the Cognito
 *            hosted UI. Tokens in memory + sessionStorage; refresh handled
 *            on 401. No secrets in the frontend (public client).
 */
import {
  createContext, useCallback, useContext, useEffect, useMemo, useState,
} from "react";
import { setAccessToken } from "./api";

export type AuthMode = "mock" | "cognito";
export const AUTH_MODE: AuthMode =
  process.env.NEXT_PUBLIC_AUTH_MODE === "cognito" ? "cognito" : "mock";

export interface SessionUser {
  username: string;
  name: string;
  mode: AuthMode;
}

const COGNITO_DOMAIN = process.env.NEXT_PUBLIC_COGNITO_DOMAIN || "";
const COGNITO_CLIENT_ID = process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID || "";

// ---- PKCE helpers --------------------------------------------------------
function b64url(bytes: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function pkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)).buffer);
  const digest = await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(digest) };
}

function redirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

// ---- context ---------------------------------------------------------------
interface AuthCtx {
  user: SessionUser | null;
  loading: boolean;
  signIn: () => void;
  signOut: () => void;
}
const Ctx = createContext<AuthCtx>({
  user: null, loading: true, signIn: () => {}, signOut: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (AUTH_MODE === "mock") {
      setUser({
        username: "local-dev-planner",
        name: "Local Dev Planner",
        mode: "mock",
      });
      setLoading(false);
      return;
    }
    // cognito: restore session from storage
    const at = sessionStorage.getItem("warmseat.id");
    const uname = sessionStorage.getItem("warmseat.user");
    if (at && uname) {
      setAccessToken(at);
      setUser({
        username: uname,
        name: uname,
        mode: "cognito",
      });
    }
    setLoading(false);
  }, []);

  const signIn = useCallback(() => {
    if (AUTH_MODE === "mock") return;
    pkcePair().then(({ verifier, challenge }) => {
      sessionStorage.setItem("warmseat.pkce", verifier);
      sessionStorage.setItem("warmseat.afterLogin", window.location.hash === "#demos" ? "/dashboard#demos" : "/dashboard");
      const params = new URLSearchParams({
        client_id: COGNITO_CLIENT_ID,
        redirect_uri: redirectUri(),
        response_type: "code",
        scope: "openid email profile",
        code_challenge: challenge,
        code_challenge_method: "S256",
      });
      window.location.href = `${COGNITO_DOMAIN}/login?${params}`;
    });
  }, []);

  const signOut = useCallback(() => {
    setAccessToken(null);
    sessionStorage.clear();
    setUser(null);
    if (AUTH_MODE === "cognito" && COGNITO_DOMAIN) {
      window.location.href = `${COGNITO_DOMAIN}/logout?client_id=${
        COGNITO_CLIENT_ID}&logout_uri=${encodeURIComponent(
        window.location.origin)}`;
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, signIn, signOut }),
    [user, loading, signIn, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

/** Exchange the hosted-UI authorization code for tokens (PKCE). */
export async function exchangeCode(code: string): Promise<string> {
  const verifier = sessionStorage.getItem("warmseat.pkce") || "";
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: COGNITO_CLIENT_ID,
    code,
    redirect_uri: `${window.location.origin}/auth/callback`,
    code_verifier: verifier,
  });
  const resp = await fetch(`${COGNITO_DOMAIN}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!resp.ok) throw new Error("Token exchange failed");
  const tokens = await resp.json();
  setAccessToken(tokens.id_token);
  sessionStorage.setItem("warmseat.id", tokens.id_token);
  // decode the username from the id token payload (no verification here —
  // API Gateway verifies the signature; this is display only)
  try {
    const claims = JSON.parse(
      atob(tokens.id_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    sessionStorage.setItem("warmseat.user", claims["cognito:username"] || "user");
  } catch {
    sessionStorage.setItem("warmseat.user", "user");
  }
  return tokens.id_token;
}
