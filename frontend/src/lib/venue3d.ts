/**
 * Pure geometry + colour helpers for the 3D wedding hall (Venue3D).
 * Kept free of Three.js and React so they can be unit-tested with Vitest.
 */
import type { Guest, VenueTable } from "./types";

export const ADULT_PALETTE = [
  "#2E5A44", "#6C3A52", "#2E4266", "#76303E", "#59653C",
  "#98703F", "#43505E", "#5B2B40", "#274C5B", "#7A4B2A",
];
export const ELDERLY_PALETTE = ["#B65D38", "#A9553B", "#C16A3D", "#9C4C36", "#B0613F"];
export const CHILD_PALETTE = ["#6E8FB5", "#7C9F8E", "#C78663", "#8C7BB0"];
export const SKIN_PALETTE = ["#E9BC97", "#DBA57F", "#C78F66", "#F1C9A5", "#B67E58", "#8F5C3D"];
export const HAIR_PALETTE = ["#231A14", "#3A2A1D", "#15120F", "#4B3423", "#5A4030", "#1D1712"];
export const FLOWER_PALETTE = ["#F7EDDC", "#E9BFAE", "#8A2F44", "#D8A144", "#7F9C7C", "#F3D9C1", "#FBF6EC"];

/** Stable non-negative hash for a string (household → palette index). */
export function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

/** Length (metres) of a rectangular table for a given seat count. */
export function rectTableLength(capacity: number): number {
  return Math.min(6.4, Math.max(2.0, 1.1 + Math.ceil(capacity / 2) * 0.62));
}

export interface SeatSlot {
  /** Chair position. */
  x: number; z: number; yaw: number;
  /** Guest position (a little closer to the table). */
  gx: number; gz: number;
  /** Charger plate position. */
  px: number; pz: number;
}

/**
 * Chair, guest and plate positions for every seat at a table, in metres.
 * Round tables spread seats evenly around the cloth; rectangular tables use
 * two rows along the long sides. `yaw` turns a seated figure to face the table.
 */
export function seatSlots(t: VenueTable, cx: number, cz: number): SeatSlot[] {
  const cap = Math.max(0, Math.min(20, t.capacity));
  const out: SeatSlot[] = [];
  if (t.shape !== "rect") {
    for (let i = 0; i < cap; i++) {
      const a = (i / Math.max(1, cap)) * Math.PI * 2 - Math.PI / 2;
      const cos = Math.cos(a), sin = Math.sin(a);
      out.push({
        x: cx + cos * 1.04, z: cz + sin * 1.04, yaw: Math.PI / 2 - a,
        gx: cx + cos * 0.93, gz: cz + sin * 0.93,
        px: cx + cos * 0.57, pz: cz + sin * 0.57,
      });
    }
    return out;
  }
  const len = rectTableLength(cap);
  const perSide = Math.ceil(cap / 2);
  const span = len - 0.95;
  const side = (far: boolean) => {
    for (let i = 0; i < perSide && out.length < cap; i++) {
      const f = perSide === 1 ? 0.5 : i / (perSide - 1);
      const dx = -span / 2 + f * span;
      if (far) {
        out.push({
          x: cx + dx, z: cz - 0.88, yaw: Math.PI,
          gx: cx + dx, gz: cz - 0.74,
          px: cx + dx, pz: cz - 0.36,
        });
      } else {
        out.push({
          x: cx + dx, z: cz + 0.88, yaw: 0,
          gx: cx + dx, gz: cz + 0.74,
          px: cx + dx, pz: cz + 0.36,
        });
      }
    }
  };
  side(true);
  side(false);
  return out;
}

/** Clothing colour for a seated guest — the visual key of the 3D hall. */
export function guestClothColor(guest: Guest): string {
  const hh = hashString(guest.householdId || guest.name);
  if (guest.wheelchair) return "#1C6B7A";
  if (guest.vip) return "#C2963A";
  if (guest.ageGroup === "elderly") return ELDERLY_PALETTE[hh % ELDERLY_PALETTE.length];
  if (guest.ageGroup === "child") return CHILD_PALETTE[hh % CHILD_PALETTE.length];
  return ADULT_PALETTE[hh % ADULT_PALETTE.length];
}
