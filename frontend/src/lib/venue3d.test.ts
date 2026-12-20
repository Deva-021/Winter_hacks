import { describe, expect, it } from "vitest";
import type { Guest, VenueTable } from "./types";
import {
  ADULT_PALETTE, CHILD_PALETTE, ELDERLY_PALETTE,
  guestClothColor, hashString, rectTableLength, seatSlots,
} from "./venue3d";

function table(shape: "round" | "rect", capacity: number): VenueTable {
  return {
    tableId: "t1", name: "Table 1", shape, capacity, x: 1200, y: 800,
    zone: "neutral", wheelchairAccessible: false, vipEligible: false,
    locked: false, version: 1,
  };
}

function guest(over: Partial<Guest>): Guest {
  return {
    guestId: "g1", name: "Asha Rao", householdId: "hh_rao", householdName: "Rao",
    rsvpStatus: "confirmed", ageGroup: "adult", wheelchair: false, vip: false,
    dietary: "", language: "English", notes: "", version: 1, ...over,
  };
}

describe("3D hall geometry", () => {
  it("places round-table seats evenly around the table, facing the centre", () => {
    const slots = seatSlots(table("round", 10), 0, 0);
    expect(slots).toHaveLength(10);
    for (const s of slots) {
      expect(Math.hypot(s.x, s.z)).toBeCloseTo(1.04, 5);
      expect(Math.hypot(s.gx, s.gz)).toBeCloseTo(0.93, 5);
      // a figure with yaw faces local -Z → (−sin yaw, −cos yaw); must point to the centre
      const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const len = Math.hypot(s.gx, s.gz);
      expect(fx * (-s.gx / len) + fz * (-s.gz / len)).toBeGreaterThan(0.999);
      // plate sits inside the table cloth (radius 0.86)
      expect(Math.hypot(s.px, s.pz)).toBeLessThan(0.86);
    }
  });

  it("places rectangular-table seats in two rows along the long sides", () => {
    const slots = seatSlots(table("rect", 10), 5, -2);
    expect(slots).toHaveLength(10);
    const far = slots.filter((s) => s.z < -2);
    const near = slots.filter((s) => s.z > -2);
    expect(far).toHaveLength(5);
    expect(near).toHaveLength(5);
    for (const s of far) expect(s.yaw).toBeCloseTo(Math.PI, 5);
    for (const s of near) expect(s.yaw).toBeCloseTo(0, 5);
    const len = rectTableLength(10);
    for (const s of slots) {
      expect(Math.abs(s.x - 5)).toBeLessThan(len / 2);
      expect(Math.abs(s.pz - (-2))).toBeLessThan(0.5);
    }
  });

  it("keeps rectangular table length within bounds", () => {
    expect(rectTableLength(2)).toBe(2.0);
    expect(rectTableLength(4)).toBeCloseTo(2.34, 5);
    expect(rectTableLength(10)).toBeCloseTo(4.2, 5);
    expect(rectTableLength(40)).toBe(6.4);
  });
});

describe("3D guest colours", () => {
  it("uses the group colour for wheelchair, VIP, elderly and child guests", () => {
    expect(guestClothColor(guest({ wheelchair: true }))).toBe("#1C6B7A");
    expect(guestClothColor(guest({ vip: true }))).toBe("#C2963A");
    expect(ELDERLY_PALETTE).toContain(guestClothColor(guest({ ageGroup: "elderly" })));
    expect(CHILD_PALETTE).toContain(guestClothColor(guest({ ageGroup: "child" })));
  });

  it("gives adults a stable household colour", () => {
    const a = guestClothColor(guest({ householdId: "hh_sharma" }));
    const b = guestClothColor(guest({ householdId: "hh_sharma", name: "Other Name" }));
    expect(a).toBe(b);
    expect(ADULT_PALETTE).toContain(a);
    expect(hashString("hh_sharma")).toBe(hashString("hh_sharma"));
  });
});
