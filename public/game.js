"use strict";
const socket=io(),$=id=>document.getElementById(id);
let myId=null,myRole="crewmate",roomCode="",roomData=null,gameStarted=false,myTasks=[],completedTasks=new Set(),selectedAI=5;
let canvas,ctx,worldReady=false,lastMove=0,stick={x:0,y:0},keys={};
const players=new Map(),tasks=[[-15,-12],[15,-12],[-15,12],[15,12],[0,0]];
const colors=[0xff4b55,0x3b91ff,0xffd43b,0x39d98a,0xa66cff,0xff8a35,0x20d9d2,0xf2f2f2,0xff65c5,0x9caab4,0x9b663d,0x70e8ff,0x9cdb43,0xffa1a1,0x7777ff];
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
function initWorld(){if(worldReady)return;const host=$("gameCanvasContainer");if(!host)return;canvas=document.createElement("canvas");ctx=canvas.getContext("2d");host.innerHTML="";host.append(canvas);worldReady=true;resize();requestAnimationFrame(draw);}
function resize(){if(!canvas)return;const host=$("gameCanvasContainer");const dpr=Math.min(devicePixelRatio||1,2);canvas.width=host.clientWidth*dpr;canvas.height=host.clientHeight*dpr;canvas.style.width="100%";canvas.style.height="100%";ctx.setTransform(dpr,0,0,dpr,0,0);}
window.addEventListener("resize",resize);
const roomDefs=[{x:-15,y:-12,w:10,h:8,c:"#1e526c",edge:"#36d9ff",name:"NAVIGATION"},{x:15,y:-12,w:10,h:8,c:"#61402c",edge:"#ffae42",name:"REACTOR"},{x:-15,y:12,w:10,h:8,c:"#205744",edge:"#48e7a4",name:"BIO LAB"},{x:15,y:12,w:10,h:8,c:"#44355f",edge:"#b58cff",name:"OBSERVATORY"},{x:0,y:0,w:10,h:8,c:"#24565c",edge:"#31e3d3",name:"CAFETERIA"},{x:0,y:-12,w:8,h:7,c:"#573452",edge:"#ff70c8",name:"COMMS"},{x:0,y:12,w:8,h:7,c:"#5b512b",edge:"#ffe06b",name:"STORAGE"}];
function worldPoint(x,y,w,h){return {x:w/2+(x/46)*w*.92,y:h/2+(y/38)*h*.92};}
function drawMap(w,h){
  ctx.fillStyle="#080e18";ctx.fillRect(0,0,w,h);
  // Space outside the station hull
  const stars=[[.08,.12],[.19,.78],[.32,.08],[.72,.14],[.88,.26],[.93,.72],[.67,.88],[.42,.91],[.12,.46],[.81,.53]];
  stars.forEach((p,i)=>{ctx.fillStyle=i%2?"#8bbbd0":"#e4f8ff";ctx.globalAlpha=.45;ctx.beginPath();ctx.arc(p[0]*w,p[1]*h,i%3===0?1.5:1,0,Math.PI*2);ctx.fill();});ctx.globalAlpha=1;
  // Fit the complete station to the available game viewport, with safe margins.
  const scale=Math.max(1,Math.min((w-36)/48,(h-36)/40));
  ctx.save();ctx.translate(w/2,h/2);ctx.scale(scale,scale);
  // Deep-space backdrop and station hull
  ctx.fillStyle="#0b1420";ctx.fillRect(-23,-19,46,38);
  for(let y=-18;y<19;y+=1.2)for(let x=-22;x<23;x+=1.2){
    ctx.fillStyle=((Math.floor(x*7+y*11)%5)===0)?"#182635":"#142231";
    ctx.fillRect(x,y,.025,.025);
  }
  ctx.fillStyle="#26394a";ctx.fillRect(-22.5,-18.5,45,37);
  ctx.fillStyle="#101c29";ctx.fillRect(-21.9,-17.9,43.8,35.8);
  // Corridor floor panels
  ctx.fillStyle="#263a4b";
  [[-5,-12,10,1.4],[-5,12,10,1.4],[-15,-4,1.4,8],[15,-4,1.4,8],[-5,0,10,1.4],[-.7,-8,1.4,8],[-.7,8,1.4,8]].forEach(a=>ctx.fillRect(...a));
  ctx.strokeStyle="#496276";ctx.lineWidth=.07;
  for(let x=-21;x<22;x+=1.5){ctx.beginPath();ctx.moveTo(x,-17.8);ctx.lineTo(x,17.8);ctx.stroke();}
  for(let y=-17;y<18;y+=1.5){ctx.beginPath();ctx.moveTo(-21.8,y);ctx.lineTo(21.8,y);ctx.stroke();}
  // Room floors with tiled detail, thick bulkheads and illuminated door thresholds
  roomDefs.forEach((r,i)=>{
    const x=r.x-r.w/2,y=r.y-r.h/2;
    ctx.fillStyle="#07111b";ctx.fillRect(x-.22,y-.22,r.w+.44,r.h+.44);
    const g=ctx.createLinearGradient(x,y,x+r.w,y+r.h);g.addColorStop(0,r.c);g.addColorStop(1,"#142333");
    ctx.fillStyle=g;ctx.fillRect(x,y,r.w,r.h);
    ctx.save();ctx.beginPath();ctx.rect(x+.12,y+.12,r.w-.24,r.h-.24);ctx.clip();
    ctx.strokeStyle="rgba(205,235,255,.10)";ctx.lineWidth=.035;
    for(let tx=x+.5;tx<x+r.w;tx+=1) {ctx.beginPath();ctx.moveTo(tx,y);ctx.lineTo(tx,y+r.h);ctx.stroke();}
    for(let ty=y+.5;ty<y+r.h;ty+=1) {ctx.beginPath();ctx.moveTo(x,ty);ctx.lineTo(x+r.w,ty);ctx.stroke();}
    ctx.restore();
    ctx.strokeStyle="#536b7e";ctx.lineWidth=.22;ctx.strokeRect(x,y,r.w,r.h);
    ctx.strokeStyle=r.edge;ctx.lineWidth=.09;ctx.strokeRect(x+.12,y+.12,r.w-.24,r.h-.24);
    ctx.fillStyle="#07131e";ctx.fillRect(r.x-2.1,y+.18,4.2,.52);
    ctx.fillStyle=r.edge;ctx.font="bold .43px Arial";ctx.textAlign="center";ctx.fillText(r.name,r.x,y+.55);
    // Doorway lights on each room
    ctx.fillStyle=r.edge;ctx.shadowColor=r.edge;ctx.shadowBlur=.3;
    ctx.fillRect(r.x-.65,y-.11,1.3,.09);ctx.shadowBlur=0;
  });
  // Navigation: control consoles and star-map display
  ctx.fillStyle="#132a3a";ctx.fillRect(-19,-14.8,3.4,1.2);ctx.fillRect(-12.4,-14.8,3.4,1.2);
  ctx.fillStyle="#55dff2";ctx.fillRect(-18.7,-14.55,2.8,.48);ctx.fillRect(-12.1,-14.55,2.8,.48);
  ctx.fillStyle="#b8f7ff";ctx.fillRect(-18.4,-14.4,.45,.12);ctx.fillRect(-11.8,-14.4,.45,.12);
  // Reactor: twin energy cores and conduits
  [-16.4,-13.6].forEach(x=>{ctx.fillStyle="#202b3c";ctx.beginPath();ctx.arc(x,-12,.92,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#ffad42";ctx.lineWidth=.13;ctx.stroke();ctx.fillStyle="#ffdb70";ctx.beginPath();ctx.arc(x,-12,.48,0,Math.PI*2);ctx.fill();ctx.fillStyle="#fff1b3";ctx.beginPath();ctx.arc(x,-12,.16,0,Math.PI*2);ctx.fill();});
  // Bio lab: illuminated specimen tanks
  [-18,-15.7,-13.4].forEach(x=>{ctx.fillStyle="#123b3a";ctx.fillRect(x,10.1,1.55,3.1);ctx.strokeStyle="#55e8b6";ctx.lineWidth=.12;ctx.strokeRect(x,10.1,1.55,3.1);ctx.fillStyle="#62e8b866";ctx.fillRect(x+.15,11.1,1.25,1.9);ctx.fillStyle="#a6ffe1";ctx.beginPath();ctx.arc(x+.78,11,.35,0,Math.PI*2);ctx.fill();});
  // Observatory: panoramic window, stars and telescope
  ctx.fillStyle="#102b49";ctx.fillRect(12,9.1,6,1.2);ctx.strokeStyle="#7bbaff";ctx.lineWidth=.1;ctx.strokeRect(12,9.1,6,1.2);
  for(let i=0;i<14;i++){ctx.fillStyle=i%2?"#d9f3ff":"#8abfff";ctx.fillRect(12.3+(i*1.17)%5.4,9.35+(i%3)*.25,.045,.045);}
  ctx.save();ctx.translate(15,13.2);ctx.rotate(-.35);ctx.fillStyle="#9caec1";ctx.fillRect(-1.35,-.28,2.7,.56);ctx.fillStyle="#b58cff";ctx.beginPath();ctx.arc(1.4,0,.42,0,Math.PI*2);ctx.fill();ctx.restore();
  // Cafeteria: central table, chairs and serving counter
  ctx.fillStyle="#273d50";ctx.fillRect(-3.2,-1.55,6.4,3.1);ctx.strokeStyle="#6b8799";ctx.lineWidth=.13;ctx.strokeRect(-3.2,-1.55,6.4,3.1);
  ctx.fillStyle="#9ac6d4";ctx.beginPath();ctx.arc(0,0,.72,0,Math.PI*2);ctx.fill();ctx.fillStyle="#29465b";ctx.beginPath();ctx.arc(0,0,.42,0,Math.PI*2);ctx.fill();
  [[-2.4,-2.2],[2.4,-2.2],[-2.4,2.2],[2.4,2.2]].forEach(p=>{ctx.fillStyle="#a9bdc9";ctx.beginPath();ctx.arc(p[0],p[1],.42,0,Math.PI*2);ctx.fill();});
  // Communications: monitor bank
  for(let i=0;i<3;i++){ctx.fillStyle="#17283d";ctx.fillRect(-2.7+i*1.9,-14.5,1.5,1.1);ctx.fillStyle="#ff79d0";ctx.fillRect(-2.55+i*1.9,-14.35,1.2,.68);ctx.fillStyle="#fff";ctx.fillRect(-2.4+i*1.9,-14.2,.35,.06);}
  // Storage: cargo crates
  [[-2.7,10],[1.2,10],[-2.7,13],[1.2,13]].forEach(p=>{ctx.fillStyle="#5c5136";ctx.fillRect(p[0],p[1],1.5,1.5);ctx.strokeStyle="#d8b96c";ctx.lineWidth=.1;ctx.strokeRect(p[0],p[1],1.5,1.5);ctx.beginPath();ctx.moveTo(p[0],p[1]);ctx.lineTo(p[0]+1.5,p[1]+1.5);ctx.moveTo(p[0]+1.5,p[1]);ctx.lineTo(p[0],p[1]+1.5);ctx.stroke();});
  // Task stations
  tasks.forEach((p,i)=>{if(completedTasks.has(i))return;ctx.fillStyle="#0008";ctx.beginPath();ctx.arc(p[0],p[1]+.12,.62,0,Math.PI*2);ctx.fill();ctx.fillStyle="#ffcf48";ctx.strokeStyle="#fff0a3";ctx.lineWidth=.1;ctx.beginPath();ctx.arc(p[0],p[1],.42,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle="#18212b";ctx.font="bold .48px Arial";ctx.textAlign="center";ctx.fillText("!",p[0],p[1]+.17);});
  // Hull edge and corner hazard markings
  ctx.strokeStyle="#7a9db2";ctx.lineWidth=.25;ctx.strokeRect(-22,-18,44,36);
  ctx.strokeStyle="#f5b94b";ctx.lineWidth=.12;
  for(let i=0;i<8;i++){ctx.beginPath();ctx.moveTo(-21.5+i*.5,-17.6);ctx.lineTo(-21.2+i*.5,-17.6);ctx.stroke();}
  players.forEach(p=>drawCrewmate(p));ctx.restore();
}
function drawCrewmate(p){
  const x=p.x,y=p.z;ctx.save();ctx.translate(x,y);ctx.rotate(p.rotation||0);
  // Ground shadow
  ctx.fillStyle="rgba(0,0,0,.38)";ctx.beginPath();ctx.ellipse(.08,.48,.82,.28,0,0,Math.PI*2);ctx.fill();
  ctx.globalAlpha=p.alive===false?.35:1;
  const base="#"+Number(p.color||0x3b91ff).toString(16).padStart(6,"0");
  // Backpack with depth and side seam
  ctx.fillStyle="#152332";ctx.beginPath();ctx.roundRect(-.78,-.2,.42,.92,.16);ctx.fill();
  const pack=ctx.createLinearGradient(-.78,0,-.38,0);pack.addColorStop(0,"#26394b");pack.addColorStop(1,base);ctx.fillStyle=pack;ctx.beginPath();ctx.roundRect(-.76,-.18,.36,.86,.13);ctx.fill();
  // Boots
  ctx.fillStyle="#17212d";ctx.beginPath();ctx.roundRect(-.49,.3,.42,.48,.16);ctx.fill();ctx.beginPath();ctx.roundRect(.08,.3,.42,.48,.16);ctx.fill();
  ctx.fillStyle=base;ctx.beginPath();ctx.roundRect(-.52,-.62,1.04,1.2,.36);ctx.fill();
  // Body glossy highlight
  const shine=ctx.createLinearGradient(-.5,-.5,.5,.35);shine.addColorStop(0,"rgba(255,255,255,.52)");shine.addColorStop(.3,base);shine.addColorStop(1,"rgba(0,0,0,.30)");
  ctx.fillStyle=shine;ctx.beginPath();ctx.roundRect(-.5,-.62,1,1.18,.34);ctx.fill();
  ctx.strokeStyle="rgba(255,255,255,.38)";ctx.lineWidth=.055;ctx.stroke();
  // Glass visor with reflected light
  const visor=ctx.createLinearGradient(-.35,-.48,.32,-.04);visor.addColorStop(0,"#e8fbff");visor.addColorStop(.18,"#8ed8f0");visor.addColorStop(.55,"#477e9d");visor.addColorStop(1,"#18344c");
  ctx.fillStyle=visor;ctx.beginPath();ctx.roundRect(-.36,-.42,.72,.42,.19);ctx.fill();
  ctx.strokeStyle="#19374b";ctx.lineWidth=.07;ctx.stroke();
  ctx.fillStyle="rgba(255,255,255,.78)";ctx.beginPath();ctx.ellipse(-.16,-.31,.12,.045,-.4,0,Math.PI*2);ctx.fill();
  ctx.restore();
}
function draw(){if(!worldReady)return;const host=$("gameCanvasContainer"),w=host.clientWidth,h=host.clientHeight;if(w&&h){ctx.setTransform(Math.min(devicePixelRatio||1,2),0,0,Math.min(devicePixelRatio||1,2),0,0);ctx.clearRect(0,0,w,h);drawMap(w,h);}requestAnimationFrame(draw);}
function updatePlayer(p){if(p?.id)players.set(p.id,{...players.get(p.id),...p});}
function syncPlayers(ps){players.clear();(ps||[]).forEach(updatePlayer);}
function showTasks(ts){myTasks=Array.isArray(ts)?ts:[];completedTasks.clear();const list=$("taskList");if(!list)return;list.innerHTML="";myTasks.forEach(t=>{const row=document.createElement("div");row.className="task-line";row.textContent="○ "+t.name;list.append(row);});progress();}
function progress(done,total){const d=Number.isFinite(done)?done:completedTasks.size,t=Number.isFinite(total)&&total>0?total:Math.max(1,myTasks.length);if($("taskProgress"))$("taskProgress").style.width=Math.min(100,d/t*100)+"%";setText("taskCount",d+" / "+t+" COMPLETE");}
function interact(){if(!gameStarted)return;if(myRole==="impostor")return killNearby();const me=players.get(myId);if(!me)return;let best=-1,dist=99;tasks.forEach((p,i)=>{const d=Math.hypot(me.x-p[0],me.z-p[1]);if(d<dist){dist=d;best=i;}});if(best<0||dist>4)return notify("Move closer to a yellow task marker.");if(completedTasks.has(best))return notify("Task already completed.");if(myTasks[best])socket.emit("complete-task",{taskId:myTasks[best].id});}
function killNearby(){const me=players.get(myId);if(!me)return;let target=null,dist=3.5;players.forEach(p=>{const d=Math.hypot(me.x-p.x,me.z-p.z);if(p.id!==myId&&p.alive!==false&&d<dist){dist=d;target=p.id;}});if(target)socket.emit("kill-player",{targetId:target});else notify("No player nearby.");}
function renderVotes(){const box=$("votingPlayers");if(!box)return;box.innerHTML="";(roomData?.players||[]).filter(p=>p.alive&&p.id!==myId).forEach(p=>{const b=document.createElement("button");b.className="vote-player";b.textContent=p.name+(p.isBot?" · AI":"");b.onclick=()=>{socket.emit("cast-vote",{targetId:p.id});box.querySelectorAll("button").forEach(x=>x.disabled=true);notify("Vote submitted.");};box.append(b);});}
function beginMeeting(d){gameStarted=false;showScreen("meetingScreen");setText("meetingCaller",d.caller||"Emergency meeting");setText("meetingTimer","Voting is open");renderVotes();}
function endGame(d){gameStarted=false;showScreen("endScreen");setText("endIcon",d.winner==="impostor"?"☠":"🚀");setText("endTitle",d.winner==="impostor"?"IMPOSTORS WIN":"CREWMATES WIN");setText("endReason",d.reason||"Mission ended.");}
socket.on("connect",()=>notify("Connected to SPACE MYSTERY."));socket.on("disconnect",()=>notify("Connection lost. Reconnecting…"));socket.on("notice",d=>notify(d?.message||String(d)));
socket.on("room-update",d=>{updateLobby(d);if(d.players)syncPlayers(d.players);if(d.phase==="lobby")showScreen("lobbyScreen");if(d.phase==="playing"&&gameStarted)showScreen("gameScreen");});
socket.on("game-started",d=>{gameStarted=true;myRole=d.role||"crewmate";setText("roleDisplay",myRole.toUpperCase());showTasks(d.tasks||[]);showScreen("gameScreen");initWorld();resize();if(roomData?.players)syncPlayers(roomData.players);notify("Mission started. Find your tasks.");});
socket.on("player-moved",d=>{const p=d?.player||d;if(p?.id&&p.id!==myId)updatePlayer(p);});socket.on("bots-moved",d=>(d?.players||[]).forEach(updatePlayer));
socket.on("player-killed",d=>{const p=players.get(d.targetId);if(p)p.alive=false;if(d.targetId===myId){gameStarted=false;notify("You are out. You can spectate.");}else notify("A crew member was eliminated.");});
socket.on("task-progress",d=>progress(d.done,d.total));socket.on("meeting-started",beginMeeting);socket.on("vote-update",d=>setText("meetingTimer","Votes received: "+d.votes));
socket.on("meeting-result",d=>{notify(d.tied?"Vote tied.":d.ejected?d.ejected+" was ejected.":"No one was ejected.");setTimeout(()=>{if(roomData?.phase==="playing"){gameStarted=true;showScreen("gameScreen");}},1400);});
socket.on("game-ended",endGame);socket.on("game-error",notify);socket.on("system-message",notify);
socket.on("task-completed",d=>{const i=myTasks.findIndex(t=>t.id===d.taskId);if(i>=0){completedTasks.add(i);const row=$("taskList")?.children[i];if(row)row.textContent="✓ "+myTasks[i].name;}progress();notify("Task completed.");});
window.addEventListener("keydown",e=>{keys[e.key.toLowerCase()]=true;if(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"," "].includes(e.key.toLowerCase()))e.preventDefault();});window.addEventListener("keyup",e=>keys[e.key.toLowerCase()]=false);
function movement(){if(!gameStarted||!myId)return;let x=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0)+stick.x,y=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0)+stick.y;const len=Math.hypot(x,y);if(len>1){x/=len;y/=len;}if(Math.abs(x)+Math.abs(y)<.02)return;const p=players.get(myId)||{id:myId,x:0,z:0};p.x=Math.max(-21,Math.min(21,(p.x||0)+x*.12));p.z=Math.max(-17,Math.min(17,(p.z||0)+y*.12));p.rotation=Math.atan2(x,y);players.set(myId,p);if(Date.now()-lastMove>65){lastMove=Date.now();socket.emit("player-move",{x:p.x,z:p.z,rotation:p.rotation});}}
setInterval(movement,16);const area=$("joystickArea"),knob=$("joystickKnob");function joystick(e){const r=area.getBoundingClientRect(),dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2,max=r.width*.32,len=Math.hypot(dx,dy),k=len>max?max/len:1,xx=dx*k,yy=dy*k;knob.style.transform="translate("+xx+"px,"+yy+"px)";stick.x=xx/max;stick.y=yy/max;}
let pointer=null;area?.addEventListener("pointerdown",e=>{pointer=e.pointerId;area.setPointerCapture(e.pointerId);joystick(e);});area?.addEventListener("pointermove",e=>{if(e.pointerId===pointer)joystick(e);});function reset(){pointer=null;stick={x:0,y:0};if(knob)knob.style.transform="translate(0,0)";}area?.addEventListener("pointerup",reset);area?.addEventListener("pointercancel",reset);
showScreen("mainMenu");
