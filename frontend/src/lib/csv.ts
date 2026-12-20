/**
 * CSV import/export helpers with formula-injection protection and
 * per-row validation (mirrors backend rules — server still re-validates).
 */
import { z } from "zod";
import type { AgeGroup, RsvpStatus } from "./types";

export const guestRowSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  householdId: z.string().trim().max(64).optional().default(""),
  householdName: z.string().trim().max(100).optional().default(""),
  rsvpStatus: z.enum(["pending", "confirmed", "declined"]).default("pending"),
  ageGroup: z.enum(["child", "adult", "elderly"]).default("adult"),
  wheelchair: z.boolean().default(false),
  vip: z.boolean().default(false),
  dietary: z.string().trim().max(120).optional().default(""),
});

export type GuestRow = z.infer<typeof guestRowSchema>;

const HEADER = "name,householdId,householdName,rsvpStatus,ageGroup,wheelchair,vip,dietary";

export function csvTemplate(): string {
  return [
    HEADER,
    "Meera Iyer,hh_iyer,The Iyer Family,confirmed,elderly,yes,,vegetarian",
    "Vikram Iyer,hh_iyer,The Iyer Family,confirmed,adult,,,",
    "Aarav Iyer,hh_iyer,The Iyer Family,pending,child,,no,",
  ].join("\n");
}

function truthy(v: string): boolean {
  return ["1", "true", "yes", "y"].includes(v.trim().toLowerCase());
}

/** Parse a guest CSV text -> { rows, errors[] } (client-side pre-check). */
export function parseGuestCsv(text: string): {
  rows: GuestRow[];
  errors: { row: number; error: string }[];
} {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], errors: [{ row: 1, error: "Empty file" }] };
  // header detection (case-insensitive 'name')
  const first = lines[0].toLowerCase();
  const hasHeader = first.startsWith("name");
  const dataLines = hasHeader ? lines.slice(1) : lines;
  const errors: { row: number; error: string }[] = [];
  const rows: GuestRow[] = [];
  dataLines.forEach((line, i) => {
    const cols = line.split(",").map((c) => c.trim());
    const raw = {
      name: cols[0] ?? "",
      householdId: cols[1] ?? "",
      householdName: cols[2] ?? "",
      rsvpStatus: (cols[3] || "pending").toLowerCase(),
      ageGroup: (cols[4] || "adult").toLowerCase(),
      wheelchair: truthy(cols[5] ?? ""),
      vip: truthy(cols[6] ?? ""),
      dietary: cols[7] ?? "",
    };
    const parsed = guestRowSchema.safeParse(raw);
    if (!parsed.success) {
      errors.push({
        row: hasHeader ? i + 2 : i + 1,
        error: parsed.error.issues[0]?.path[0] === "rsvpStatus"
          ? `Unknown RSVP status "${raw.rsvpStatus}". Use pending, confirmed or declined.`
          : parsed.error.issues[0]?.message || "Invalid row",
      });
    } else {
      rows.push(parsed.data);
    }
  });
  // duplicate detection within the file (duplicates are dropped, not sent)
  const seen = new Set<string>();
  const unique: GuestRow[] = [];
  for (const r of rows) {
    const key = `${r.name.toLowerCase()}|${r.householdId}`;
    if (seen.has(key)) {
      errors.push({ row: 0, error: `Duplicate in file: ${r.name}` });
      continue;
    }
    seen.add(key);
    unique.push(r);
  }
  return { rows: unique, errors };
}

/** Excel formula-injection protection for anything we export client-side. */
export function sanitizeCsvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /^[=+\t\r@]/.test(s) ? `'${s}` : s;
}
