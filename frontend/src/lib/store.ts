"use client";
/** Client state: the active wedding (localStorage-persisted). */
import { create } from "zustand";
import type { Wedding } from "./types";

interface AppState {
  wedding: Wedding | null;
  setWedding: (w: Wedding | null) => void;
}

export const useApp = create<AppState>((set) => ({
  wedding: null,
  setWedding: (w) => {
    set({ wedding: w });
    if (typeof window !== "undefined") {
      if (w) localStorage.setItem("warmseat.weddingId", w.weddingId);
      else localStorage.removeItem("warmseat.weddingId");
    }
  },
}));

export function storedWeddingId(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("warmseat.weddingId");
}
