"use client";
/** Cognito hosted-UI redirect target: exchange code -> tokens -> app. */
import { useRef, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { exchangeCode, useAuth } from "@/lib/auth";

function CallbackInner() {
  const router = useRouter();
  const params = useSearchParams();
  const started = useRef(false);
  const { user } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const code = params.get("code");
    if (started.current) return;
    if (!code) {
      setError(params.get("error_description") || "Please start sign-in again.");
      return;
    }
    started.current = true;
    exchangeCode(code)
      .then(() => window.location.replace(sessionStorage.getItem("warmseat.afterLogin")==="/dashboard#demos" ? "/dashboard#demos" : "/dashboard"))
      .catch((e) => setError(String(e.message || e)));
  }, [params, router]);

  useEffect(() => {
    if (user?.mode === "mock") router.replace("/dashboard");
  }, [user, router]);

  if (error) {
    return (
      <div className="card p-8 max-w-md text-center">
        <h1 className="font-display text-xl">Sign-in failed</h1>
        <p className="text-sm text-warmgrey mt-2">{error}</p>
        <a href="/" className="btn-primary mt-5 inline-flex">Back home</a>
      </div>
    );
  }
  return (
    <div className="text-warmgrey flex items-center gap-3">
      <span className="w-5 h-5 rounded-full border-2 border-gold border-t-transparent animate-spin" />
      Signing you in…
    </div>
  );
}

export default function AuthCallback() {
  return (
    <div className="min-h-screen grid place-items-center px-6">
      <Suspense
        fallback={
          <div className="text-warmgrey flex items-center gap-3">
            <span className="w-5 h-5 rounded-full border-2 border-gold border-t-transparent animate-spin" />
            Signing you in…
          </div>
        }>
        <CallbackInner />
      </Suspense>
    </div>
  );
}
