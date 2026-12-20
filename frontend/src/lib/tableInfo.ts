/**
 * Table information — plain-language facts about one table in a seating plan.
 * Pure helpers, free of React and Three.js, so they can be unit-tested.
 *
 * The 3D hall, the floor map and the Venue page all use this one builder so
 * every table tells the same story in simple words.
 */
import type { Guest, SeatingPlan, VenueTable, Zone } from "./types";

export const ZONE_INFO: Record<Zone, { label: string; hint: string }> = {
  warm: {
    label: "Warm zone",
    hint: "Heaters run along this wall. The best place for grandparents and children.",
  },
  neutral: {
    label: "Central hall",
    hint: "Middle of the hall. No heaters here and no cold draught.",
  },
  draught: {
    label: "Draught corridor",
    hint: "Cold air comes in from the entrance door. Keep grandparents and children away from this side.",
  },
};

export interface GuestGroup {
  householdId: string;
  householdName: string;
  guests: Guest[];
}

export interface TableInfo {
  table: VenueTable;
  /** Guests seated at this table, in plan order. */
  seated: Guest[];
  seatedCount: number;
  capacity: number;
  freeSeats: number;
  /** 0–100 % of seats used. */
  fill: number;
  /** Seated guests grouped by household (keeps families easy to read). */
  groups: GuestGroup[];
  counts: {
    wheelchair: number;
    elderly: number;
    children: number;
    vip: number;
    moved: number;
  };
  zoneLabel: string;
  zoneHint: string;
  /** Short chips for the table itself: zone, access, VIP, shape. */
  flags: string[];
  /** Simple sentences that explain what this table looks like on the night. */
  meaning: string[];
  /** Things a planner must fix (hard-rule breaches or discomfort). */
  alerts: string[];
}

/** Small labels for one guest, in the order a planner cares about them. */
export function guestFlags(g: Guest, moved = false): string[] {
  const out: string[] = [];
  if (g.wheelchair) out.push("Wheelchair");
  if (g.ageGroup === "elderly") out.push("Grandparent");
  if (g.ageGroup === "child") out.push("Child");
  if (g.vip) out.push("VIP");
  if (moved) out.push("Moved");
  return out;
}

/**
 * Build the full description of one table for a plan.
 * `movedGuests` is optional — pass the guests moved from the previous plan.
 */
export function buildTableInfo(
  table: VenueTable,
  plan: SeatingPlan | null | undefined,
  guests: Guest[],
  movedGuests?: Iterable<string>,
): TableInfo {
  const moved = new Set<string>(movedGuests ?? []);
  const byId: Record<string, Guest> = {};
  for (const g of guests) byId[g.guestId] = g;

  const assignments = plan?.assignments || {};
  const seated: Guest[] = [];
  for (const [gid, tid] of Object.entries(assignments)) {
    if (tid !== table.tableId) continue;
    const g = byId[gid];
    if (g) seated.push(g);
  }

  const capacity = Math.max(0, table.capacity);
  const seatedCount = seated.length;
  const freeSeats = Math.max(0, capacity - seatedCount);
  const fill = capacity > 0 ? Math.min(100, Math.round((seatedCount / capacity) * 100)) : 0;

  const counts = {
    wheelchair: seated.filter((g) => g.wheelchair).length,
    elderly: seated.filter((g) => g.ageGroup === "elderly").length,
    children: seated.filter((g) => g.ageGroup === "child").length,
    vip: seated.filter((g) => g.vip).length,
    moved: seated.filter((g) => moved.has(g.guestId)).length,
  };

  // group by household, keeping first-seen order
  const groupMap = new Map<string, GuestGroup>();
  for (const g of seated) {
    const key = g.householdId || g.name;
    let grp = groupMap.get(key);
    if (!grp) {
      grp = { householdId: key, householdName: g.householdName || "Guest", guests: [] };
      groupMap.set(key, grp);
    }
    grp.guests.push(g);
  }
  const groups = [...groupMap.values()];

  const zone = ZONE_INFO[table.zone] || ZONE_INFO.neutral;

  const flags: string[] = [zone.label, table.shape === "rect" ? "Long table" : "Round table"];
  if (table.wheelchairAccessible) flags.push("Wheelchair access");
  if (table.vipEligible) flags.push("VIP table");
  if (table.locked) flags.push("Locked");

  const meaning: string[] = [];
  meaning.push(
    capacity > 0
      ? `${seatedCount} of ${capacity} seats are taken${freeSeats > 0 ? ` — ${freeSeats} free` : " — the table is full"}.`
      : "This table has no seats yet.",
  );
  meaning.push(zone.hint);
  if (table.wheelchairAccessible) {
    meaning.push("Step-free route: wheelchair guests can sit here.");
  }
  if (table.vipEligible) {
    meaning.push("VIP / head table: the family VIPs can sit here.");
  }
  if (counts.wheelchair) meaning.push(`Wheelchair guests here: ${counts.wheelchair}.`);
  if (counts.elderly) meaning.push(`Grandparents here: ${counts.elderly}.`);
  if (counts.children) meaning.push(`Children here: ${counts.children}.`);
  if (counts.vip) meaning.push(`VIP guests here: ${counts.vip}.`);
  if (groups.length) {
    meaning.push(
      `${groups.length} ${groups.length === 1 ? "family sits" : "families sit"} here: ` +
      groups.map((g) => `${g.householdName} (${g.guests.length})`).join(", ") + ".",
    );
  }
  if (counts.moved) {
    meaning.push(`${counts.moved} ${counts.moved === 1 ? "guest" : "guests"} moved here from the previous plan.`);
  }

  const alerts: string[] = [];
  if (seatedCount > capacity && capacity > 0) {
    alerts.push(`Over capacity: ${seatedCount} guests for ${capacity} seats.`);
  }
  if (table.zone === "draught" && counts.elderly > 0) {
    alerts.push(`${counts.elderly} grandparent${counts.elderly === 1 ? "" : "s"} sit in the cold draught corridor.`);
  }
  if (table.zone === "draught" && counts.children > 0) {
    alerts.push(`${counts.children} child${counts.children === 1 ? "" : "ren"} sit in the cold draught corridor.`);
  }
  if (!table.wheelchairAccessible && counts.wheelchair > 0) {
    alerts.push(`${counts.wheelchair} wheelchair guest${counts.wheelchair === 1 ? "" : "s"} sit at a table without step-free access.`);
  }

  return {
    table, seated, seatedCount, capacity, freeSeats, fill, groups, counts,
    zoneLabel: zone.label, zoneHint: zone.hint, flags, meaning, alerts,
  };
}

/** Seats used per table in a plan: tableId → seated count. */
export function seatedCountByTable(plan: SeatingPlan | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (!plan) return out;
  for (const tid of Object.values(plan.assignments || {})) {
    out[tid] = (out[tid] || 0) + 1;
  }
  return out;
}
