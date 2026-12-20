import { describe, expect, it } from "vitest";
import type { Guest, SeatingPlan, VenueTable } from "./types";
import { buildTableInfo, guestFlags, seatedCountByTable } from "./tableInfo";

function table(over: Partial<VenueTable> = {}): VenueTable {
  return {
    tableId: "t1", name: "Table 1", shape: "round", capacity: 10,
    x: 1200, y: 800, zone: "neutral", wheelchairAccessible: false,
    vipEligible: false, locked: false, version: 1, ...over,
  };
}

function guest(id: string, over: Partial<Guest> = {}): Guest {
  return {
    guestId: id, name: `Guest ${id}`, householdId: "hh_rao", householdName: "Rao",
    rsvpStatus: "confirmed", ageGroup: "adult", wheelchair: false, vip: false,
    dietary: "", language: "English", notes: "", version: 1, ...over,
  };
}

function plan(assignments: Record<string, string>, movedGuests: string[] = []): SeatingPlan {
  return {
    version: 2, status: "draft", origin: "optimizer", assignments,
    explanations: {}, score: { total: 0, breakdown: {} }, metrics: {}, warnings: [],
    comparison: { moved: movedGuests.length, kept: 0, movedGuests }, createdAt: 0,
  };
}

describe("table information", () => {
  it("counts seats, fill and free seats for one table only", () => {
    const guests = [guest("a"), guest("b"), guest("c")];
    const p = plan({ a: "t1", b: "t1", c: "t2" });
    const info = buildTableInfo(table({ capacity: 8 }), p, guests);
    expect(info.seated.map((g) => g.guestId)).toEqual(["a", "b"]);
    expect(info.seatedCount).toBe(2);
    expect(info.freeSeats).toBe(6);
    expect(info.fill).toBe(25);
    expect(info.meaning[0]).toContain("2 of 8 seats are taken — 6 free");
  });

  it("groups seated guests by family and counts special groups", () => {
    const guests = [
      guest("a", { householdId: "hh_rao", householdName: "Rao" }),
      guest("b", { householdId: "hh_rao", householdName: "Rao", ageGroup: "elderly" }),
      guest("c", { householdId: "hh_chopra", householdName: "Chopra", wheelchair: true, vip: true }),
    ];
    const info = buildTableInfo(
      table({ zone: "warm", wheelchairAccessible: true, vipEligible: true }),
      plan({ a: "t1", b: "t1", c: "t1" }),
      guests,
      ["c"],
    );
    expect(info.groups.map((g) => [g.householdName, g.guests.length])).toEqual([["Rao", 2], ["Chopra", 1]]);
    expect(info.counts).toEqual({ wheelchair: 1, elderly: 1, children: 0, vip: 1, moved: 1 });
    expect(info.flags).toContain("Warm zone");
    expect(info.flags).toContain("Wheelchair access");
    expect(info.flags).toContain("VIP table");
    expect(info.meaning.join(" ")).toContain("Rao (2), Chopra (1)");
    expect(info.meaning.join(" ")).toContain("1 guest moved here");
    expect(info.alerts).toEqual([]);
  });

  it("raises clear alerts for draught discomfort and missing wheelchair access", () => {
    const guests = [
      guest("e", { ageGroup: "elderly" }),
      guest("w", { wheelchair: true }),
      guest("k", { ageGroup: "child" }),
    ];
    const info = buildTableInfo(
      table({ zone: "draught", wheelchairAccessible: false }),
      plan({ e: "t1", w: "t1", k: "t1" }),
      guests,
    );
    expect(info.alerts).toHaveLength(3);
    expect(info.alerts[0]).toContain("grandparent");
    expect(info.alerts.join(" ")).toContain("wheelchair guest");
  });

  it("returns an empty but valid card for a table with no plan", () => {
    const info = buildTableInfo(table(), null, []);
    expect(info.seatedCount).toBe(0);
    expect(info.fill).toBe(0);
    expect(info.groups).toEqual([]);
    expect(info.meaning[0]).toContain("0 of 10 seats");
  });

  it("labels a guest with the flags that matter", () => {
    expect(guestFlags(guest("a", { wheelchair: true, vip: true, ageGroup: "elderly" }), true))
      .toEqual(["Wheelchair", "Grandparent", "VIP", "Moved"]);
    expect(guestFlags(guest("b"))).toEqual([]);
  });

  it("counts seated guests per table in one pass", () => {
    expect(seatedCountByTable(plan({ a: "t1", b: "t1", c: "t2" }))).toEqual({ t1: 2, t2: 1 });
    expect(seatedCountByTable(null)).toEqual({});
  });
});
