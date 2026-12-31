const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  maxHttpBufferSize: 1e5
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 15;
const MIN_PLAYERS = 4;
const rooms = new Map();
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (_req, res) => {
  let players = 0;
  for (const room of rooms.values()) players += room.players.size;
  res.json({ status: "online", game: "SPACE MYSTERY", rooms: rooms.size, players });
});

function cleanName(value) {
  return String(value || "Player").replace(/[<>]/g, "").trim().slice(0, 16) || "Player";
}
function roomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code;
  do {
    code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  } while (rooms.has(code));
  return code;
}
function publicPlayer(p) {
  return { id: p.id, name: p.name, x: p.x, z: p.z, rotation: p.rotation, color: p.color, alive: p.alive, role: undefined };
}
function stateFor(room) {
  return {
    code: room.code,
    host: room.host,
    phase: room.phase,
    players: [...room.players.values()].map(publicPlayer),
    maxPlayers: MAX_PLAYERS,
    tasksDone: room.tasksDone,
    tasksTotal: room.tasksTotal,
    meetingEndsAt: room.meetingEndsAt || null,
    bodies: room.bodies.map(b => ({ id: b.id, x: b.x, z: b.z }))
  };
}
function update(room) {
  io.to(room.code).emit("room-update", stateFor(room));
}
function notify(room, message, kind = "info") {
  io.to(room.code).emit("notice", { message, kind });
}
function stopMeetingTimer(room) {
  if (room.meetingTimer) clearTimeout(room.meetingTimer);
  room.meetingTimer = null;
}
function resetRoom(room) {
  stopMeetingTimer(room);
  room.phase = "lobby";
  room.bodies = [];
  room.votes = new Map();
  room.tasksDone = 0;
  room.tasksTotal = Math.max(5, room.players.size * 2);
  for (const p of room.players.values()) {
    p.alive = true; p.role = null; p.x = (Math.random() - .5) * 8; p.z = (Math.random() - .5) * 8;
    p.lastKill = 0; p.completedTasks = new Set();
  }
}
function leaveRoom(socket) {
  const code = socket.data.roomCode;
  if (!code) return;
  const room = rooms.get(code);
  socket.leave(code);
  socket.data.roomCode = null;
  if (!room) return;
  room.players.delete(socket.id);
  room.votes.delete(socket.id);
  room.bodies = room.bodies.filter(b => b.owner !== socket.id);
  if (!room.players.size) {
    stopMeetingTimer(room);
    rooms.delete(code);
    return;
  }
  if (room.host === socket.id) room.host = room.players.keys().next().value;
  if (room.phase === "playing" && room.players.size < MIN_PLAYERS) {
    resetRoom(room);
    notify(room, "Not enough players. Returning to the lobby.");
  }
  if (room.phase === "meeting") checkVotes(room);
  update(room);
}
function aliveCounts(room) {
  let crew = 0, impostors = 0;
  for (const p of room.players.values()) {
    if (!p.alive) continue;
    if (p.role === "impostor") impostors++; else crew++;
  }
  return { crew, impostors };
}
function finishGame(room, winner, reason) {
  stopMeetingTimer(room);
  room.phase = "ended";
  io.to(room.code).emit("game-ended", { winner, reason });
  update(room);
}
function checkWin(room) {
  const c = aliveCounts(room);
  if (c.impostors === 0) {
    finishGame(room, "crew", "All impostors have been ejected.");
    return true;
  }
  if (c.impostors >= c.crew) {
    finishGame(room, "impostor", "The impostors have taken over.");
    return true;
  }
  if (room.tasksDone >= room.tasksTotal) {
    finishGame(room, "crew", "The crew completed all ship tasks.");
    return true;
  }
  return false;
}
function resolveMeeting(room) {
  if (room.phase !== "meeting") return;
  stopMeetingTimer(room);
  const counts = new Map();
  for (const vote of room.votes.values()) {
    if (vote !== "skip" && room.players.has(vote) && room.players.get(vote).alive) {
      counts.set(vote, (counts.get(vote) || 0) + 1);
    }
  }
  let top = null, topCount = 0, tie = false;
  for (const [id, count] of counts) {
    if (count > topCount) { top = id; topCount = count; tie = false; }
    else if (count === topCount) tie = true;
  }
  let ejected = null;
  if (top && !tie) {
    const p = room.players.get(top);
    if (p) { p.alive = false; ejected = p.name; }
  }
  io.to(room.code).emit("meeting-result", {
    ejected,
    tied: !!(top && tie),
    skipped: !top,
    votes: Object.fromEntries(counts)
  });
  room.phase = "playing";
  room.votes.clear();
  update(room);
  if (!checkWin(room)) notify(room, ejected ? `${ejected} was ejected.` : "No one was ejected.");
}
function startMeeting(room, callerId, bodyId = null) {
  if (room.phase !== "playing") return false;
  room.phase = "meeting";
  room.votes.clear();
  room.meetingEndsAt = Date.now() + 30000;
  const caller = room.players.get(callerId);
  io.to(room.code).emit("meeting-started", {
    caller: caller ? caller.name : "Unknown",
    bodyReported: !!bodyId,
    duration: 30
  });
  update(room);
  room.meetingTimer = setTimeout(() => resolveMeeting(room), 30000);
  return true;
}

io.on("connection", socket => {
  socket.on("create-room", (payload = {}, cb) => {
    if (socket.data.roomCode) leaveRoom(socket);
    const code = roomCode();
    const p = {
      id: socket.id, name: cleanName(payload.name), x: 0, z: 0, rotation: 0,
      color: Math.floor(Math.random() * 12), alive: true, role: null,
      lastKill: 0, completedTasks: new Set()
    };
    const room = {
      code, host: socket.id, phase: "lobby", players: new Map([[socket.id, p]]),
      bodies: [], votes: new Map(), tasksDone: 0, tasksTotal: 5, meetingTimer: null
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    cb?.({ success: true, code, playerId: socket.id });
    update(room);
  });

  socket.on("join-room", (payload = {}, cb) => {
    const code = String(payload.code || "").trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) return cb?.({ success: false, message: "Room not found. Check the code." });
    if (room.phase !== "lobby") return cb?.({ success: false, message: "This match has already started." });
    if (room.players.size >= MAX_PLAYERS) return cb?.({ success: false, message: "This room is full." });
    if (socket.data.roomCode) leaveRoom(socket);
    const p = {
      id: socket.id, name: cleanName(payload.name), x: (Math.random() - .5) * 5,
      z: (Math.random() - .5) * 5, rotation: 0, color: Math.floor(Math.random() * 12),
      alive: true, role: null, lastKill: 0, completedTasks: new Set()
    };
    room.players.set(socket.id, p);
    socket.join(code);
    socket.data.roomCode = code;
    cb?.({ success: true, code, playerId: socket.id });
    update(room);
    notify(room, `${p.name} joined the lobby.`);
  });

  socket.on("start-game", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.host !== socket.id || room.phase !== "lobby" || room.players.size < MIN_PLAYERS) return;
    room.phase = "playing";
    room.bodies = [];
    room.votes.clear();
    room.tasksDone = 0;
    room.tasksTotal = Math.max(5, room.players.size * 2);
    const players = [...room.players.values()];
    const shuffled = [...players].sort(() => Math.random() - .5);
    const impostorCount = players.length >= 10 ? 2 : 1;
    shuffled.forEach((p, i) => {
      p.role = i < impostorCount ? "impostor" : "crewmate";
      p.alive = true; p.completedTasks = new Set(); p.lastKill = 0;
      io.to(p.id).emit("game-started", {
        role: p.role, tasksTotal: room.tasksTotal,
        tasks: p.role === "crewmate" ? ["Calibrate navigation", "Repair communications", "Align engine core", "Stabilize shields", "Upload data"] : []
      });
    });
    notify(room, "Match started. Find your role and stay alert.");
    update(room);
  });

  socket.on("player-move", data => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== "playing" || !p || !p.alive || !data) return;
    if (![data.x, data.z, data.rotation].every(Number.isFinite)) return;
    const x = Math.max(-24, Math.min(24, data.x));
    const z = Math.max(-24, Math.min(24, data.z));
    if (Math.hypot(x - p.x, z - p.z) > 3.5) return;
    p.x = x; p.z = z; p.rotation = data.rotation;
    socket.to(room.code).volatile.emit("player-moved", { id: p.id, x, z, rotation: p.rotation });
  });

  socket.on("complete-task", taskId => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== "playing" || !p || !p.alive || p.role !== "crewmate") return;
    const id = String(taskId || "").slice(0, 40);
    if (!id || p.completedTasks.has(id)) return;
    p.completedTasks.add(id);
    room.tasksDone++;
    io.to(room.code).emit("task-progress", { done: room.tasksDone, total: room.tasksTotal });
    notify(room, `${p.name} completed a ship task.`);
    update(room);
    checkWin(room);
  });

  socket.on("kill-player", targetId => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    const target = room?.players.get(String(targetId));
    if (!room || room.phase !== "playing" || !p || p.role !== "impostor" || !p.alive || !target || !target.alive || target.role === "impostor") return;
    if (Date.now() - p.lastKill < 20000) return;
    if (Math.hypot(p.x - target.x, p.z - target.z) > 2.7) return;
    p.lastKill = Date.now();
    target.alive = false;
    const body = { id: `body-${Date.now()}-${target.id}`, owner: target.id, x: target.x, z: target.z };
    room.bodies.push(body);
    io.to(room.code).emit("player-killed", { id: target.id, body: { id: body.id, x: body.x, z: body.z }, killer: p.id });
    update(room);
    checkWin(room);
  });

  socket.on("report-body", bodyId => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    const body = room?.bodies.find(b => b.id === bodyId);
    if (!room || room.phase !== "playing" || !p || !p.alive || !body) return;
    if (Math.hypot(p.x - body.x, p.z - body.z) > 3.2) return;
    startMeeting(room, socket.id, bodyId);
  });

  socket.on("emergency-meeting", () => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== "playing" || !p || !p.alive) return;
    if (room.emergencyUsed?.has(socket.id)) return;
    room.emergencyUsed ||= new Set();
    room.emergencyUsed.add(socket.id);
    startMeeting(room, socket.id);
  });

  socket.on("cast-vote", targetId => {
    const room = rooms.get(socket.data.roomCode);
    const p = room?.players.get(socket.id);
    if (!room || room.phase !== "meeting" || !p || !p.alive || room.votes.has(socket.id)) return;
    const choice = targetId === "skip" ? "skip" : String(targetId);
    if (choice !== "skip" && !room.players.has(choice)) return;
    room.votes.set(socket.id, choice);
    io.to(room.code).emit("vote-update", { count: room.votes.size, total: aliveCounts(room).crew + aliveCounts(room).impostors });
    const alive = [...room.players.values()].filter(x => x.alive).length;
    if (room.votes.size >= alive) resolveMeeting(room);
  });

  socket.on("return-lobby", () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room || room.host !== socket.id || room.phase !== "ended") return;
    resetRoom(room);
    room.emergencyUsed = new Set();
    update(room);
    notify(room, "The host opened a new lobby.");
  });

  socket.on("disconnect", () => leaveRoom(socket));
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SPACE MYSTERY listening on ${PORT}`);
});
