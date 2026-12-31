
"use strict";

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
    cors: { origin: "*" },
    transports: ["websocket", "polling"]
});

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 15;
const MIN_PLAYERS = 4;
const MAP_LIMIT = 21;
const TASK_NAMES = [
    "Repair the reactor",
    "Calibrate navigation",
    "Fix electrical systems",
    "Upload station data",
    "Check oxygen systems",
    "Stabilize the engines",
    "Align satellite dishes",
    "Restart communications",
    "Inspect security systems",
    "Repair the laboratory"
];

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

const rooms = new Map();

function makeCode() {
    let code;

    do {
        code = crypto.randomBytes(3).toString("hex").toUpperCase();
    } while (rooms.has(code));

    return code;
}

function randomPosition() {
    return {
        x: Math.random() * 12 - 6,
        z: Math.random() * 12 - 6
    };
}

function makeTasks() {
    return TASK_NAMES.map((name, index) => ({
        id: `task-${index}`,
        name
    }));
}

function createPlayer(id, name, isBot = false) {
    const position = randomPosition();

    return {
        id,
        name: String(name || "Player").slice(0, 18),
        isBot,
        x: position.x,
        z: position.z,
        rotation: 0,
        color: Math.floor(Math.random() * 0xffffff),
        alive: true,
        role: "crewmate",
        tasks: [],
        completedTasks: [],
        lastKill: 0,
        targetX: position.x,
        targetZ: position.z,
        nextAction: Date.now() + 1000
    };
}

function getRoom(socket) {
    const code = socket.data.roomCode;
    return code ? rooms.get(code) : null;
}

function getPlayer(room, id) {
    return room.players.get(id);
}

function publicPlayer(player) {
    return {
        id: player.id,
        name: player.name,
        isBot: player.isBot,
        x: player.x,
        z: player.z,
        rotation: player.rotation,
        color: player.color,
        alive: player.alive
    };
}

function roomSnapshot(room) {
    return {
        code: room.code,
        host: room.host,
        phase: room.phase,
        players: [...room.players.values()].map(publicPlayer),
        maxPlayers: MAX_PLAYERS,
        tasksDone: room.tasksDone,
        tasksTotal: room.tasksTotal,
        bodies: room.bodies.map(body => ({
            id: body.id,
            x: body.x,
            z: body.z
        }))
    };
}

function updateRoom(room) {
    io.to(room.code).emit("room-update", roomSnapshot(room));
}

function sendNotice(socket, message) {
    socket.emit("notice", { message });
}

function createRoom(socket, name) {
    const code = makeCode();
    const player = createPlayer(socket.id, name);

    const room = {
        code,
        host: socket.id,
        phase: "lobby",
        players: new Map([[socket.id, player]]),
        bodies: [],
        impostorCount: 1,
        tasksDone: 0,
        tasksTotal: 0,
        votes: new Map(),
        meetingTimer: null,
        botTimer: null
    };

    rooms.set(code, room);

    socket.join(code);
    socket.data.roomCode = code;

    updateRoom(room);

    return {
        success: true,
        code,
        playerId: socket.id
    };
}

function joinRoom(socket, code, name) {
    const room = rooms.get(String(code || "").toUpperCase());

    if (!room) {
        return {
            success: false,
            message: "Room not found."
        };
    }

    if (room.phase !== "lobby") {
        return {
            success: false,
            message: "This game has already started."
        };
    }

    if (room.players.size >= MAX_PLAYERS) {
        return {
            success: false,
            message: "Room is full."
        };
    }

    const player = createPlayer(socket.id, name);

    room.players.set(socket.id, player);

    socket.join(room.code);
    socket.data.roomCode = room.code;

    updateRoom(room);

    return {
        success: true,
        code: room.code,
        playerId: socket.id
    };
}

function addBots(room, amount) {
    if (room.phase !== "lobby") return 0;

    const available = MAX_PLAYERS - room.players.size;
    const count = Math.min(available, Math.max(0, amount));

    for (let i = 0; i < count; i++) {
        const id = `bot-${crypto.randomUUID()}`;
        const bot = createPlayer(
            id,
            `AI Player ${room.players.size + 1}`,
            true
        );

        room.players.set(id, bot);
    }

    updateRoom(room);
    return count;
}

function startGame(room) {
    if (room.phase !== "lobby") return false;

    const players = [...room.players.values()];

    if (players.length < MIN_PLAYERS) return false;

    const humans = players.filter(player => !player.isBot);

    if (humans.length === 0) return false;

    const impostorCount = players.length >= 8 ? 2 : 1;

    const shuffled = [...players].sort(() => Math.random() - 0.5);

    shuffled.forEach((player, index) => {
        player.role = index < impostorCount
            ? "impostor"
            : "crewmate";

        player.alive = true;
        player.completedTasks = [];
        player.tasks = player.role === "crewmate"
            ? makeTasks().slice(0, 5)
            : [];
        player.lastKill = 0;
    });

    room.phase = "playing";
    room.impostorCount = impostorCount;
    room.bodies = [];
    room.tasksDone = 0;
    room.tasksTotal = players
        .filter(player => player.role === "crewmate")
        .reduce((sum, player) => sum + player.tasks.length, 0);

    for (const player of players) {
        if (player.isBot) continue;

        io.to(player.id).emit("game-started", {
            role: player.role,
            tasksTotal: player.tasks.length,
            tasks: player.tasks
        });
    }

    updateRoom(room);
    startBotLoop(room);

    return true;
}

function alivePlayers(room) {
    return [...room.players.values()].filter(player => player.alive);
}

function checkWin(room) {
    if (room.phase !== "playing") return;

    const alive = alivePlayers(room);
    const impostors = alive.filter(player => player.role === "impostor");
    const crew = alive.filter(player => player.role === "crewmate");

    if (impostors.length === 0) {
        endGame(room, "crewmate", "All impostors have been eliminated.");
        return;
    }

    if (impostors.length >= crew.length) {
        endGame(room, "impostor", "The impostors have taken control.");
        return;
    }

    if (
        room.tasksTotal > 0 &&
        room.tasksDone >= room.tasksTotal
    ) {
        endGame(room, "crewmate", "All crew tasks have been completed.");
    }
}

function endGame(room, winner, reason) {
    if (room.phase === "ended") return;

    room.phase = "ended";
    clearInterval(room.botTimer);
    clearTimeout(room.meetingTimer);

    io.to(room.code).emit("game-ended", {
        winner,
        reason
    });

    updateRoom(room);
}

function movePlayer(room, player, x, z, rotation) {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;

    player.x = Math.max(-MAP_LIMIT, Math.min(MAP_LIMIT, x));
    player.z = Math.max(-MAP_LIMIT, Math.min(MAP_LIMIT, z));

    if (Number.isFinite(rotation)) {
        player.rotation = rotation;
    }

    io.to(room.code).emit("player-moved", {
        player: publicPlayer(player)
    });
}

function completeTask(room, player, taskId) {
    if (room.phase !== "playing") return;
    if (!player.alive || player.role !== "crewmate") return;

    const task = player.tasks.find(item => item.id === taskId);

    if (!task || player.completedTasks.includes(taskId)) return;

    const distance = Math.hypot(
        player.x - getTaskPosition(taskId).x,
        player.z - getTaskPosition(taskId).z
    );

    if (distance > 8) return;

    player.completedTasks.push(taskId);
    room.tasksDone++;

    io.to(room.code).emit("task-progress", {
        done: room.tasksDone,
        total: room.tasksTotal
    });

    updateRoom(room);
    checkWin(room);
}

function getTaskPosition(taskId) {
    const positions = [
        { x: -15, z: -13 },
        { x: 15, z: -13 },
        { x: -15, z: 13 },
        { x: 15, z: 13 },
        { x: 0, z: 0 }
    ];

    const index = Number(String(taskId).replace("task-", ""));
    return positions[index % positions.length] || positions[4];
}

function killPlayer(room, attacker, targetId) {
    if (room.phase !== "playing") return;
    if (!attacker.alive || attacker.role !== "impostor") return;

    const target = getPlayer(room, targetId);

    if (!target || !target.alive || target.role === "impostor") return;
    if (attacker.id === target.id) return;

    const distance = Math.hypot(
        attacker.x - target.x,
        attacker.z - target.z
    );

    if (distance > 3.5) return;

    if (Date.now() - attacker.lastKill < 15000) {
        return;
    }

    attacker.lastKill = Date.now();
    target.alive = false;

    room.bodies.push({
        id: target.id,
        x: target.x,
        z: target.z
    });

    io.to(room.code).emit("player-killed", {
        targetId: target.id
    });

    updateRoom(room);
    checkWin(room);
}

function startMeeting(room, caller) {
    if (room.phase !== "playing") return;

    room.phase = "meeting";
    room.votes.clear();

    clearInterval(room.botTimer);

    io.to(room.code).emit("meeting-started", {
        caller: caller.name,
        duration: 30
    });

    updateRoom(room);

    room.meetingTimer = setTimeout(() => {
        resolveMeeting(room);
    }, 30000);
}

function resolveMeeting(room) {
    if (room.phase !== "meeting") return;

    clearTimeout(room.meetingTimer);

    const eligible = alivePlayers(room);
    const voteCounts = new Map();

    for (const [voterId, targetId] of room.votes.entries()) {
        if (!targetId) continue;

        voteCounts.set(
            targetId,
            (voteCounts.get(targetId) || 0) + 1
        );
    }

    const ranked = [...voteCounts.entries()]
        .sort((a, b) => b[1] - a[1]);

    let ejected = null;
    let tied = false;
    let skipped = voteCounts.size === 0;

    if (ranked.length > 0) {
        if (ranked.length > 1 && ranked[0][1] === ranked[1][1]) {
            tied = true;
        } else {
            ejected = getPlayer(room, ranked[0][0]);

            if (ejected && ejected.alive) {
                ejected.alive = false;
            } else {
                ejected = null;
            }
        }
    }

    room.phase = "playing";
    room.bodies = [];

    io.to(room.code).emit("meeting-result", {
        ejected: ejected ? ejected.name : null,
        tied,
        skipped
    });

    updateRoom(room);

    checkWin(room);

    if (room.phase === "playing") {
        startBotLoop(room);
    }
}

/* =========================================
   AI PLAYER BEHAVIOUR
========================================= */

function moveBot(room, bot) {
    const dx = bot.targetX - bot.x;
    const dz = bot.targetZ - bot.z;
    const distance = Math.hypot(dx, dz);

    if (distance < 1.2 || Date.now() > bot.nextAction) {
        const position = randomPosition();

        bot.targetX = position.x;
        bot.targetZ = position.z;
        bot.nextAction = Date.now() + 2500 + Math.random() * 4000;
        return;
    }

    const speed = 0.11;

    bot.x += dx / distance * speed;
    bot.z += dz / distance * speed;
    bot.rotation = Math.atan2(dx, dz);
}

function botAction(room, bot) {
    if (!bot.alive || room.phase !== "playing") return;

    if (bot.role === "crewmate") {
        // AI crew members move around the station and complete tasks.
        const unfinished = bot.tasks.filter(
            task => !bot.completedTasks.includes(task.id)
        );

        if (unfinished.length > 0) {
            const task = unfinished[0];
            const position = getTaskPosition(task.id);

            bot.targetX = position.x;
            bot.targetZ = position.z;

            if (
                Math.hypot(bot.x - position.x, bot.z - position.z) < 2
            ) {
                bot.completedTasks.push(task.id);
                room.tasksDone++;

                io.to(room.code).emit("task-progress", {
                    done: room.tasksDone,
                    total: room.tasksTotal
                });
            }
        }

        return;
    }

    // AI impostors look for nearby crew players.
    const targets = alivePlayers(room).filter(
        player => player.role === "crewmate" && !player.isBot
    );

    if (targets.length === 0) return;

    const target = targets.sort((a, b) => {
        return Math.hypot(bot.x - a.x, bot.z - a.z) -
            Math.hypot(bot.x - b.x, bot.z - b.z);
    })[0];

    const distance = Math.hypot(
        bot.x - target.x,
        bot.z - target.z
    );

    if (distance < 3 && Date.now() - bot.lastKill > 15000) {
        killPlayer(room, bot, target.id);
    } else if (distance < 13) {
        bot.targetX = target.x;
        bot.targetZ = target.z;
    }
}

function startBotLoop(room) {
    clearInterval(room.botTimer);

    room.botTimer = setInterval(() => {
        if (room.phase !== "playing") return;

        for (const bot of room.players.values()) {
            if (!bot.isBot || !bot.alive) continue;

            moveBot(room, bot);
            botAction(room, bot);
        }

        io.to(room.code).emit("bots-moved", {
            players: [...room.players.values()]
                .filter(player => player.isBot)
                .map(publicPlayer)
        });

        checkWin(room);
    }, 250);
}

/* =========================================
   SOCKET CONNECTIONS
========================================= */

io.on("connection", socket => {
    console.log("Player connected:", socket.id);

    socket.on("create-room", (data, callback) => {
        const response = createRoom(
            socket,
            data?.name || "Player"
        );

        if (typeof callback === "function") {
            callback(response);
        }
    });

    socket.on("join-room", (data, callback) => {
        const response = joinRoom(
            socket,
            data?.code,
            data?.name
        );

        if (typeof callback === "function") {
            callback(response);
        }
    });

    socket.on("add-ai-players", data => {
        const room = getRoom(socket);

        if (!room || room.host !== socket.id) return;

        const amount = Number(data?.amount);

        if (!Number.isInteger(amount)) return;

        addBots(room, Math.min(14, Math.max(1, amount)));
    });

    socket.on("start-game", () => {
        const room = getRoom(socket);

        if (!room || room.host !== socket.id) return;

        if (!startGame(room)) {
            sendNotice(socket, "You need at least 4 players to start.");
        }
    });

    socket.on("player-move", data => {
        const room = getRoom(socket);
        if (!room || room.phase !== "playing") return;

        const player = getPlayer(room, socket.id);
        if (!player || !player.alive) return;

        movePlayer(
            room,
            player,
            Number(data?.x),
            Number(data?.z),
            Number(data?.rotation)
        );
    });

    socket.on("complete-task", data => {
        const room = getRoom(socket);
        if (!room) return;

        const player = getPlayer(room, socket.id);
        if (!player) return;

        completeTask(room, player, data?.taskId);
    });

    socket.on("kill-player", data => {
        const room = getRoom(socket);
        if (!room) return;

        const player = getPlayer(room, socket.id);
        if (!player) return;

        killPlayer(room, player, data?.targetId);
    });

    socket.on("report-body", () => {
        const room = getRoom(socket);
        if (!room || room.phase !== "playing") return;

        const player = getPlayer(room, socket.id);
        if (!player || !player.alive) return;

        const body = room.bodies.find(item => {
            return Math.hypot(
                player.x - item.x,
                player.z - item.z
            ) < 4;
        });

        if (!body) {
            sendNotice(socket, "No reportable body nearby.");
            return;
        }

        startMeeting(room, player);
    });

    socket.on("emergency-meeting", () => {
        const room = getRoom(socket);
        if (!room || room.phase !== "playing") return;

        const player = getPlayer(room, socket.id);
        if (!player || !player.alive) return;

        startMeeting(room, player);
    });

    socket.on("cast-vote", data => {
        const room = getRoom(socket);
        if (!room || room.phase !== "meeting") return;

        const player = getPlayer(room, socket.id);
        if (!player || !player.alive) return;
        if (room.votes.has(socket.id)) return;

        const targetId = data?.targetId || null;

        if (targetId) {
            const target = getPlayer(room, targetId);

            if (!target || !target.alive) return;
        }

        room.votes.set(socket.id, targetId);

        io.to(room.code).emit("vote-update", {
            votes: room.votes.size
        });

        const aliveHumans = alivePlayers(room)
            .filter(item => !item.isBot);

        if (room.votes.size >= aliveHumans.length) {
            resolveMeeting(room);
        }
    });

    socket.on("return-lobby", () => {
        const room = getRoom(socket);
        if (!room || room.host !== socket.id) return;

        clearInterval(room.botTimer);
        clearTimeout(room.meetingTimer);

        room.phase = "lobby";
        room.bodies = [];
        room.tasksDone = 0;
        room.tasksTotal = 0;
        room.votes.clear();

        for (const player of room.players.values()) {
            player.alive = true;
            player.role = "crewmate";
            player.tasks = [];
            player.completedTasks = [];
        }

        updateRoom(room);
    });

    socket.on("disconnect", () => {
        const room = getRoom(socket);
        if (!room) return;

        room.players.delete(socket.id);

        if (room.host === socket.id) {
            const nextHost = [...room.players.values()]
                .find(player => !player.isBot);

            room.host = nextHost ? nextHost.id : null;
        }

        if (room.players.size === 0) {
            clearInterval(room.botTimer);
            clearTimeout(room.meetingTimer);
            rooms.delete(room.code);
        } else {
            updateRoom(room);

            if (room.phase === "playing") {
                checkWin(room);
            }
        }
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`SPACE MYSTERY running on port ${PORT}`);
});
