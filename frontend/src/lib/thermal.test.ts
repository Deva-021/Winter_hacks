import { expect, it } from "vitest";
import { attendanceChanges, thermalReport, findOpenTables } from "./thermal";
import type { Guest, VenueTable } from "./types";

const tables = ["warm","neutral","draught"].map((zone,i)=>({
  tableId:zone, zone, capacity:4, wheelchairAccessible:i===1, name:zone
})) as VenueTable[];
const guests = [{guestId:"grandma", ageGroup:"elderly"}] as Guest[];

it("uses the table zone and counts every seat in a late family",()=>{
  const report=thermalReport(tables,{grandma:"warm",child:"warm"},guests);
  expect(report.totals[0]).toMatchObject({elders:1,open:2});
  expect(findOpenTables(report,3,false,"warm")).toHaveLength(0);
  expect(findOpenTables(report,3,true,"all").map(r=>r.table.tableId)).toEqual(["neutral"]);
  expect(findOpenTables(report,2,false,"all")[0].table.tableId).toBe("warm");
});
it("reports missing tables, overflow and cold elders without negative vacancies",()=>{
  const report=thermalReport([{...tables[2],capacity:1}],{grandma:"draught",a:"draught",b:"removed"},guests);
  expect(report.missing).toBe(1);
  expect(report.overfull).toBe(true);
  expect(report.totals[2]).toMatchObject({elders:1,open:0});
});
it("spots equal-sized guest list changes by identity",()=>{
  const current = [{guestId:"a",rsvpStatus:"confirmed"},{guestId:"b",rsvpStatus:"declined"},
    {guestId:"c",rsvpStatus:"confirmed"}] as Guest[];
  expect(attendanceChanges({a:"1",b:"2"},current)).toEqual({saved:2,confirmed:2,added:1,departed:1});
});
