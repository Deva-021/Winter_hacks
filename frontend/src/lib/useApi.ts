"use client";
/** Minimal data-fetch hooks with refresh + polling (for live updates). */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

export function useApi<T>(
  fetcher: () => Promise<T | null>,
  deps: unknown[] = [],
  opts: { pollMs?: number } = {},
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const alive = useRef(true);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    try {
      const d = await fetcherRef.current();
      if (alive.current && request === sequence.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (alive.current && request === sequence.current) {
        setError(
          e instanceof ApiError ? e.message : "Network error — is the backend running?",
        );
      }
    } finally {
      if (alive.current && request === sequence.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    setData(null);
    setLoading(true);
    refresh();
    let timer: ReturnType<typeof setInterval> | undefined;
    if (opts.pollMs) timer = setInterval(refresh, opts.pollMs);
    return () => {
      alive.current = false;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, opts.pollMs]);

  return { data, error, loading, refresh, setData };
}
