import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

const $ = id => document.getElementById(id);
const socket = window.io();
let scene, camera, renderer, clock, localId = null, roomCode = null, role = "crewmate";
let players = new Map(), playerMeshes = new Map(), bodyMeshes = new Map();
let move = {x:0,z:0}, keys = {}, yaw = 0, lastSend = 0, localAlive = true;
let taskIndex = 0, taskCount = 0, tasksTotal = 0, noticeTimer = null;
let localMesh = null, stationMeshes = [], joystickActive = false, joystickOrigin = null;
const COLORS = [0x39c6ed,0xf34e61,0x65d58a,0xffc34e,0xb28aff,0xff8b4d,0xe9f0f5,0x5c75e8,0xe77cc0,0x9aa7b3,0x9de05c,0x9b6b4d];
const taskNames = ["Calibrate navigation","Repair communications","Align engine core","Stabilize shields","Upload data"];
const menu = $("menu-screen"), lobby = $("lobby-screen"), game = $("game-screen");
const show = el => el.classList.remove("hidden"), hide = el => el.classList.add("hidden");
function screen(which){[menu,lobby,game].forEach(hide);show(which);}
function setError(msg){$("menu-error").textContent=msg||"";}
function toast(msg){const n=$("notice");n.textContent=msg;n.classList.add("show");clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>n.classList.remove("show"),2600);}
function name(){return $("player-name").value.trim()||"Player";}
function connectStatus(){ $("connection").textContent=socket.connected?"CONNECTED":"RECONNECTING"; }
socket.on("connect",connectStatus);socket.on("disconnect",connectStatus);

$("create-btn").onclick=()=>{setError("");socket.emit("create-room",{name:name()},res=>{if(!res?.success)return setError("Could not create room.");localId=res.playerId;roomCode=res.code;showLobby();});};
$("join-btn").onclick=()=>{setError("");const code=$("room-code").value.trim().toUpperCase();if(code.length!==6)return setError("Enter a 6-character room code.");socket.emit("join-room",{name:name(),code},res=>{if(!res?.success)return setError(res?.message||"Could not join room.");localId=res.playerId;roomCode=res.code;showLobby();});};
$("room-code").addEventListener("input",e=>e.target.value=e.target.value.toUpperCase().replace(/[^A-Z2-9]/g,""));
function showLobby(){screen(lobby);$("lobby-code").textContent=roomCode;$("hud-code").textContent=roomCode;}
$("copy-code").onclick=async()=>{try{await navigator.clipboard.writeText(roomCode);$("copy-code").textContent="COPIED";setTimeout(()=>$("copy-code").textContent="COPY CODE",1400);}catch{toast("Room code: "+roomCode);}};
$("leave-btn").onclick=()=>{socket.disconnect();socket.connect();localId=null;roomCode=null;screen(menu);};
$("start-btn").onclick=()=>socket.emit("start-game");
$("return-btn").onclick=()=>socket.emit("return-lobby");

socket.on("room-update",data=>{
 roomCode=data.code;$("lobby-code").textContent=data.code;$("hud-code").textContent=data.code;
 $("player-count").textContent=`${data.players.length} / ${data.maxPlayers}`;
 $("start-btn").disabled=data.host!==localId||data.players.length<4||data.phase!=="lobby";
 $("lobby-hint").textContent=data.host===localId?(data.players.length<4?"Need at least 4 players to start.":"You are host. Start when everyone is ready."):"Waiting for the host to start the mission...";
 $("lobby-players").innerHTML="";
 data.players.forEach(p=>{const item=document.createElement("div");item.className="player-item"+(p.id===data.host?" host":"");const dot=document.createElement("span");dot.className="player-dot";dot.style.background=`#${COLORS[p.color%COLORS.length].toString(16).padStart(6,"0")}`;const label=document.createElement("span");label.textContent=p.name+(p.id===localId?" (YOU)":"");item.append(dot,label);$("lobby-players").append(item);});
 if(data.phase==="playing"||data.phase==="meeting"||data.phase==="ended"){
   if(lobby.classList.contains("hidden")===false && data.phase!=="lobby") screen(game);
   syncWorld(data);
 }
 if(data.phase==="lobby" && game.classList.contains("hidden")===false){hide(game);show(lobby);}
});
socket.on("game-started",data=>{
 role=data.role;localAlive=true;taskIndex=0;tasksTotal=data.tasksTotal;taskCount=0;
 $("role-banner").textContent="ROLE: "+role.toUpperCase();$("role-banner").classList.toggle("impostor",role==="impostor");
 $("task-hud").classList.toggle("hidden",role==="impostor");
 $("task-list").innerHTML=role==="crewmate"?taskNames.map((t,i)=>`<div>□ ${t}</div>`).join(""):"";
 $("task-progress").textContent=`0 / ${tasksTotal}`;$("task-progress-bar").style.width="0%";
 $("kill-btn").classList.toggle("hidden",role!=="impostor");$("mobile-kill").classList.toggle("hidden",role!=="impostor");
 screen(game);initWorld();toast(role==="impostor"?"You are an IMPOSTOR. Blend in.":"You are CREWMATE. Complete the ship tasks.");
});
socket.on("notice",d=>toast(d.message));
socket.on("task-progress",d=>{taskCount=d.done;tasksTotal=d.total;updateTaskProgress();});
socket.on("player-moved",d=>{const p=players.get(d.id);if(p){p.x=d.x;p.z=d.z;p.rotation=d.rotation;}});
socket.on("player-killed",d=>{
 const p=players.get(d.id);if(p)p.alive=false;
 if(d.id===localId){localAlive=false;toast("You were eliminated. You can still watch the match.");}
 createBody(d.body);updateActionButtons();
});
socket.on("meeting-started",d=>{
 $("meeting-description").textContent=`${d.caller} called a meeting. Discuss and vote.`;
 $("vote-list").innerHTML="";$("vote-status").textContent="Choose one player or skip.";
 [...players.values()].filter(p=>p.alive).forEach(p=>{
   if(p.id===localId)return;
   const b=document.createElement("button");b.className="vote-option";b.textContent=p.name;
   b.onclick=()=>castVote(p.id,b);$("vote-list").append(b);
 });
 $("skip-vote").disabled=!localAlive;
 $("skip-vote").onclick=()=>{socket.emit("cast-vote","skip");$("skip-vote").disabled=true;$("vote-status").textContent="Vote submitted.";};
 if(!localAlive){$("vote-status").textContent="You are eliminated and cannot vote.";}
 show($("meeting-overlay"));
});
function castVote(id,button){if(!localAlive)return;socket.emit("cast-vote",id);document.querySelectorAll(".vote-option").forEach(b=>b.disabled=true);button.classList.add("selected");$("skip-vote").disabled=true;$("vote-status").textContent="Vote submitted. Waiting for the crew...";}
socket.on("vote-update",d=>$("vote-status").textContent=`Votes submitted: ${d.count} / ${d.total}`);
socket.on("meeting-result",d=>{
 hide($("meeting-overlay"));
 toast(d.ejected?`${d.ejected} was ejected.`:d.tied?"Vote tied. No one was ejected.":"No one was ejected.");
});
socket.on("game-ended",d=>{
 hide($("meeting-overlay"));$("end-title").textContent=d.winner==="crew"?"CREW VICTORY":"IMPOSTOR VICTORY";
 $("end-title").classList.toggle("impostor-win",d.winner==="impostor");$("end-reason").textContent=d.reason;
 $("return-btn").classList.toggle("hidden",false);$("end-wait").textContent="Only the host can start a new lobby.";
 show($("end-overlay"));
});
function updateTaskProgress(){ $("task-progress").textContent=`${taskCount} / ${tasksTotal}`;$("task-progress-bar").style.width=`${tasksTotal?Math.min(100,taskCount/tasksTotal*100):0}%`; }

function initWorld(){
 if(renderer){renderer.dispose();$("three-root").innerHTML="";playerMeshes.clear();bodyMeshes.clear();}
 scene=new THREE.Scene();scene.background=new THREE.Color(0x07111d);scene.fog=new THREE.Fog(0x07111d,28,65);
 camera=new THREE.PerspectiveCamera(55,1,.1,120);camera.position.set(0,7,10);
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
 renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
 $("three-root").appendChild(renderer.domElement);clock=new THREE.Clock();
 scene.add(new THREE.HemisphereLight(0x9bcfff,0x17202d,2.0));
 const key=new THREE.DirectionalLight(0xffffff,2.4);key.position.set(-8,15,7);key.castShadow=true;key.shadow.mapSize.set(1024,1024);scene.add(key);
 buildShip();players.clear();
 addPlayer({id:localId,name:name(),x:0,z:0,rotation:0,color:0,alive:true});
 resize();window.addEventListener("resize",resize);renderer.setAnimationLoop(animate);
}
function material(color,roughness=.75,metalness=.05){return new THREE.MeshStandardMaterial({color,roughness,metalness});}
function box(w,h,d,x,y,z,mat,cast=true){const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);m.position.set(x,y,z);m.castShadow=cast;m.receiveShadow=true;scene.add(m);return m;}
function buildShip(){
 const floor=material(0x26394b,.9),wall=material(0x132638),trim=material(0x3c647d,.45,.5),glow=new THREE.MeshStandardMaterial({color:0x48d8ff,emissive:0x1686aa,emissiveIntensity:1.7});
 box(52,.5,52,0,-.5,0,floor,false);
 for(let i=-24;i<=24;i+=4){box(50,.025,.035,0,-.22,i,trim,false);box(.035,.025,50,i,-.22,0,trim,false);}
 box(52,6,.6,0,2.5,-25,wall);box(52,6,.6,0,2.5,25,wall);box(.6,6,50,-25,2.5,0,wall);box(.6,6,50,25,2.5,0,wall);
 for(let x=-20;x<=20;x+=10){box(.15,5.5,.15,x,2.5,-24.6,trim);box(.15,5.5,.15,x,2.5,24.6,trim);}
 for(let z=-20;z<=20;z+=10){box(.15,5.5,.15,-24.6,2.5,z,trim);box(.15,5.5,.15,24.6,2.5,z,trim);}
 // central command hub
 const hub=box(5,1.1,4,0,.25,0,material(0x263f55,.35,.55));hub.position.y=.1;
 const core=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,.18,32),glow);core.position.set(0,.85,0);scene.add(core);
 for(let i=0;i<8;i++){const a=i*Math.PI/4;const p=box(.25,1.2,.25,Math.cos(a)*3,.1,Math.sin(a)*3,trim);p.rotation.y=-a;}
 // workstations
 const positions=[[-12,-10],[12,-10],[-12,10],[12,10],[0,-18]];
 positions.forEach((pos,i)=>{
   const desk=box(3,1.2,2,pos[0],.1,pos[1],material(0x1b3347,.4,.3));
   const screen=box(1.5,.12,.9,pos[0],.85,pos[1]-.15,glow,false);screen.rotation.x=-.25;
   const ring=new THREE.Mesh(new THREE.TorusGeometry(1.1,.055,8,32),material(0x3f91b3,.3,.6));ring.rotation.x=Math.PI/2;ring.position.set(pos[0],.95,pos[1]);scene.add(ring);
   stationMeshes.push({x:pos[0],z:pos[1],id:"task-"+i,mesh:desk});
 });
 // ceiling lights
 for(let x=-18;x<=18;x+=9)for(let z=-18;z<=18;z+=9){const l=new THREE.PointLight(0x4acfff,1.1,9);l.position.set(x,4.3,z);scene.add(l);const panel=box(2.2,.08,.45,x,5.35,z,glow,false);}
 // star-like exterior viewport panels
 for(let z of [-24.6,24.6]){const win=box(7,2.2,.08,0,3.2,z,material(0x0b3450,.2,.4),false);win.material.emissive=new THREE.Color(0x07334c);win.material.emissiveIntensity=.8;}
}
function makeAstronaut(color){
 const g=new THREE.Group(),suit=material(COLORS[color%COLORS.length],.45,.12),dark=material(0x182b3d,.55,.2),visor=new THREE.MeshStandardMaterial({color:0x8eeaff,metalness:.65,roughness:.18,emissive:0x12394a,emissiveIntensity:.5});
 const body=new THREE.Mesh(new THREE.CapsuleGeometry(.48,.65,5,10),suit);body.position.y=1.0;body.castShadow=true;g.add(body);
 const pack=new THREE.Mesh(new THREE.BoxGeometry(.42,.65,.28),dark);pack.position.set(0,1.08,-.43);g.add(pack);
 const glass=new THREE.Mesh(new THREE.SphereGeometry(.38,16,12,0,Math.PI*2,0,Math.PI*.58),visor);glass.scale.set(1.08,.72,.48);glass.position.set(0,1.42,.31);g.add(glass);
 for(const side of [-1,1]){const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.15,.28,3,7),dark);leg.position.set(side*.23,.32,0);g.add(leg);}
 const shadow=new THREE.Mesh(new THREE.CircleGeometry(.62,20),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.28}));shadow.rotation.x=-Math.PI/2;shadow.position.y=.02;g.add(shadow);
 return g;
}
function addPlayer(p){players.set(p.id,p);if(scene&&!playerMeshes.has(p.id)){const mesh=makeAstronaut(p.color);mesh.position.set(p.x,0,p.z);scene.add(mesh);playerMeshes.set(p.id,mesh);if(p.id===localId)localMesh=mesh;}}
function syncWorld(data){
 for(const p of data.players){if(!players.has(p.id))addPlayer(p);else Object.assign(players.get(p.id),p);}
 for(const [id,p] of players){if(!data.players.some(q=>q.id===id)){players.delete(id);const m=playerMeshes.get(id);if(m)scene.remove(m);playerMeshes.delete(id);}}
 data.bodies?.forEach(createBody);
 updateActionButtons();
}
function createBody(body){
 if(!scene||bodyMeshes.has(body.id))return;
 const g=new THREE.Group();const suit=material(0x9aa8b5);const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.42,.45,4,8),suit);torso.rotation.z=Math.PI/2;torso.position.y=.35;g.add(torso);
 const visor=new THREE.Mesh(new THREE.SphereGeometry(.27,12,8),material(0x315a70,.25,.5));visor.position.set(.35,.42,.05);g.add(visor);
 g.position.set(body.x,0,body.z);g.rotation.y=.8;scene.add(g);bodyMeshes.set(body.id,g);
}
function resize(){if(!renderer||!camera)return;const w=$("three-root").clientWidth,h=$("three-root").clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);}
function nearestPlayer(max=2.7,opposite=true){
 let best=null,dist=max;
 for(const p of players.values()){if(p.id===localId||!p.alive)continue;if(opposite&&p.role==="impostor"&&role==="impostor")continue;const d=Math.hypot(p.x-localMesh.position.x,p.z-localMesh.position.z);if(d<dist){dist=d;best=p;}}
 return best;
}
function nearestBody(max=3.2){let best=null,dist=max;for(const [id,g] of bodyMeshes){const d=Math.hypot(g.position.x-localMesh.position.x,g.position.z-localMesh.position.z);if(d<dist){dist=d;best=id;}}return best;}
function updateActionButtons(){
 const target=nearestPlayer(2.7,true),body=nearestBody(3.2);
 $("kill-btn").classList.toggle("hidden",role!=="impostor"||!target||!localAlive);
 $("mobile-kill").classList.toggle("hidden",role!=="impostor"||!target||!localAlive);
 $("report-btn").classList.toggle("hidden",!body||!localAlive);
 $("mobile-report").classList.toggle("hidden",!body||!localAlive);
}
function interact(){
 if(!localAlive)return;
 let nearest=null,dist=3.2;for(const s of stationMeshes){const d=Math.hypot(s.x-localMesh.position.x,s.z-localMesh.position.z);if(d<dist){nearest=s;dist=d;}}
 if(nearest&&role==="crewmate"){socket.emit("complete-task",nearest.id);toast("Task submitted: "+taskNames[stationMeshes.indexOf(nearest)%taskNames.length]);return;}
 const body=nearestBody();if(body){socket.emit("report-body",body);return;}
 toast("Move closer to a glowing station to interact.");
}
function kill(){const target=nearestPlayer(2.7,true);if(target&&role==="impostor")socket.emit("kill-player",target.id);else toast("Move closer to a crewmate.");}
function report(){const body=nearestBody();if(body)socket.emit("report-body",body);}
function emergency(){socket.emit("emergency-meeting");}
$("interact-btn").onclick=interact;$("mobile-interact").onclick=interact;$("kill-btn").onclick=kill;$("mobile-kill").onclick=kill;$("report-btn").onclick=report;$("mobile-report").onclick=report;$("meeting-btn").onclick=emergency;
window.addEventListener("keydown",e=>{keys[e.key.toLowerCase()]=true;if(["arrowup","arrowdown","arrowleft","arrowright"," "].includes(e.key.toLowerCase()))e.preventDefault();if(e.repeat)return;if(e.key.toLowerCase()==="e")interact();if(e.key.toLowerCase()==="k")kill();if(e.key.toLowerCase()==="r")report();if(e.key.toLowerCase()==="v")emergency();});
window.addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
const joy=$("joystick"),knob=$("stick-knob");
function joyStart(e){joystickActive=true;joy.setPointerCapture(e.pointerId);joyMove(e);}
function joyMove(e){if(!joystickActive)return;const r=joy.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let dx=e.clientX-cx,dy=e.clientY-cy;const len=Math.hypot(dx,dy),max=37;if(len>max){dx=dx/len*max;dy=dy/len*max;}knob.style.transform=`translate(${dx}px,${dy}px)`;move.x=dx/max;move.z=dy/max;}
function joyEnd(){joystickActive=false;knob.style.transform="";move.x=0;move.z=0;}
joy.addEventListener("pointerdown",joyStart);joy.addEventListener("pointermove",joyMove);joy.addEventListener("pointerup",joyEnd);joy.addEventListener("pointercancel",joyEnd);
function animate(){
 if(!renderer||!scene)return;const dt=Math.min(clock.getDelta(),.05);
 if(localMesh&&localAlive&&$("meeting-overlay").classList.contains("hidden")){
  let dx=move.x,dz=move.z;
  if(keys.w||keys.arrowup)dz-=1;if(keys.s||keys.arrowdown)dz+=1;if(keys.a||keys.arrowleft)dx-=1;if(keys.d||keys.arrowright)dx+=1;
  const len=Math.hypot(dx,dz);if(len>1){dx/=len;dz/=len;}
  if(len>.05){const speed=5.2;localMesh.position.x=THREE.MathUtils.clamp(localMesh.position.x+dx*speed*dt,-23,23);localMesh.position.z=THREE.MathUtils.clamp(localMesh.position.z+dz*speed*dt,-23,23);yaw=Math.atan2(dx,dz);localMesh.rotation.y=yaw;}
  const now=performance.now();if(now-lastSend>55){socket.emit("player-move",{x:localMesh.position.x,z:localMesh.position.z,rotation:yaw});lastSend=now;}
  camera.position.lerp(new THREE.Vector3(localMesh.position.x,localMesh.position.y+6.4,localMesh.position.z+8.5),.08);
  camera.lookAt(localMesh.position.x,localMesh.position.y+.7,localMesh.position.z);
 }
 for(const [id,p] of players){const m=playerMeshes.get(id);if(!m)continue;if(id!==localId){m.position.x=THREE.MathUtils.lerp(m.position.x,p.x,.24);m.position.z=THREE.MathUtils.lerp(m.position.z,p.z,.24);m.rotation.y=p.rotation||0;}m.visible=p.alive!==false;}
 if(localMesh)localMesh.visible=localAlive;
 updateActionButtons();
 renderer.render(scene,camera);
}
