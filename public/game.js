"use strict";
const socket=io(),$=id=>document.getElementById(id);
let myId=null,myRole="crewmate",roomCode="",roomData=null,gameStarted=false,myTasks=[],completedTasks=new Set(),selectedAI=5;
let scene,camera,renderer,worldReady=false,lastMove=0,stick={x:0,y:0},keys={},lastFrame=0;
const players=new Map(),avatars=new Map(),taskPoints=[[-15,-13],[15,-13],[0,0],[-15,13],[15,13]];
const colors=[0xff4655,0x2589ff,0xffd43b,0x36d98b,0xa855f7,0xff8b35,0x20d9d2,0xf5f5f5,0xff65c5,0x9caaaf,0x8b5a2b,0x75e8ff,0x91dc42,0xffa1a1,0x7777ff];
function showScreen(id){document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));$(id)?.classList.add("active");}
let noticeTimer;function notify(m){const b=$("notification");if(!b)return;b.textContent=m;b.classList.add("show");clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>b.classList.remove("show"),2500);}
function setText(id,v){if($(id))$(id).textContent=v;}
function playerName(){return ($("playerNameInput")?.value||"").trim().slice(0,16)||"Explorer";}
function handleRoomResponse(r){if(!r?.success)return notify(r?.message||"Could not enter room.");myId=r.playerId;roomCode=r.code;setText("roomCodeDisplay",roomCode);showScreen("lobbyScreen");notify("Mission "+roomCode+" ready.");}
function createRoom(){if(!socket.connected)return notify("Connecting to server…");socket.emit("create-room",{name:playerName()},handleRoomResponse);}
function joinRoom(){const code=($("roomCodeInput")?.value||"").trim().toUpperCase();if(code.length!==6)return notify("Enter the 6-character room code.");if(!socket.connected)return notify("Connecting to server…");socket.emit("join-room",{name:playerName(),code},handleRoomResponse);}
function addAI(){if(roomCode)socket.emit("add-ai-players",{amount:selectedAI});}
function startGame(){if(roomCode)socket.emit("start-game");}
function leaveRoom(){socket.emit("leave-room");roomCode="";myId=null;gameStarted=false;showScreen("mainMenu");}
function updateLobby(d){roomData=d;roomCode=d.code||roomCode;setText("roomCodeDisplay",roomCode);setText("gameRoomCode","ROOM "+roomCode);const ps=d.players||[];setText("playerCount",ps.length+" / 15");const list=$("playerList");if(list){list.innerHTML="";ps.forEach((p,i)=>{const e=document.createElement("div");e.className="crew-row";const dot=document.createElement("i");dot.className="crew-dot";dot.style.background="#"+Number(p.color||colors[i]).toString(16).padStart(6,"0");const n=document.createElement("span");n.className="crew-name";n.textContent=p.name+(p.id===myId?" (YOU)":"");const tag=document.createElement("small");tag.textContent=p.id===d.host?"HOST":p.isBot?"AI":"PLAYER";e.append(dot,n,tag);list.append(e);});}const host=d.host===myId;if($("startGameBtn"))$("startGameBtn").disabled=!host||d.phase!=="lobby";if($("addAIButton"))$("addAIButton").disabled=!host||d.phase!=="lobby"||ps.length>=15;if(d.phase==="playing"&&gameStarted)showScreen("gameScreen");}
document.querySelectorAll("[data-amount]").forEach(b=>b.addEventListener("click",()=>{selectedAI=Number(b.dataset.amount);document.querySelectorAll("[data-amount]").forEach(x=>x.classList.toggle("selected",x===b));}));
$("createRoomBtn")?.addEventListener("click",createRoom);$("joinRoomBtn")?.addEventListener("click",joinRoom);$("addAIButton")?.addEventListener("click",addAI);$("startGameBtn")?.addEventListener("click",startGame);$("leaveRoomBtn")?.addEventListener("click",leaveRoom);
$("copyRoomCodeBtn")?.addEventListener("click",()=>{if(roomCode)navigator.clipboard?.writeText(roomCode).then(()=>notify("Code copied."),()=>notify(roomCode));});
$("interactButton")?.addEventListener("click",interact);$("reportButton")?.addEventListener("click",()=>socket.emit("report-body"));$("emergencyButton")?.addEventListener("click",()=>socket.emit("emergency-meeting"));$("skipVoteBtn")?.addEventListener("click",()=>socket.emit("cast-vote",{targetId:null}));$("returnLobbyBtn")?.addEventListener("click",()=>socket.emit("return-lobby"));
$("playerNameInput")?.addEventListener("keydown",e=>{if(e.key==="Enter")createRoom();});$("roomCodeInput")?.addEventListener("keydown",e=>{if(e.key==="Enter")joinRoom();});
function mat(color,rough=.72,metal=0){return new THREE.MeshStandardMaterial({color,roughness:rough,metalness:metal});}
function box(parent,x,y,z,w,h,d,material,bevel=false){const geo=bevel?new THREE.BoxGeometry(w,h,d,1,1,1):new THREE.BoxGeometry(w,h,d);const m=new THREE.Mesh(geo,material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function cylinder(parent,x,y,z,r1,r2,h,material,seg=24){const m=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,seg),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;}
function wall(parent,x,z,w,d,h=3.4){box(parent,x,h/2,z,w,h,d,mat(0x273b4a,.55,.48));box(parent,x,h-.28,z,w+.04,.12,d+.04,mat(0x607989,.4,.55));}
function makeRoom(parent,x,z,w,d,floorColor,trimColor,name){
 const floor=box(parent,x,.04,z,w,.12,d,mat(0x46545d,.82,.08));
 box(parent,x,.12,z,w+.18,.09,d+.18,mat(0x172633,.48,.38));
 // Coloured hazard stripe and metallic wall skirting, like a finished game level.
 box(parent,x,.19,z-d/2+.18,w-.25,.055,.09,mat(trimColor,.38,.22));
 box(parent,x,.19,z+d/2-.18,w-.25,.055,.09,mat(trimColor,.38,.22));
 // room floor grid inlays
 const line=mat(0x718a98,.65,.3);
 for(let xx=x-w/2+1;xx<x+w/2;xx+=2)box(parent,xx,.112,z,.025,.012,d-.25,line);
 for(let zz=z-d/2+1;zz<z+d/2;zz+=2)box(parent,x,.113,zz,w-.25,.012,.025,line);
 // partial perimeter walls leave an opening toward central corridors
 const gap=3.2,halfW=(w-gap)/2,halfD=(d-gap)/2;
 wall(parent,x-(gap/2+halfW/2),z-d/2,halfW,.22);
 wall(parent,x+(gap/2+halfW/2),z-d/2,halfW,.22);
 wall(parent,x-w/2,z-(gap/2+halfD/2),.22,halfD);
 wall(parent,x-w/2,z+(gap/2+halfD/2),.22,halfD);
 wall(parent,x+w/2,z-(gap/2+halfD/2),.22,halfD);
 wall(parent,x+w/2,z+(gap/2+halfD/2),.22,halfD);
 // illuminated nameplate
 const sign=box(parent,x,2.65,z-d/2+.28,Math.min(w*.7,7),.42,.12,mat(0x101d29,.35,.5));
 box(parent,x,2.65,z-d/2+.205,Math.min(w*.7,7)-.16,.25,.035,new THREE.MeshStandardMaterial({color:trimColor,emissive:trimColor,emissiveIntensity:.5,roughness:.4}));
 const glow=new THREE.PointLight(trimColor,1.4,8);glow.position.set(x,2.8,z-d/2+.6);parent.add(glow);
 return floor;
}
function consoleUnit(parent,x,z,color=0x31cde0,w=2.2){
 box(parent,x,.55,z,w,.85,.8,mat(0x263b4b,.4,.55));
 box(parent,x,1.02,z-.03,w*.86,.42,.62,mat(color,.32,.3));
 box(parent,x,1.25,z-.32,w*.75,.035,.025,mat(0xc9f7ff,.3,.2));
 for(let i=0;i<3;i++)cylinder(parent,x-w*.3+i*w*.3,1.29,z-.31,.045,.045,.035,mat(i===1?0xffc44e:0x70e9e0),12);
}
function tank(parent,x,z,color){cylinder(parent,x,1.2,z,.62,.62,2.1,mat(0x294858,.28,.35));cylinder(parent,x,1.2,z,.48,.48,1.72,mat(color,.22,.1));cylinder(parent,x,2.28,z,.66,.66,.14,mat(0x9bc4d1,.3,.6));cylinder(parent,x,.12,z,.66,.66,.14,mat(0x9bc4d1,.3,.6));const l=new THREE.PointLight(color,1.1,4);l.position.set(x,1.7,z);parent.add(l);}
function buildStation(){
 scene=new THREE.Scene();scene.background=new THREE.Color(0x050a12);scene.fog=new THREE.Fog(0x050a12,42,95);
 camera=new THREE.PerspectiveCamera(52,1,.1,150);
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
 const host=$("gameCanvasContainer");host.innerHTML="";host.append(renderer.domElement);
 scene.add(new THREE.HemisphereLight(0xb8dcff,0x18202b,2.1));
 const key=new THREE.DirectionalLight(0xe5f3ff,3);key.position.set(-12,28,10);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.camera.left=-30;key.shadow.camera.right=30;key.shadow.camera.top=25;key.shadow.camera.bottom=-25;scene.add(key);
 const station=new THREE.Group();scene.add(station);
 const hull=mat(0x1b2a36,.62,.65),floor=mat(0x344653,.68,.42),dark=mat(0x111d28,.55,.6),white=mat(0x9eb4c0,.35,.45);
 box(station,0,-.22,0,46,.4,38,hull);box(station,0,-.01,0,43,.12,35,floor);
 // Main corridors make every room accessible
 const corridor=mat(0x4c606b,.58,.5);
 [[0,0,10,38],[-15,0,12,3],[15,0,12,3],[0,-12,40,3],[0,12,40,3],[0,0,40,3]].forEach(([x,z,w,d])=>box(station,x,.08,z,w,.14,d,corridor));
 // Main room arrangement, each room opens toward the central cross corridors
 makeRoom(station,-15,-12,10,8,0x244e63,0x24cbe8,"NAVIGATION");
 makeRoom(station,0,-12,8,7,0x45314e,0xf16acb,"COMMUNICATIONS");
 makeRoom(station,15,-12,10,8,0x51402b,0xffa83c,"REACTOR");
 makeRoom(station,-15,12,10,8,0x204b43,0x45d7aa,"MEDICAL");
 makeRoom(station,0,12,8,7,0x4d452d,0xf2c95b,"STORAGE");
 makeRoom(station,15,12,10,8,0x3c345b,0xb28aff,"SECURITY");
 makeRoom(station,0,0,12,9,0x31515a,0x53e1d0,"CAFETERIA");
 // Hull walls, windows, reinforced corner supports
 wall(station,0,-18,46,.5,4.5);wall(station,0,18,46,.5,4.5);wall(station,-23,0,.5,36,4.5);wall(station,23,0,.5,36,4.5);
 for(let x=-20;x<=20;x+=4){box(station,x,3.2,-17.72,2.2,.65,.12,mat(0x163b50,.25,.5));box(station,x,3.2,17.72,2.2,.65,.12,mat(0x163b50,.25,.5));}
 // Cafeteria table and emergency button
 cylinder(station,0,.72,0,3.1,3.1,.28,mat(0x82939a,.35,.5),48);cylinder(station,0,.28,0,.42,.5,.8,dark);
 cylinder(station,0,1.05,0,.48,.48,.22,mat(0xd9e7e9,.25,.35));cylinder(station,0,1.2,0,.28,.28,.18,mat(0xe7474b,.22,.2));
 for(let i=0;i<8;i++){const a=i*Math.PI/4;const chair=box(station,Math.cos(a)*4,.62,Math.sin(a)*4,.9,1.1,.9,mat(0x3b5362,.42,.3));chair.rotation.y=-a;}
 // Navigation consoles
 consoleUnit(station,-18,-14,0x35d7ed,2.7);consoleUnit(station,-12,-14,0x35d7ed,2.7);
 // Communications server racks
 for(let i=0;i<3;i++){box(station,-2.4+i*2.4,.95,-14.4,1.65,1.9,.85,dark);for(let j=0;j<4;j++)box(station,-2.4+i*2.4,.35+j*.34,-13.94,1.15,.09,.035,mat(i===1?0xff75d3:0x47d9e8,.3,.2));}
 // Reactor coils and pipes
 for(const x of [13,17]){cylinder(station,x,1.15,-12,.85,.85,2.1,mat(0x263b4b,.32,.55));cylinder(station,x,1.2,-12,.57,.57,1.8,mat(0xff9d32,.2,.25));const l=new THREE.PointLight(0xff9b35,2.4,6);l.position.set(x,1.7,-12);scene.add(l);}
 for(let i=0;i<5;i++){const pipe=cylinder(station,19,2.4,-15+i*.9,.13,.13,5,mat(0x81949e,.32,.7));pipe.rotation.z=Math.PI/2;}
 // Medical glass pods
 for(const x of [-18,-15,-12])tank(station,x,12,0x36d9a5);
 // Storage cargo crates
 for(const [x,z] of [[-2.2,10],[2.2,10],[-2.2,14],[2.2,14]]){box(station,x,.9,z,1.7,1.8,1.7,mat(0x78633e,.8,.15));box(station,x,1.83,z,1.72,.12,1.72,mat(0xb99a59,.55,.25));box(station,x,.95,z,.06,1.7,1.74,mat(0x392f26));}
 // Security monitors and observation window
 for(let i=0;i<3;i++){box(station,12+i*2.3,1.8,14.8,1.8,1.25,.2,mat(0x111b2b,.3,.4));box(station,12+i*2.3,1.83,14.66,1.55,.94,.05,mat([0x247b87,0x4d5a9b,0x357d62][i],.25,.2));}
 // ceiling lights and floor safety strips
 for(let x=-18;x<=18;x+=6)for(let z=-15;z<=15;z+=6){box(station,x,3.25,z,1.2,.08,.35,mat(0xccecff,.22,.1));const l=new THREE.PointLight(0x9edcff,.35,8);l.position.set(x,3,z);station.add(l);}
 for(let z=-16;z<=16;z+=2)box(station,-22.68,.1,z,.08,.08,.55,mat(0xf3b64b,.4,.2));
 // Task terminals
 taskPoints.forEach((p,i)=>{const colors=[0x35d7ed,0xff9d35,0x4be0ce,0x45d7aa,0xb28aff];console.log;const marker=new THREE.Group();marker.position.set(p[0],.2,p[1]);station.add(marker);cylinder(marker,0,.12,0,.55,.55,.16,mat(0x152b37),32);cylinder(marker,0,.28,0,.38,.38,.12,mat(0xffd14d),32);const l=new THREE.PointLight(colors[i],.9,4);l.position.set(0,1,0);marker.add(l);});
 worldReady=true;resize3D();animate();
}
function createAvatar(p){
 const g=new THREE.Group();
 const suit=new THREE.MeshStandardMaterial({color:p.color||0x2589ff,roughness:.38,metalness:.04});
 const outline=new THREE.MeshBasicMaterial({color:0x10151d,side:THREE.BackSide});
 const glass=new THREE.MeshPhysicalMaterial({color:0x9eeaff,metalness:.32,roughness:.12,clearcoat:1,clearcoatRoughness:.05});
 // Smooth, rounded bean-shaped astronaut body.
 const profile=[
  new THREE.Vector2(0,.18),new THREE.Vector2(.34,.18),new THREE.Vector2(.48,.28),
  new THREE.Vector2(.53,.48),new THREE.Vector2(.54,.82),new THREE.Vector2(.55,1.15),
  new THREE.Vector2(.52,1.43),new THREE.Vector2(.43,1.65),new THREE.Vector2(.27,1.76),
  new THREE.Vector2(0,1.79)
 ];
 const bodyGeo=new THREE.LatheGeometry(profile,32);
 const shell=new THREE.Mesh(bodyGeo,outline);shell.scale.set(1.075,1.035,1.075);shell.position.y=.01;g.add(shell);
 const body=new THREE.Mesh(bodyGeo,suit);body.userData.suitPart=true;body.castShadow=true;body.receiveShadow=true;g.add(body);
 // Distinct little boots, partially tucked into the suit.
 for(const side of [-1,1]){
  const boot=new THREE.Mesh(new THREE.SphereGeometry(.25,20,14),suit);
  boot.scale.set(.9,.72,1.25);boot.position.set(side*.27,.2,.02);boot.userData.suitPart=true;boot.castShadow=true;g.add(boot);
  const bootEdge=new THREE.Mesh(boot.geometry,outline);bootEdge.scale.copy(boot.scale).multiplyScalar(1.07);bootEdge.position.copy(boot.position);g.add(bootEdge);
 }
 // Backpack with dark cartoon outline and rounded corners.
 const packGeo=new THREE.BoxGeometry(.48,.88,.48);
 const packEdge=new THREE.Mesh(packGeo,outline);packEdge.scale.set(1.12,1.08,1.12);packEdge.position.set(-.49,.96,-.03);g.add(packEdge);
 const pack=new THREE.Mesh(packGeo,suit);pack.position.copy(packEdge.position);pack.userData.suitPart=true;pack.castShadow=true;g.add(pack);
 // Thick dark visor rim with curved reflective glass.
 const visorGeo=new THREE.SphereGeometry(.43,32,20);
 const visorRim=new THREE.Mesh(visorGeo,new THREE.MeshStandardMaterial({color:0x101923,roughness:.32,metalness:.35}));
 visorRim.scale.set(1.12,.69,.39);visorRim.position.set(0,1.34,.43);g.add(visorRim);
 const visor=new THREE.Mesh(visorGeo,glass);visor.scale.set(1.04,.62,.37);visor.position.set(0,1.37,.47);visor.castShadow=true;g.add(visor);
 const shine=new THREE.Mesh(new THREE.SphereGeometry(.105,14,10),new THREE.MeshBasicMaterial({color:0xffffff}));
 shine.scale.set(1,.52,.25);shine.position.set(-.16,1.52,.78);g.add(shine);
 const groundShadow=new THREE.Mesh(new THREE.CircleGeometry(.78,28),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.38,depthWrite:false}));
 groundShadow.rotation.x=-Math.PI/2;groundShadow.position.y=.025;g.add(groundShadow);
 scene.add(g);avatars.set(p.id,g);return g;
}
function syncAvatar(p){
 if(!scene||!p?.id)return;
 let g=avatars.get(p.id)||createAvatar(p);
 g.position.set(p.x||0,0,p.z||0);
 g.rotation.y=-(p.rotation||0);
 g.visible=p.alive!==false;
 // Recolour every suit component, including the main shell, boots and backpack.
 g.traverse(o=>{
  if(!o.isMesh||!o.material)return;
  if(o.userData.suitPart&&o.material.color)o.material.color.setHex(p.color||0x2589ff);
 });
}
function resize3D(){if(!renderer||!camera)return;const host=$("gameCanvasContainer"),w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
function animate(t=0){if(!worldReady)return;requestAnimationFrame(animate);const dt=Math.min(.05,(t-lastFrame)/1000||.016);lastFrame=t;const me=players.get(myId);if(me){const target=new THREE.Vector3(me.x,0,me.z);const desired=new THREE.Vector3(me.x+Math.sin(me.rotation||0)*7,5.4,me.z-Math.cos(me.rotation||0)*8);camera.position.lerp(desired,1-Math.pow(.001,dt));camera.lookAt(target.x,target.y+1.05,target.z);}else{camera.position.lerp(new THREE.Vector3(0,24,29),.04);camera.lookAt(0,0,0);}renderer.render(scene,camera);}
window.addEventListener("resize",resize3D);
if(window.ResizeObserver){const gameResizeObserver=new ResizeObserver(()=>resize3D());const gameHost=$("gameCanvasContainer");if(gameHost)gameResizeObserver.observe(gameHost);}
async function enterLandscape(){
 const target=$("gameScreen");
 try{if(target&&!document.fullscreenElement)await target.requestFullscreen?.();}
 catch(e){}
 try{if(screen.orientation?.lock)await screen.orientation.lock("landscape");}
 catch(e){notify("Please rotate your phone sideways to play.");}
 resize3D();
}
$("landscapeButton")?.addEventListener("click",enterLandscape);
function initWorld(){if(worldReady){resize3D();return;}if(!window.THREE)return notify("3D engine is loading. Please try again.");buildStation();}
function updatePlayer(p){if(p?.id){players.set(p.id,{...players.get(p.id),...p});if(worldReady)syncAvatar(players.get(p.id));}}
function syncPlayers(ps){players.clear();(ps||[]).forEach(updatePlayer);}
function showTasks(ts){myTasks=Array.isArray(ts)?ts:[];completedTasks.clear();const list=$("taskList");if(!list)return;list.innerHTML="";myTasks.forEach(t=>{const row=document.createElement("div");row.className="task-line";row.textContent="○ "+t.name;list.append(row);});progress();}
function progress(done,total){const d=Number.isFinite(done)?done:completedTasks.size,t=Number.isFinite(total)&&total>0?total:Math.max(1,myTasks.length);if($("taskProgress"))$("taskProgress").style.width=Math.min(100,d/t*100)+"%";setText("taskCount",d+" / "+t+" COMPLETE");}
function interact(){if(!gameStarted)return;if(myRole==="impostor")return killNearby();const me=players.get(myId);if(!me)return;let best=-1,dist=99;taskPoints.forEach((p,i)=>{const d=Math.hypot(me.x-p[0],me.z-p[1]);if(d<dist){dist=d;best=i;}});if(best<0||dist>4.5)return notify("Move closer to a yellow task station.");if(completedTasks.has(best))return notify("Task already completed.");if(myTasks[best])socket.emit("complete-task",{taskId:myTasks[best].id});}
function killNearby(){const me=players.get(myId);if(!me)return;let target=null,dist=3.5;players.forEach(p=>{const d=Math.hypot(me.x-p.x,me.z-p.z);if(p.id!==myId&&p.alive!==false&&d<dist){dist=d;target=p.id;}});if(target)socket.emit("kill-player",{targetId:target});else notify("No player nearby.");}
function renderVotes(){const box=$("votingPlayers");if(!box)return;box.innerHTML="";(roomData?.players||[]).filter(p=>p.alive&&p.id!==myId).forEach(p=>{const b=document.createElement("button");b.className="vote-player";b.textContent=p.name+(p.isBot?" · AI":"");b.onclick=()=>{socket.emit("cast-vote",{targetId:p.id});box.querySelectorAll("button").forEach(x=>x.disabled=true);notify("Vote submitted.");};box.append(b);});}
function beginMeeting(d){gameStarted=false;showScreen("meetingScreen");setText("meetingCaller",d.caller||"Emergency meeting");setText("meetingTimer","Voting is open");renderVotes();}
function endGame(d){gameStarted=false;showScreen("endScreen");setText("endIcon",d.winner==="impostor"?"☠":"🚀");setText("endTitle",d.winner==="impostor"?"IMPOSTORS WIN":"CREWMATES WIN");setText("endReason",d.reason||"Mission ended.");}
socket.on("connect",()=>notify("Connected to SPACE MYSTERY."));socket.on("disconnect",()=>notify("Connection lost. Reconnecting…"));socket.on("notice",d=>notify(d?.message||String(d)));
socket.on("room-update",d=>{updateLobby(d);if(d.players)syncPlayers(d.players);if(d.phase==="lobby")showScreen("lobbyScreen");if(d.phase==="playing"&&gameStarted)showScreen("gameScreen");});
socket.on("game-started",d=>{gameStarted=true;myRole=d.role||"crewmate";setText("roleDisplay",myRole.toUpperCase());showTasks(d.tasks||[]);showScreen("gameScreen");initWorld();resize3D();if(roomData?.players)syncPlayers(roomData.players);notify("3D mission started. Explore the station.");});
socket.on("player-moved",d=>{const p=d?.player||d;if(p?.id&&p.id!==myId)updatePlayer(p);});socket.on("bots-moved",d=>(d?.players||[]).forEach(updatePlayer));
socket.on("player-killed",d=>{const p=players.get(d.targetId);if(p)p.alive=false;if(d.targetId===myId){gameStarted=false;notify("You are out. You can spectate.");}else notify("A crew member was eliminated.");});
socket.on("task-progress",d=>progress(d.done,d.total));socket.on("meeting-started",beginMeeting);socket.on("vote-update",d=>setText("meetingTimer","Votes received: "+d.votes));
socket.on("meeting-result",d=>{notify(d.tied?"Vote tied.":d.ejected?d.ejected+" was ejected.":"No one was ejected.");setTimeout(()=>{if(roomData?.phase==="playing"){gameStarted=true;showScreen("gameScreen");}},1400);});
socket.on("game-ended",endGame);socket.on("game-error",notify);socket.on("system-message",notify);
socket.on("task-completed",d=>{const i=myTasks.findIndex(t=>t.id===d.taskId);if(i>=0){completedTasks.add(i);const row=$("taskList")?.children[i];if(row)row.textContent="✓ "+myTasks[i].name;}progress();notify("Task completed.");});
window.addEventListener("keydown",e=>{keys[e.key.toLowerCase()]=true;if(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"," "].includes(e.key.toLowerCase()))e.preventDefault();});window.addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
function movement(){if(!gameStarted||!myId)return;let x=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0)+stick.x,y=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0)+stick.y;const len=Math.hypot(x,y);if(len>1){x/=len;y/=len;}if(Math.abs(x)+Math.abs(y)<.02)return;const p=players.get(myId)||{id:myId,x:0,z:0};p.x=Math.max(-21,Math.min(21,(p.x||0)+x*.12));p.z=Math.max(-17,Math.min(17,(p.z||0)+y*.12));p.rotation=Math.atan2(x,y);players.set(myId,p);if(worldReady)syncAvatar(p);if(Date.now()-lastMove>65){lastMove=Date.now();socket.emit("player-move",{x:p.x,z:p.z,rotation:p.rotation});}}
setInterval(movement,16);const area=$("joystickArea"),knob=$("joystickKnob");function joystick(e){const r=area.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2,max=r.width*.32,len=Math.hypot(dx,dy),k=len>max?max/len:1,xx=dx*k,yy=dy*k;knob.style.transform="translate("+xx+"px,"+yy+"px)";stick.x=xx/max;stick.y=yy/max;}
let pointer=null;area?.addEventListener("pointerdown",e=>{pointer=e.pointerId;area.setPointerCapture(e.pointerId);joystick(e);});area?.addEventListener("pointermove",e=>{if(e.pointerId===pointer)joystick(e);});function reset(){pointer=null;stick={x:0,y:0};if(knob)knob.style.transform="translate(0,0)";}area?.addEventListener("pointerup",reset);area?.addEventListener("pointercancel",reset);
showScreen("mainMenu");