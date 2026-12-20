export type Footprint = {x:number; z:number; sx:number; sz:number; round?:boolean};
type Point = Pick<Footprint,"x"|"z">;

/** All distances in scene metres. Expand obstacles by the swept radius of
 * the traveller. Four-way moves avoid diagonal cuts through chair corners. */
export function aisle(width:number, depth:number, entranceZ:number, obstacles:Footprint[], target:Footprint) {
  const step = Math.max(.15, Math.max(width,depth)/350);
  const minX = -width/2+.55, minZ = -depth/2+.55;
  const cols = Math.floor((width-1.1)/step)+1, rows = Math.floor((depth-1.1)/step)+1;
  const point = (i:number):Point => ({x:minX+(i%cols)*step,z:minZ+Math.floor(i/cols)*step});
  function gap(p:Point,b:Footprint) {
    const dx=Math.abs(p.x-b.x), dz=Math.abs(p.z-b.z);
    return b.round ? Math.hypot(dx,dz)-b.sx : Math.hypot(Math.max(0,dx-b.sx),Math.max(0,dz-b.sz));
  }
  const start = Math.round((entranceZ-minZ)/step)*cols;
  const prev = new Int32Array(rows*cols).fill(-2);
  prev[start]=-1;
  const queue=[start];
  for(let n=0;n<queue.length;n++){
    const i=queue[n], p=point(i);
    if(obstacles.some(b=>gap(p,b)<.45+step/2)) continue;
    if(gap(p,target)<=.98 && Math.abs(p.x)<=width/2-.75 && Math.abs(p.z)<=depth/2-.75 &&
      obstacles.every(b=>gap(p,b)>=.75)){
      const points:Point[]=[];
      for(let j=i;j>=0;j=prev[j]) points.push(point(j));
      return {points:points.reverse(), metres:(points.length-1)*step};
    }
    for(const j of [i+1,i-1,i+cols,i-cols]){
      if(prev[j]!==-2 || Math.abs(j%cols-i%cols)>1) continue;
      prev[j]=i;
      queue.push(j);
    }
  }
  return null;
}
