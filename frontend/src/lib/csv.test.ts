import { describe, expect, it } from "vitest";
import { csvTemplate, parseGuestCsv, sanitizeCsvCell } from "./csv";

describe("parseGuestCsv", () => {
  it("parses the official template", () => {
    const { rows, errors } = parseGuestCsv(csvTemplate());
    expect(errors).toHaveLength(0);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      name: "Meera Iyer", ageGroup: "elderly", wheelchair: true,
    });
  });

  it("flags invalid rows and duplicates", () => {
    const csv = [
      "name,householdId,householdName,rsvpStatus,ageGroup,wheelchair",
      "A G,hh1,The G Family,confirmed,adult,no",
      "B G,hh1,The G Family,weirdstatus,adult,no",
      "A G,hh1,The G Family,confirmed,adult,no",
      ",hh1,The G Family,confirmed,adult,no",
    ].join("\n");
    const { rows, errors } = parseGuestCsv(csv);
    expect(rows).toHaveLength(1);
    expect(errors.some((e) =>
      e.error.includes("Duplicate") || e.error.includes("duplicate"))).toBe(true);
    expect(errors.some((e) => e.error.includes("weirdstatus"))).toBe(true);
    expect(errors.some((e) => e.error.includes("Name"))).toBe(true);
  });

  it("accepts headerless rows with defaults", () => {
    const { rows } = parseGuestCsv("Solo Guest");
    expect(rows[0]).toMatchObject({ name: "Solo Guest", rsvpStatus: "pending" });
  });
});

describe("sanitizeCsvCell (formula injection)", () => {
  it("neutralises formulas and passes plain text", () => {
    expect(sanitizeCsvCell("=SUM(A1:A9)")).toBe("'=SUM(A1:A9)");
    expect(sanitizeCsvCell("+1")).toBe("'+1");
    expect(sanitizeCsvCell("@cmd")).toBe("'@cmd");
    expect(sanitizeCsvCell("Meera Iyer")).toBe("Meera Iyer");
    expect(sanitizeCsvCell(null)).toBe("");
  });
});
