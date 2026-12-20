import { expect,it } from "vitest";
import { aisle } from "./aisle";

const target={x:3,z:0,sx:1,sz:1,round:true};
const barrier={x:0,z:0,sx:.4,sz:1};
it("finds a detour and room to turn",()=>{
  const route=aisle(14,10,0,[target,barrier],target)!;
  expect(route.metres).toBeGreaterThan(8);
  expect(route.points.some(p=>Math.abs(p.z)>1.45)).toBe(true);
  const end=route.points.at(-1)!;
  expect(Math.hypot(end.x-target.x,end.z)).toBeGreaterThanOrEqual(1.75);
});
it("does not route through a continuous wall",()=>{
  expect(aisle(14,10,0,[target,{...barrier,sz:5}],target)).toBeNull();
});
