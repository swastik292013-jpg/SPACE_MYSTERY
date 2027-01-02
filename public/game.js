"use strict";

const socket = io();
const $ = id => document.getElementById(id);
let myId=null, myRole="crewmate", roomCode="", roomData=null, gameStarted=false;
let myTasks=[], completedTasks=new Set(), selectedAI=4;
let scene,camera,renderer,worldReady=false,animationId=null;
const playerObjects=new Map(), taskObjects=[];
const keys={}, move={x:0,z:0};
let lastMoveSent=0, joystickPointer=null;
const taskPositions=[[-15,-13],[15,-13],[-15,13],[15,13],[0,0]];
const palette=[0xff4655,0x2589ff,0xffd43b,0x36d98b,0xa855f7,0xff8b35,0x20d9d2,0xf5f5f5,0xff65c5,0x9caaaf,0x8b5a2b,0x75e8ff,0x91dc42,0xffa1a1,0x7777ff];

function showScreen(id){document.querySelectorAll(".screen").forEach(s=>s.classList.remove("active"));$(id)?.classList.add("active");}
let noticeTimer;
function notify(message){const box=$("notification");if(!box)return;box.textContent=message;box.classList.add("show");clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>box.classList.remove("show"),2600);}
function setText(id,value){if($(id))$(id).textContent=value;}
function playerName(){return ($("playerNameInput")?.value||"").trim().slice(0,16)||"Explorer";}
function createRoom(){if(!socket.connected)return notify("Connecting to game server…");socket.emit("create-room",{name:playerName()},res=>handleRoomResponse(res));}
function joinRoom(){const code=($("roomCodeInput")?.value||"").trim().toUpperCase();if(code.length!==6)return notify("Enter the 6-character room code.");if(!socket.connected)return notify("Connecting to game server…");socket.emit("join-room",{name:playerName(),code},res=>handleRoomResponse(res));}
function handleRoomResponse(res){if(!res?.success)return notify(res?.message||"Could not enter room.");myId=res.playerId;roomCode=res.code;setText("roomCodeDisplay",roomCode);showScreen("lobbyScreen");notify("Room "+roomCode+" ready.");}
function addAI(){if(!roomCode)return notify("Create or join a room first.");socket.emit("add-ai-players",{amount:selectedAI});}
function startGame(){if(!roomCode)return notify("Join a lobby first.");socket.emit("start-game");}
function leaveRoom(){socket.emit("leave-room");roomCode="";myId=null;gameStarted=false;showScreen("mainMenu");}
function updateLobby(data){
 roomData=data;roomCode=data.code||roomCode;setText("roomCodeDisplay",roomCode);setText("gameRoomCode","ROOM "+roomCode);
 const players=data.players||[];setText("playerCount",players.length+" / 15");
 const list=$("playerList");if(list){list.innerHTML="";players.forEach((p,i)=>{const item=document.createElement("div");item.className="crew-row";const dot=document.createElement("i");dot.className="crew-dot";dot.style.background="#"+Number(p.color||palette[i]).toString(16).padStart(6,"0");const name=document.createElement("span");name.className="crew-name";name.textContent=p.name+(p.id===myId?" (YOU)":"");const tag=document.createElement("small");tag.textContent=p.id===data.host?"HOST":p.isBot?"AI":"PLAYER";item.append(dot,name,tag);list.append(item);});}
 const isHost=data.host===myId;const start=$("startGameBtn");if(start)start.disabled=!isHost||data.phase!=="lobby";
 const add=$("addAIButton");if(add)add.disabled=!isHost||data.phase!=="lobby"||players.length>=15;
 if(data.phase==="playing"&&gameStarted)showScreen("gameScreen");
}
document.querySelectorAll("[data-amount]").forEach(btn=>btn.addEventListener("click",()=>{selectedAI=Number(btn.dataset.amount);document.querySelectorAll("[data-amount]").forEach(b=>b.classList.toggle("selected",b===btn));}));
$("createRoomBtn")?.addEventListener("click",createRoom);
$("joinRoomBtn")?.addEventListener("click",joinRoom);
$("addAIButton")?.addEventListener("click",addAI);
$("startGameBtn")?.addEventListener("click",startGame);
$("leaveRoomBtn")?.addEventListener("click",leaveRoom);
$("copyRoomCodeBtn")?.addEventListener("click",()=>{if(roomCode&&navigator.clipboard)navigator.clipboard.writeText(roomCode).then(()=>notify("Room code copied."),()=>notify("Room code: "+roomCode));});
$("interactButton")?.addEventListener("click",completeNearbyTask);
$("reportButton")?.addEventListener("click",()=>socket.emit("report-body"));
$("emergencyButton")?.addEventListener("click",()=>socket.emit("emergency-meeting"));
$("skipVoteBtn")?.addEventListener("click",()=>socket.emit("cast-vote",{targetId:null}));
$("returnLobbyBtn")?.addEventListener("click",()=>socket.emit("return-lobby"));
$("playerNameInput")?.addEventListener("keydown",e=>{if(e.key==="Enter")createRoom();});
$("roomCodeInput")?.addEventListener("keydown",e=>{if(e.key==="Enter")joinRoom();});

function loadThree(){return new Promise((resolve,reject)=>{if(window.THREE)return resolve();const s=document.createElement("script");s.src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";s.onload=resolve;s.onerror=reject;document.head.append(s);});}
async function createWorld(){
 if(worldReady){resizeWorld();return;}
 const host=$("gameCanvasContainer");if(!host)return;
 try{await loadThree();}catch(e){notify("3D engine could not load. Check connection.");return;}
 const T=THREE;scene=new T.Scene();scene.background=new T.Color(0x07111f);scene.fog=new T.Fog(0x07111f,38,90);
 camera=new T.PerspectiveCamera(58,Math.max(1,host.clientWidth)/Math.max(1,host.clientHeight),.1,140);
 renderer=new T.WebGLRenderer({antialias:true,alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(host.clientWidth,host.clientHeight);renderer.shadowMap.enabled=true;host.innerHTML="";host.append(renderer.domElement);
 scene.add(new T.HemisphereLight(0x9bcaff,0x101827,1.8));const sun=new T.DirectionalLight(0xffffff,2.1);sun.position.set(-12,24,8);sun.castShadow=true;scene.add(sun);
 buildStation();buildTasks();worldReady=true;resizeWorld();animate();
}
function mat(color,metalness=.35,roughness=.55,emissive=0){return new THREE.MeshStandardMaterial({color,metalness,roughness,emissive,emissiveIntensity:emissive?0.45:0});}
function buildStation(){
 const T=THREE;
 const floor=new T.Mesh(new T.PlaneGeometry(48,40),mat(0x182a3d,.55,.7));floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
 function box(x,y,z,w,h,d,color,emissive=0){const m=new T.Mesh(new T.BoxGeometry(w,h,d),mat(color,.55,.45,emissive));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;scene.add(m);return m;}
 function room(x,z,w,d,color,trim,label){
  box(x,.015,z,w,.12,d,color);
  box(x,.18,z-d/2,w,.32,.22,0x263b50);box(x,.18,z+d/2,w,.32,.22,0x263b50);
  box(x-w/2,.18,z,.22,.32,d,0x263b50);box(x+w/2,.18,z,.22,.32,d,0x263b50);
  box(x,.105,z-d/2+0.3,w*.72,.045,.07,trim,trim);
  const ring=new T.Mesh(new T.TorusGeometry(1.15,.075,8,32),mat(trim,.35,.25,trim));ring.rotation.x=Math.PI/2;ring.position.set(x,.23,z);scene.add(ring);
  const lamp=new T.PointLight(trim,13,11);lamp.position.set(x,3,z);scene.add(lamp);
  const sign=box(x,2.45,z-d/2+.32,Math.min(w*.65,5),.48,.12,0x10283b);
  const glow=box(x,2.45,z-d/2+.24,Math.min(w*.55,4.3),.055,.035,trim,trim);
 }
 // Main deck and seven themed rooms, joined by a broad central concourse.
 box(0,-.12,0,46,.25,38,0x0d1b2b);
 room(-15,-12,10,8,0x24394e,0x26d9ff);       // Navigation
 room(15,-12,10,8,0x29384c,0xffa63d);        // Reactor
 room(-15,12,10,8,0x263c50,0x49e39b);        // Bio lab
 room(15,12,10,8,0x30334f,0xb18cff);         // Observatory
 room(0,0,10,8,0x29475d,0x20d9d2);           // Central hub
 room(0,-12,8,7,0x3b304b,0xff65c5);          // Comms
 room(0,12,8,7,0x3d3a2a,0xffd34f);           // Storage
 // Colored corridors and directional light strips.
 const strips=[[-10,-12,0x26d9ff],[10,-12,0xffa63d],[-10,12,0x49e39b],[10,12,0xb18cff],[0,-7,0xff65c5],[0,7,0xffd34f]];
 strips.forEach(([x,z,c])=>{box(x,.055,z,2.8,.06,1.1,c,c);const l=new T.PointLight(c,5,6);l.position.set(x,1.4,z);scene.add(l);});
 for(let x=-21;x<=21;x+=3){box(x,.035,0,.035,.035,8,0x087e9b);}
 for(let z=-17;z<=17;z+=3){box(0,.04,z,8,.035,.035,0x087e9b);}
 // Reactor machinery, lab tanks, navigation consoles and observatory dish.
 for(let i=0;i<4;i++){
  const a=i*Math.PI/2, x=15+Math.cos(a)*2.3, z=-12+Math.sin(a)*2.3;
  const core=new T.Mesh(new T.CylinderGeometry(.38,.55,1.9,16),mat(0x53677c,.8,.25,0xff9b35));core.position.set(x,1,z);scene.add(core);
  const ring=new T.Mesh(new T.TorusGeometry(.85,.07,8,32),mat(0xffa63d,.4,.2,0xffa63d));ring.position.set(x,1,z);scene.add(ring);
 }
 for(let i=0;i<3;i++){
  const tank=new T.Mesh(new T.CylinderGeometry(.55,.55,2.4,18),new T.MeshStandardMaterial({color:0x54d9bd,transparent:true,opacity:.42,metalness:.4,roughness:.2}));tank.position.set(-17+i*2,1.25,12);scene.add(tank);
  const cap=new T.Mesh(new T.CylinderGeometry(.58,.58,.12,18),mat(0x4be39b,.7,.25));cap.position.set(-17+i*2,2.48,12);scene.add(cap);
 }
 for(let i=0;i<3;i++){
  const desk=box(-16+i*2.1,1,-13.8,1.5,1.1,.65,0x344d66);
  box(-16+i*2.1,1.58,-13.42,1.2,.48,.06,0x28d9f2,0x168ca8);
 }
 const dish=new T.Mesh(new T.SphereGeometry(1.65,24,12,0,Math.PI*2,0,Math.PI/2),mat(0x8e9db6,.8,.25));dish.position.set(15,2.3,12);dish.rotation.x=Math.PI;scene.add(dish);
 // Outer hull with bright warning stripes.
 const wallColor=0x233a50;
 box(0,1.5,-19,46,3,.4,wallColor);box(0,1.5,19,46,3,.4,wallColor);box(-23,1.5,0,.4,3,38,wallColor);box(23,1.5,0,.4,3,38,wallColor);
 for(let x=-20;x<=20;x+=2){box(x,.22,-18.72,.8,.08,.06,x%4===0?0xffb13b:0x1d6075);}
}
function buildTasks(){taskPositions.forEach(([x,z],i)=>{const g=new THREE.Group();const base=new THREE.Mesh(new THREE.BoxGeometry(1.2,1.25,.85),mat(0x29435b,.7,.3));base.position.y=.65;g.add(base);const screen=new THREE.Mesh(new THREE.BoxGeometry(.88,.55,.06),mat(0x1bc5e9,.35,.2,0x087b9a));screen.position.set(0,.85,.46);g.add(screen);g.position.set(x,0,z);g.userData.taskIndex=i;scene.add(g);taskObjects.push(g);});}
function createPlayerModel(color){const g=new THREE.Group();const body=new THREE.Mesh(new THREE.CylinderGeometry(.48,.56,1.05,16),mat(color,.35,.4));body.position.y=.85;g.add(body);const dome=new THREE.Mesh(new THREE.SphereGeometry(.5,20,14),mat(color,.25,.3));dome.scale.set(1,.65,.85);dome.position.y=1.28;g.add(dome);const visor=new THREE.Mesh(new THREE.SphereGeometry(.31,18,12),new THREE.MeshStandardMaterial({color:0x9beaff,metalness:.8,roughness:.12,emissive:0x124c6c,emissiveIntensity:.6}));visor.scale.set(1,.65,.35);visor.position.set(0,1.22,.39);g.add(visor);const pack=new THREE.Mesh(new THREE.BoxGeometry(.55,.65,.35),mat(0x26384c,.7,.4));pack.position.set(0,.8,-.48);g.add(pack);return g;}
function updatePlayer(p){if(!scene||!p?.id)return;let obj=playerObjects.get(p.id);if(!obj){obj=createPlayerModel(p.color||palette[playerObjects.size%palette.length]);scene.add(obj);playerObjects.set(p.id,obj);}obj.position.set(Number(p.x)||0,0,Number(p.z)||0);obj.rotation.y=Number(p.rotation)||0;obj.visible=p.alive!==false;}
function syncPlayers(players){const active=new Set();(players||[]).forEach(p=>{active.add(p.id);updatePlayer(p);});for(const [id,obj] of playerObjects){if(!active.has(id)){scene.remove(obj);playerObjects.delete(id);}}}
function animate(){if(!worldReady)return;animationId=requestAnimationFrame(animate);const me=playerObjects.get(myId);if(me){const target=new THREE.Vector3(me.position.x,9,me.position.z+10);camera.position.lerp(target,.09);camera.lookAt(me.position.x,.6,me.position.z);}taskObjects.forEach((t,i)=>{if(!completedTasks.has(i))t.rotation.y+=.008;});renderer.render(scene,camera);}
function resizeWorld(){if(!renderer||!camera)return;const host=$("gameCanvasContainer");if(!host)return;camera.aspect=Math.max(1,host.clientWidth)/Math.max(1,host.clientHeight);camera.updateProjectionMatrix();renderer.setSize(host.clientWidth,host.clientHeight);}
window.addEventListener("resize",resizeWorld);

function showTasks(tasks){myTasks=Array.isArray(tasks)?tasks:[];completedTasks.clear();const list=$("taskList");if(!list)return;list.innerHTML="";myTasks.forEach((t,i)=>{const row=document.createElement("div");row.className="task-line";row.textContent="○ "+t.name;row.dataset.index=i;list.append(row);});updateTaskProgress();}
function updateTaskProgress(done,total){const bar=$("taskProgress");if(!bar)return;const d=Number.isFinite(done)?done:completedTasks.size;const t=Number.isFinite(total)&&total>0?total:Math.max(1,myTasks.length);bar.style.width=Math.min(100,d/t*100)+"%";setText("taskCount",d+" / "+t);}
function completeNearbyTask(){if(!gameStarted)return;if(myRole==="impostor"){tryKillNearby();return;}const me=playerObjects.get(myId);if(!me)return;let index=-1,best=Infinity;taskObjects.forEach((o,i)=>{const d=me.position.distanceTo(o.position);if(d<best){best=d;index=i;}});if(index<0||best>3.8)return notify("Move closer to a glowing task station.");const task=myTasks[index];if(!task)return notify("No task assigned at this station.");if(completedTasks.has(index))return notify("Task already completed.");socket.emit("complete-task",{taskId:task.id});}
function tryKillNearby(){const me=playerObjects.get(myId);if(!me)return;let target=null,best=3.4;for(const [id,o] of playerObjects){if(id===myId||!o.visible)continue;const d=me.position.distanceTo(o.position);if(d<best){best=d;target=id;}}if(target)socket.emit("kill-player",{targetId:target});else notify("No player nearby.");}
function renderVotes(){const box=$("votingPlayers");if(!box)return;box.innerHTML="";(roomData?.players||[]).filter(p=>p.alive&&p.id!==myId).forEach(p=>{const b=document.createElement("button");b.className="vote-player";b.textContent=p.name+(p.isBot?" · AI":"");b.onclick=()=>{socket.emit("cast-vote",{targetId:p.id});box.querySelectorAll("button").forEach(x=>x.disabled=true);notify("Vote submitted.");};box.append(b);});}
function beginMeeting(data){gameStarted=false;showScreen("meetingScreen");setText("meetingCaller",data.caller||"Emergency meeting");setText("meetingTimer","Voting is open");renderVotes();}
function endGame(data){gameStarted=false;showScreen("endScreen");setText("endIcon",data.winner==="impostor"?"☠":"🚀");setText("endTitle",data.winner==="impostor"?"IMPOSTORS WIN":"CREWMATES WIN");setText("endReason",data.reason||"Mission ended.");}

socket.on("connect",()=>notify("Connected to SPACE MYSTERY server."));
socket.on("disconnect",()=>notify("Connection lost. Reconnecting…"));
socket.on("notice",d=>notify(d?.message||String(d)));
socket.on("room-update",data=>{updateLobby(data);if(worldReady&&data.players)syncPlayers(data.players);if(data.phase==="lobby")showScreen("lobbyScreen");if(data.phase==="playing"&&gameStarted)showScreen("gameScreen");});
socket.on("game-started",async data=>{gameStarted=true;myRole=data.role||"crewmate";setText("roleDisplay",myRole.toUpperCase());showTasks(data.tasks||[]);showScreen("gameScreen");await createWorld();if(roomData?.players)syncPlayers(roomData.players);notify("Mission started. Stay alert.");});
socket.on("player-moved",data=>{const p=data?.player||data;if(p?.id&&p.id!==myId)updatePlayer(p);});
socket.on("bots-moved",data=>(data?.players||[]).forEach(updatePlayer));
socket.on("player-killed",data=>{const o=playerObjects.get(data.targetId);if(o)o.visible=false;notify("A crew member has been eliminated.");if(data.targetId===myId){gameStarted=false;notify("You are out. You can still watch the mission.");}});
socket.on("task-progress",d=>updateTaskProgress(d.done,d.total));
socket.on("meeting-started",beginMeeting);
socket.on("vote-update",d=>setText("meetingTimer","Votes received: "+d.votes));
socket.on("meeting-result",d=>{notify(d.tied?"Vote tied.":d.ejected?d.ejected+" was ejected.":"No one was ejected.");setTimeout(()=>{if(roomData?.phase==="playing"){gameStarted=true;showScreen("gameScreen");}},1400);});
socket.on("game-ended",endGame);
socket.on("game-error",notify);
socket.on("system-message",notify);
socket.on("task-completed",d=>{const i=myTasks.findIndex(t=>t.id===d.taskId);if(i>=0){completedTasks.add(i);const row=$("taskList")?.children[i];if(row)row.textContent="✓ "+myTasks[i].name;}updateTaskProgress();notify("Task completed.");});

window.addEventListener("keydown",e=>{keys[e.key.toLowerCase()]=true;if(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"," "].includes(e.key.toLowerCase()))e.preventDefault();});
window.addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
function movement(){if(!gameStarted||!myId)return;let x=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0)+move.x;let z=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0)+move.z;const len=Math.hypot(x,z);if(len>1){x/=len;z/=len;}if(Math.abs(x)+Math.abs(z)<.02)return;const me=playerObjects.get(myId);if(!me)return;me.position.x=Math.max(-21,Math.min(21,me.position.x+x*.085));me.position.z=Math.max(-17,Math.min(17,me.position.z+z*.085));me.rotation.y=Math.atan2(x,z);if(Date.now()-lastMoveSent>70){lastMoveSent=Date.now();socket.emit("player-move",{x:me.position.x,z:me.position.z,rotation:me.rotation.y});}}
setInterval(movement,16);
const area=$("joystickArea"),knob=$("joystickKnob");
function joystick(e){const r=area.getBoundingClientRect(),dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),max=r.width*.32,len=Math.hypot(dx,dy),scale=len>max?max/len:1,xx=dx*scale,yy=dy*scale;knob.style.transform="translate("+xx+"px,"+yy+"px)";move.x=xx/max;move.z=yy/max;}
area?.addEventListener("pointerdown",e=>{joystickPointer=e.pointerId;area.setPointerCapture(e.pointerId);joystick(e);});
area?.addEventListener("pointermove",e=>{if(e.pointerId===joystickPointer)joystick(e);});
function resetStick(){joystickPointer=null;move.x=move.z=0;if(knob)knob.style.transform="translate(0,0)";}
area?.addEventListener("pointerup",resetStick);area?.addEventListener("pointercancel",resetStick);
showScreen("mainMenu");
