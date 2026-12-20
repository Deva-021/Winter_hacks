"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { SeatingPlan, VenueTable } from "@/lib/types";

export default function VenueModel({tables,onSelect,plan,selected,onMove,onGuest}: {onMove?:(id:string,x:number,y:number)=>void; onGuest?:(guest:string)=>void; selected?:string; tables: VenueTable[]; plan?: SeatingPlan | null; onSelect?: (id:string)=>void}) {
  const [editing,setEditing] = useState(Boolean(onMove));
  const [view,setView] = useState("overview");
  const preset = useRef("overview");
  const actions = useRef({onMove,onGuest,editing});
  actions.current = {onMove,onGuest,editing};
  const select = useRef(onSelect);
  select.current = onSelect;
  const focus = useRef<(id?:string)=>void>(()=>{});
  const host = useRef<HTMLDivElement>(null);
  const [error,setError] = useState(false);
  const cameraAction = useRef<(view: string) => void>(() => {});
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({antialias:true}); }
    catch { setError(true); return; }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080f10);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const camera = new THREE.PerspectiveCamera(38,1,.1,2000);
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.maxPolarAngle = Math.PI*.47;
    const width = Math.max(100,...tables.map(t=>t.x/20+8));
    const depth = Math.max(80,...tables.map(t=>t.y/20+8));
    const span = Math.max(width,depth);
    camera.position.set(width*.5,span*.74,depth*.5+span*.82);
    controls.target.set(width/2,0,depth/2);
    controls.update();
    cameraAction.current = (view: string) => {
      const aspect = el.clientWidth / Math.max(el.clientHeight,1);
      const distance = Math.max(depth*1.64,width*1.57/aspect+depth*.39);
      controls.target.set(width/2, 0, view === "stage" ? 3 : depth/2);
      if (view === "top") camera.position.set(width/2, Math.max(depth,width/aspect)*1.7, depth/2 + .01);
      else if (view === "stage") camera.position.set(width/2, span*.28, depth*.45);
      else if (view === "warm") camera.position.set(width*.85, span*.65, depth*.8);
      else camera.position.set(width*.5, distance*.69, depth*.5+distance*.73);
      controls.update();
    };
    const box = new THREE.BoxGeometry(1,1,1);
    const round = new THREE.CylinderGeometry(.5,.5,1,28);
    const materials = new Map<number,THREE.MeshStandardMaterial>();
    function piece(geometry:THREE.BufferGeometry,color:number,x:number,y:number,z:number,w:number,h:number,d:number) {
      if (!materials.has(color)) materials.set(color,new THREE.MeshStandardMaterial({color,roughness:.8}));
      const mesh = new THREE.Mesh(geometry,materials.get(color));
      mesh.position.set(x,y,z); mesh.scale.set(w,h,d); scene.add(mesh);
      return mesh;
    }
    const floor = piece(box,0xd5c3a9,width/2,-.55,depth/2,width,1,depth);
    floor.receiveShadow = true;
    for(const inset of [1.2,1.8]){
      for(const x of [inset,width-inset]) piece(box,0x88562c,x,-.03,depth/2,.13,.03,depth-inset*2);
      for(const z of [inset,depth-inset]) piece(box,0x88562c,width/2,-.03,z,width-inset*2,.03,.13);
    }
    for(let i=1;i<16;i++) piece(box,0xc5b499,width/2,-.04,depth*i/16,width,.015,.035);
    const pane = new THREE.MeshStandardMaterial({color:0x153450,emissive:0x154679});
    materials.set(0x244765,pane);
    const lamp = new THREE.MeshStandardMaterial({color:0xffd991,emissive:0xffbd52,emissiveIntensity:3});
    materials.set(0xffda91,lamp);
    const haloCanvas = document.createElement("canvas");
    haloCanvas.width=haloCanvas.height=128;
    const ctx = haloCanvas.getContext("2d")!;
    const gradient = ctx.createRadialGradient(64,64,0,64,64,64);
    gradient.addColorStop(0,"#ffe8ad");
    gradient.addColorStop(.25,"#ffae4866");
    gradient.addColorStop(1,"#ff9f3200");
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,128,128);
    const glowMap=new THREE.CanvasTexture(haloCanvas);
    const glowMaterial=new THREE.SpriteMaterial({map:glowMap,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
    function glow(x:number,y:number,z:number,size:number){
      const sprite=new THREE.Sprite(glowMaterial);
      sprite.position.set(x,y,z);
      sprite.scale.set(size,size,1);
      scene.add(sprite);
    }
    for(let i=0;i<8;i++){
      const z=(i+.5)*depth/8;
      piece(round,0x8e562c,width-3,3,z,.18,6,.18);
      piece(round,0xffda91,width-3,6,z,1.4,.5,1.4);
      glow(width-3,6,z,8);
    }
    for(let i=0;i<22;i++){
      const x=width/2-9+i*.85;
      piece(round,0x62172b,x,6,1,.98,12,.8);
      piece(round,0xffda91,x,12,1,.25,.25,.25);
    }
    const stageLight = new THREE.PointLight(0xffb863,520,32);
    stageLight.position.set(width/2,8,8);
    scene.add(stageLight);
    glow(width/2,5,4,12);
    const winterLight = new THREE.PointLight(0x69c6ff,700,36);
    winterLight.position.set(4,7,depth/2);
    scene.add(winterLight);
    piece(box,0x9b784e,width/2,.9,1,width*.22,1.8,4);
    piece(box,0x192630,width/2,8,-.8,width,16,1);
    piece(box,0x741e37,width/2,6,.1,18,12,.6);
    for(let i=0;i<12;i++){
      const x=width*(i+.5)/12;
      if(Math.abs(x-width/2)<10) continue;
      piece(box,0xb1884c,x,8,0,5.7,11,.2);
      piece(box,0x244765,x,8,.2,5.4,10.7,.2);
      piece(box,0x997443,x,8,.4,.12,10.7,.12);
      for(const y of [5,8,11]) piece(box,0x997443,x,y,.4,5.5,.09,.12);
      for(let j=0;j<6;j++) piece(round,0xffda91,x+Math.cos(i*21+j*14)*2,3+((j*17+i*21)%29)/3,.45,.085,.085,.085);
    }
    const glass = new THREE.MeshPhysicalMaterial({color:0x9abad0,transparent:true,opacity:.23,roughness:.15,metalness:.2});
    for(let i=0;i<=10;i++){
      const z=depth*i/10;
      piece(box,0x4e3930,.5,7,z,.45,14,.45);
      piece(box,0x4e3930,width-.5,7,z,.45,14,.45);
      if(i===10) continue;
      for(const x of [.5,width-.5]){
        const panel = new THREE.Mesh(box,glass);
        panel.position.set(x,6,z+depth/20);panel.scale.set(.12,12,depth/10-.5);scene.add(panel);
      }
    }
    const brassHoop=new THREE.TorusGeometry(2.4,.12,8,40);
    const brass=new THREE.MeshStandardMaterial({color:0xc59842,metalness:.6,roughness:.3});
    materials.set(0xc59842,brass);
    for(const z of [depth*.22,depth*.5,depth*.78]){
      piece(round,0xb27a31,width/2,11,z,.25,3,.25);
      for(let i=0;i<16;i++){
        const a=i*Math.PI/8;
        piece(round,0xffda91,width/2+2.4*Math.cos(a),9.5,z+2.4*Math.sin(a),.24,.9,.24);
      }
      const hoop=new THREE.Mesh(brassHoop,brass);
      hoop.position.set(width/2,9.1,z);
      hoop.rotation.x=Math.PI/2;
      scene.add(hoop);
      glow(width/2,9.5,z,5);
      const light = new THREE.PointLight(0xffbd69,220,60);
      light.position.set(width/2,8.8,z);scene.add(light);
    }
    const chairGeo = new THREE.BoxGeometry(1,1,1);
    const chairMaterial = new THREE.MeshStandardMaterial();
    const occupancy = new Map<string,number>();
    for(const id of Object.values(plan?.assignments ?? {})) occupancy.set(id,(occupancy.get(id) ?? 0)+1);
    const occupied = new THREE.Color(0x376650), empty = new THREE.Color(0xb9854f);
    const chairs = new THREE.InstancedMesh(chairGeo,chairMaterial,tables.reduce((n,t)=>n+t.capacity,0));
    const marker = new THREE.Object3D(); let index=0;
    const headGeo = new THREE.SphereGeometry(.32,10,8);
    const heads = new THREE.InstancedMesh(headGeo,chairMaterial,chairs.count);
    const bodies = new THREE.InstancedMesh(round,chairMaterial,chairs.count);
    const plates = new THREE.InstancedMesh(round,chairMaterial,chairs.count*2);
    const flowers = new THREE.InstancedMesh(headGeo,chairMaterial,tables.length*10);
    const bloom = [0xa4263a,0xf3ae75,0x852139,0xffdcc4,0x45623e].map(c=>new THREE.Color(c));
    let petal=0;
    const gold=new THREE.Color(0xc69846), porcelain=new THREE.Color(0xfff7e7);
    scene.add(plates,flowers);
    const guests = new Map<string,string[]>();
    for(const [id,tid] of Object.entries(plan?.assignments ?? {})){
      if(!guests.has(tid)) guests.set(tid,[]);
      guests.get(tid)!.push(id);
    }
    const people:{guest:string; table:string}[]=[];
    const accessGeo=new THREE.RingGeometry(3.64,3.78,48);
    const accessMat=new THREE.MeshBasicMaterial({color:0x157967,side:THREE.DoubleSide});
    let seated = 0;
    const outfits = [0x692640,0x12624f,0xc27832,0x28517b,0xad4854].map(c=>new THREE.Color(c));
    const targets: THREE.Mesh[] = [];
    tables.forEach(t=>{
      const x=t.x/20,z=t.y/20;
      const w=t.shape==="rect"?6:4.6;
      const top = piece(t.shape==="rect"?box:round,t.zone==="warm"?0xffdda2:t.zone==="draught"?0xd7e5eb:0xfaf2df,x,1.6,z,w,.38,4.6);
      if(t.wheelchairAccessible){
        const rim = new THREE.Mesh(accessGeo,accessMat);
        rim.rotation.x=-Math.PI/2;
        rim.position.set(x,.02,z);
        scene.add(rim);
      }
      top.castShadow=true;
      top.userData.tableId = t.tableId; targets.push(top);
      piece(round,0x846243,x,.75,z,1.5,1.5,1.5);
      piece(round,0x98632d,x,2.18,z,.52,.82,.52);
      for(let j=0;j<10;j++){
        const a=j*2.4;
        marker.position.set(x+.41*Math.cos(a),2.46+j*.047,z+.41*Math.sin(a));
        marker.scale.setScalar(.8);
        marker.updateMatrix();
        flowers.setMatrixAt(petal,marker.matrix);
        flowers.setColorAt(petal++,bloom[j%5]);
      }
      for(let i=0;i<t.capacity;i++){
        const angle=i*2*Math.PI/t.capacity;
        marker.position.set(x+Math.cos(angle)*(w/2-.59),1.82,z+Math.sin(angle)*1.71);
        marker.scale.set(.77,.045,.77);
        marker.updateMatrix();
        plates.setMatrixAt(index*2,marker.matrix);
        plates.setColorAt(index*2,gold);
        marker.position.y+=.035;
        marker.scale.set(.66,.04,.66);
        marker.updateMatrix();
        plates.setMatrixAt(index*2+1,marker.matrix);
        plates.setColorAt(index*2+1,porcelain);
        marker.position.set(x+Math.cos(angle)*(w/2+.65),.7,z+Math.sin(angle)*3);
        marker.rotation.y=-angle;marker.scale.set(.75,1.4,.75);marker.updateMatrix();
        chairs.setColorAt(index,i<(occupancy.get(t.tableId) ?? 0)?occupied:empty);
        chairs.setMatrixAt(index++,marker.matrix);
        if(i<(occupancy.get(t.tableId) ?? 0)){
          marker.position.y=1.75;
          marker.scale.set(.94,1.15,.74);
          marker.updateMatrix();
          bodies.setMatrixAt(seated,marker.matrix);
          bodies.setColorAt(seated,outfits[seated%outfits.length]);
          marker.position.y=2.54;
          marker.scale.setScalar(1);
          marker.updateMatrix();
          heads.setMatrixAt(seated,marker.matrix);
          heads.setColorAt(seated,new THREE.Color(0xac704e));
          people.push({guest:guests.get(t.tableId)![i],table:t.tableId});
          seated++;
        }
      }
    });
    heads.count=bodies.count=seated;
    heads.castShadow=bodies.castShadow=chairs.castShadow=true;
    scene.add(heads,bodies,chairs,new THREE.HemisphereLight(0xfff7e8,0xb2a089,1.15));
    const sun=new THREE.DirectionalLight(0xffe9c1,2.6);sun.position.set(width/2-45,85,depth/2-45);
    sun.target.position.set(width/2,0,depth/2);
    sun.castShadow=true;
    Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,far:span*4});
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(2048,2048);
    sun.shadow.bias=-.0003;
    scene.add(sun,sun.target);
    const draw=()=>renderer.render(scene,camera);
    const ringGeo = new THREE.RingGeometry(3.9,4.25,64);
    const ringMat = new THREE.MeshBasicMaterial({color:0x00e7bf,side:THREE.DoubleSide});
    const ring = new THREE.Mesh(ringGeo,ringMat);
    ring.rotation.x = -Math.PI/2;
    ring.visible = false;
    scene.add(ring);
    focus.current = id=>{
      const table = tables.find(t=>t.tableId===id);
      ring.visible = !!table;
      if(table){
        const x=table.x/20, z=table.y/20;
        ring.position.set(x,.05,z);
        camera.position.set(x+5,14,z+12);
        controls.target.set(x,1,z);
        controls.update();
              setView("table");
      } else {
        setView(preset.current);
        cameraAction.current(preset.current);
      }
      draw();
    };
    const arch: THREE.Mesh[] = [];
    for(let i=0;i<=32;i++){
      const angle=i*Math.PI/32;
      const x=width/2+Math.cos(angle)*6;
      const y=6+Math.sin(angle)*3.6;
      arch.push(piece(round,0x947242,x,y,3,.67,.75,.65));
      arch.push(piece(round,i%3?0xb74256:0xe59e80,x,y+.28,3.2,.35,.45,.4));
    }
    for(const x of [width/2-6,width/2+6]) arch.push(piece(round,0xa48145,x,3,3,.35,6,.35));
    let active = true;
    let decor: THREE.Group | undefined;
    new GLTFLoader().load("/venue-decor.glb", ({scene: asset}) => {
      decor = asset;
      if (!active) { disposeDecor(); return; }
      asset.position.set(width/2,0,3);
      asset.scale.setScalar(1.15);
      arch.forEach(mesh=>scene.remove(mesh));
      scene.add(asset);
      draw();
    },undefined,()=>{});
    function disposeDecor() {
      decor?.traverse(node=>{
        if(node instanceof THREE.Mesh){node.geometry.dispose(); (node.material as THREE.Material).dispose();}
      });
    }
    const ray = new THREE.Raycaster();
    const ground = new THREE.Plane(new THREE.Vector3(0,1,0),0);
    let startX=0,startY=0;
    let moving:string | undefined;
    function aim(e:PointerEvent){
      const b=el!.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2),camera);
    }
    function down(e:PointerEvent){
      startX=e.clientX;
      startY=e.clientY;
      if(!actions.current.editing) return;
      aim(e);
      moving=ray.intersectObjects(targets)[0]?.object.userData.tableId;
      if(moving){
        controls.enabled=false;
        el!.setPointerCapture(e.pointerId);
      }
    }
    function drag(e:PointerEvent){
      if(!moving) return;
      aim(e);
      const point=ray.ray.intersectPlane(ground,new THREE.Vector3());
      if(!point) return;
      ring.position.set(THREE.MathUtils.clamp(point.x,4,width-4),.05,THREE.MathUtils.clamp(point.z,4,depth-4));
      ring.visible=true;
      draw();
    }
    function cancel(){
      controls.enabled=true;
      moving=undefined;
      ring.visible=false;
      draw();
    }
    function up(e:PointerEvent){
      const moved=Math.hypot(e.clientX-startX,e.clientY-startY)>5;
      if(moving){
        const id=moving;
        if(moved){
          drag(e);
          actions.current.onMove?.(id,Math.round(ring.position.x*20),Math.round(ring.position.z*20));
        }
        cancel();
        select.current?.(id);
        return;
      }
      if(moved) return;
      aim(e);
      const hit=ray.intersectObjects([...targets,heads,bodies])[0];
      if(!hit) return;
      if(hit.instanceId!==undefined){
        const person=people[hit.instanceId];
        select.current?.(person.table);
        actions.current.onGuest?.(person.guest);
      } else select.current?.(hit.object.userData.tableId);
    }
    el.addEventListener("pointerdown",down,true);
    el.addEventListener("pointermove",drag);
    el.addEventListener("pointercancel",cancel);
    el.addEventListener("pointerup",up);
    controls.addEventListener("change",draw);
    const resize=new ResizeObserver(()=>{const w=el.clientWidth,h=el.clientHeight;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();draw();});
    resize.observe(el);
    return ()=>{active=false;focus.current=()=>{};ringGeo.dispose();ringMat.dispose();disposeDecor();el.removeEventListener("pointerdown",down,true);el.removeEventListener("pointermove",drag);el.removeEventListener("pointercancel",cancel);brassHoop.dispose();plates.dispose();flowers.dispose();sun.shadow.dispose();accessGeo.dispose();accessMat.dispose();glowMaterial.dispose();glowMap.dispose();el.removeEventListener("pointerup",up);resize.disconnect();controls.dispose();glass.dispose();box.dispose();round.dispose();heads.dispose();bodies.dispose();headGeo.dispose();chairs.dispose();chairGeo.dispose();chairMaterial.dispose();materials.forEach(m=>m.dispose());renderer.dispose();renderer.domElement.remove();};
  },[tables,plan]);
  useEffect(()=>focus.current(selected),[selected,tables,plan]);
  return <div className="relative rounded-xl overflow-hidden bg-sand">
    <div ref={host} className="h-[min(62vh,640px)] min-h-[380px]" aria-label="Three-dimensional venue model">{error && <p className="p-4">3D rendering is unavailable on this device. Choose Floor plan to continue.</p>}</div>
    {!error && <><div className="absolute top-3 left-3 flex flex-wrap gap-1 rounded-xl bg-black/75 text-white p-1">
      {[["overview","Overview"],["stage","Stage"],["warm","Warm side"],["top","Top view"]].map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>{preset.current=id;setView(id);cameraAction.current(id)}} className="px-3 py-1.5 rounded-lg text-xs hover:bg-white/20 aria-pressed:bg-gold">{label}</button>)}
    </div><div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2 items-center text-xs text-white">
      {onMove && <button className="rounded-lg bg-forest px-3 py-2" aria-pressed={editing} onClick={()=>setEditing(!editing)}>{editing?"Finish moving":"Move tables"}</button>}
      <span className="rounded-lg bg-black/75 px-3 py-2">{editing?"Drag a tabletop, then save":"Drag to orbit / Scroll to zoom"}</span>
      <span className="rounded-lg bg-black/75 px-3 py-2">Gold: warm &nbsp; Blue: draught &nbsp; Teal ring: accessible</span>
    </div></>}
  </div>;
}
