import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** World units are metres. The camera travels along -Z through four floral bays. */
export function buildProcession(host:HTMLDivElement){
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:"high-performance"});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.6));
  host.appendChild(renderer.domElement);
  const camera=new T.PerspectiveCamera(57,1,.06,75);
  const scene=new T.Scene();
  const resize=new ResizeObserver(()=>{
    const {clientWidth:w,clientHeight:h}=host;
    if(!w||!h)return;
    camera.aspect=w/h;
    camera.fov=w<h?72:55;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
  });
  resize.observe(host);
  scene.add(new T.HemisphereLight(0xffe1bd,0x90644e,1.55));
  const key=new T.DirectionalLight(0xffe6c1,2.3);
  key.position.set(4,7,6);scene.add(key);
  const metal=new T.MeshStandardMaterial({color:0xd79c51,metalness:.54,roughness:.3});
  const cream=new T.MeshStandardMaterial({color:0xffdfbb,roughness:.7});
  const glow=new T.MeshBasicMaterial({color:0xfff3ba});
  const flora=new T.MeshStandardMaterial({roughness:.78,side:T.DoubleSide});
  const obj=new T.Object3D();
  const bulbs:T.Vector3[]=[];
  let seed=7337;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  function batch(geometry:T.BufferGeometry,material:T.Material,limit:number){
    const mesh=new T.InstancedMesh(geometry,material,limit);
    mesh.count=0;scene.add(mesh);
    return (x:number,y:number,z:number,w:number,h:number,d:number,roll=0,colour?:number)=>{
      obj.position.set(x,y,z);obj.scale.set(w,h,d);
      obj.rotation.set(colour?rand()*Math.PI:0,colour?rand()*Math.PI:0,roll);
      obj.updateMatrix();
      if(colour)mesh.setColorAt(mesh.count,new T.Color(colour));
      mesh.setMatrixAt(mesh.count++,obj.matrix);
    };
  }
  const brass=batch(new T.CylinderGeometry(1,1,1,20),metal,600);
  const candle=batch(new T.CylinderGeometry(.92,1,1,12),cream,160);
  const fire=batch(new T.SphereGeometry(1,8,6),glow,800);
  const petals=batch(new T.SphereGeometry(1,6,4),flora,11000);
  function bouquet(x:number,y:number,z:number,size:number){
    for(let i=0;i<10;i++){
      const a=i*2.4, r=size*Math.sqrt(i/10);
      const px=x+Math.cos(a)*r,py=y+Math.sin(a)*r,pz=z+size*.55*(1-i/10);
      const colour=[0x94122e,0xf8d9ad,0xa61931,0xffedd8,0xce5551][Math.floor(rand()*5)];
      for(let j=0;j<5;j++){
        const b=j*1.257;
        petals(px+Math.cos(b)*size*.16,py+Math.sin(b)*size*.16,pz,size*.17,size*.25,size*.12,b,colour);
      }
      petals(px,py,pz-.08,size*.21,size*.45,size*.14,a,0x324127);
    }
  }
  for(let bay=0;bay<4;bay++){
    const z=4-bay*4.4;
    for(const side of [-1,1]){
      const x=side*2.72;
      brass(x,1.65,z,.085,3.3,.085);
      for(const y of [.12,.26,2.95,3.15])brass(x,y,z,.18,.13,.18);
      for(let j=0;j<5;j++)bouquet(x,3.3-j*.26,z,.24-j*.023);
    }
    const points:T.Vector3[]=[];
    for(let i=0;i<=80;i++){
      const a=Math.PI*i/80;
      const r=2.72+.12*Math.abs(Math.sin(8*a));
      const x=r*Math.cos(a),y=3.25+.55*r*Math.sin(a);
      points.push(new T.Vector3(x,y,z));
      if(i%5===0)bouquet(x,y+.12,z,.23);
      if(i%4===0){
        const length=.18+.44*rand();
        brass(x,y-length/2,z,.006,length,.006);
        fire(x,y-length,z,.022,.053,.022);
      }
    }
    scene.add(new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points),128,.055,10,false),metal));
  }
  for(let j=0;j<19;j++){
    const z=6-j*1.07;
    for(const side of [-1,1]){
      const x=side*1.82;
      bouquet(x,.22,z,.32);
      for(let i=0;i<3;i++){
        const cx=x+side*(i-.8)*.21,cz=z-.3-i*.075,h=.22+rand()*.7;
        brass(cx,h/2,cz,.027,h,.027);
        brass(cx,h,cz,.088,.04,.088);
        candle(cx,h+.13,cz,.053,.24,.053);
        fire(cx,h+.30,cz,.026,.068,.026);
        bulbs.push(new T.Vector3(cx,h+.3,cz));
      }
    }
  }
  const tex=document.createElement("canvas");tex.width=tex.height=64;
  const ctx=tex.getContext("2d")!, gradient=ctx.createRadialGradient(32,32,0,32,32,32);
  gradient.addColorStop(0,"#ffefd1");gradient.addColorStop(.18,"#ffad4677");gradient.addColorStop(1,"#fe650000");
  ctx.fillStyle=gradient;ctx.fillRect(0,0,64,64);
  const halo=new T.CanvasTexture(tex);
  const lights=new T.Points(new T.BufferGeometry().setFromPoints(bulbs),new T.PointsMaterial({
    map:halo,transparent:true,size:1.15,depthWrite:false,blending:T.AdditiveBlending
  }));
  scene.add(lights);
  let closed=false;
  function release(root:T.Object3D){
    root.traverse(node=>{
      if(node instanceof T.Mesh || node instanceof T.Points){
        node.geometry.dispose();
        for(const material of [node.material].flat())material.dispose();
        if(node instanceof T.InstancedMesh)node.dispose();
      }
    });
  }
  new GLTFLoader().load("/venue-decor.glb",({scene:arch})=>{
    if(closed){release(arch);return;}
    arch.scale.setScalar(.46);arch.position.set(0,0,-14);
    for(const x of [-.667,.667]){
      for(const dx of [-.39,.39])for(const z of [-14.52,-14.04]){
        brass(x+dx,.28,z,.042,.56,.042);
        brass(x+dx,.045,z,.065,.09,.065);
      }
    }
    scene.traverse(node => {
      if (node instanceof T.InstancedMesh && node.material === metal) {
        node.instanceMatrix.needsUpdate = true;
        node.computeBoundingSphere();
      }
    });
    scene.add(arch);
  },undefined,()=>{ /* The procedural canopy is independent of the stage model. */ });
  const dolly = new T.CatmullRomCurve3([
    new T.Vector3(-.38, 1.72, 9),
    new T.Vector3(.28, 1.58, 4.25),
    new T.Vector3(.18, 1.64, -1.9),
    new T.Vector3(-.24, 1.88, -6),
    new T.Vector3(0, 2.04, -9.4),
  ]);
  const eye = new T.Vector3();
  return {
    draw(t:number){
      const u=t*t*(3-2*t);
      dolly.getPointAt(u,eye);
      camera.position.copy(eye);
      camera.lookAt(-.20*Math.sin(u*Math.PI),2.05+.52*Math.sin(u*Math.PI),-15);
      lights.material.opacity=.85+.12*Math.sin(t*68);
      renderer.domElement.style.opacity=String(Math.min(1,t*6,(1-t)*9));
      renderer.render(scene,camera);
    },
    dispose(){
      closed=true;resize.disconnect();release(scene);halo.dispose();
      renderer.dispose();renderer.domElement.remove();
    }
  };
}
