
"use strict";

/* =========================================
   SPACE MYSTERY - MAIN GAME ENGINE
   Multiplayer + AI + 3D + Mobile Controls
========================================= */

const socket = io();

const $ = (id) => document.getElementById(id);

let myId = null;
let myRole = "crewmate";
let roomCode = "";
let roomData = null;
let gameStarted = false;
let myTasks = [];
let completedTasks = new Set();

let scene;
let camera;
let renderer;
let clock;
let worldReady = false;

let playerObjects = new Map();
let taskObjects = [];
let bodyObjects = [];

let moveDirection = { x: 0, z: 0 };
let keys = {};
let lastMoveSent = 0;
let selectedVote = null;

const PLAYER_SPEED = 5;
const MAP_SIZE = 45;
const COLORS = [
    0xff4655, 0x2589ff, 0xffd43b, 0x36d98b,
    0xa855f7, 0xff8b35, 0x20d9d2, 0xf5f5f5,
    0xff65c5, 0x9caaaf, 0x8b5a2b, 0x75e8ff,
    0x91dc42, 0xffa1a1, 0x7777ff
];

/* =========================================
   UI HELPERS
========================================= */

function showScreen(screenId) {
    document.querySelectorAll(".screen").forEach(screen => {
        screen.classList.add("hidden");
    });

    const screen = $(screenId);
    if (screen) screen.classList.remove("hidden");
}

function notify(message) {
    let box = $("notification");

    if (!box) {
        box = document.createElement("div");
        box.id = "notification";
        document.body.appendChild(box);
    }

    box.textContent = message;
    box.classList.remove("hidden");

    clearTimeout(notify.timer);
    notify.timer = setTimeout(() => {
        box.classList.add("hidden");
    }, 2800);
}

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
}

function setButtonEnabled(id, enabled) {
    const button = $(id);
    if (button) button.disabled = !enabled;
}

/* =========================================
   MENU AND ROOM CONNECTION
========================================= */

function getPlayerName() {
    const input = $("playerName");
    const name = input ? input.value.trim() : "";

    return name || "Player";
}

function createRoom() {
    socket.emit("create-room", {
        name: getPlayerName()
    }, response => {
        handleRoomResponse(response);
    });
}

function joinRoom() {
    const input = $("roomCodeInput");
    const code = input ? input.value.trim().toUpperCase() : "";

    if (!code) {
        notify("Enter a room code first.");
        return;
    }

    socket.emit("join-room", {
        name: getPlayerName(),
        code
    }, response => {
        handleRoomResponse(response);
    });
}

function handleRoomResponse(response) {
    if (!response || !response.success) {
        notify(response?.message || "Unable to enter room.");
        return;
    }

    myId = response.playerId;
    roomCode = response.code;

    setText("roomCodeDisplay", roomCode);
    showScreen("lobbyScreen");

    notify("Connected to room " + roomCode);
}

function leaveRoom() {
    socket.disconnect();
    window.location.reload();
}

/* =========================================
   LOBBY AND AI PLAYERS
========================================= */

function addAI(amount) {
    if (!roomCode) return;

    socket.emit("add-ai-players", {
        amount: Number(amount)
    });
}

function updateLobby(data) {
    roomData = data;

    if (data.code) {
        roomCode = data.code;
        setText("roomCodeDisplay", data.code);
    }

    const count = data.players?.length || 0;
    setText("playerCount", count + " / " + (data.maxPlayers || 15));

    const list = $("playerList");

    if (list) {
        list.innerHTML = "";

        (data.players || []).forEach(player => {
            const item = document.createElement("div");
            item.className = "player-item";

            const name = document.createElement("span");
            name.className = "player-name";
            name.textContent = player.name || "Player";

            const tag = document.createElement("span");
            tag.className = "player-tag";

            if (player.id === data.host) {
                tag.textContent = "HOST";
            } else if (player.isBot) {
                tag.textContent = "AI PLAYER";
            } else {
                tag.textContent = "PLAYER";
            }

            item.append(name, tag);
            list.appendChild(item);
        });
    }

    const startButton = $("startGameBtn");

    if (startButton) {
        startButton.disabled =
            data.phase !== "lobby" ||
            data.host !== myId ||
            count < 4;
    }

    const addButton = $("addAIButton");

    if (addButton) {
        addButton.disabled =
            data.phase !== "lobby" ||
            data.host !== myId ||
            count >= (data.maxPlayers || 15);
    }

    if (data.phase === "playing") {
        showScreen("gameScreen");
    }
}

function startGame() {
    if (!roomCode) return;

    socket.emit("start-game");
}

/* =========================================
   THREE.JS LOADER
========================================= */

function loadThreeJS() {
    return new Promise((resolve, reject) => {
        if (window.THREE) {
            resolve();
            return;
        }

        const script = document.createElement("script");
        script.src =
            "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";

        script.onload = resolve;
        script.onerror = () => reject(
            new Error("Three.js could not be loaded.")
        );

        document.head.appendChild(script);
    });
}

/* =========================================
   3D WORLD CREATION
========================================= */

async function createWorld() {
    if (worldReady) return;

    const container = $("gameCanvasContainer");

    if (!container) {
        console.error("Missing gameCanvasContainer.");
        return;
    }

    try {
        await loadThreeJS();
    } catch (error) {
        notify("3D engine failed to load. Check your internet connection.");
        console.error(error);
        return;
    }

    const THREE = window.THREE;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050a16);
    scene.fog = new THREE.Fog(0x050a16, 35, 95);

    camera = new THREE.PerspectiveCamera(
        65,
        container.clientWidth / container.clientHeight,
        0.1,
        150
    );

    camera.position.set(0, 9, 12);

    renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance"
    });

    renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, 1.7)
    );

    renderer.setSize(
        container.clientWidth,
        container.clientHeight
    );

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    renderer.outputEncoding = THREE.sRGBEncoding;

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    clock = new THREE.Clock();

    createLighting();
    createFloor();
    createSpaceStation();
    createTasks();

    worldReady = true;

    window.addEventListener("resize", resizeWorld);

    animate();
}

function createLighting() {
    const THREE = window.THREE;

    const ambient = new THREE.HemisphereLight(
        0x9bcaff,
        0x111827,
        1.5
    );

    scene.add(ambient);

    const mainLight = new THREE.DirectionalLight(
        0xffffff,
        2
    );

    mainLight.position.set(-12, 22, 10);
    mainLight.castShadow = true;

    scene.add(mainLight);

    const blueLight = new THREE.PointLight(
        0x007bff,
        35,
        35
    );

    blueLight.position.set(0, 5, 0);
    scene.add(blueLight);
}

function createFloor() {
    const THREE = window.THREE;

    const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE),
        new THREE.MeshStandardMaterial({
            color: 0x17283b,
            roughness: 0.85,
            metalness: 0.15
        })
    );

    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const grid = new THREE.GridHelper(
        MAP_SIZE,
        45,
        0x087a9a,
        0x24445b
    );

    grid.position.y = 0.025;
    scene.add(grid);
}

function createRoomBox(x, z, width, depth, color) {
    const THREE = window.THREE;

    const material = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.7,
        metalness: 0.25
    });

    const wallHeight = 3.5;
    const wallThickness = 0.35;

    const walls = [
        [x, z - depth / 2, width, wallThickness],
        [x, z + depth / 2, width, wallThickness],
        [x - width / 2, z, wallThickness, depth],
        [x + width / 2, z, wallThickness, depth]
    ];

    walls.forEach(([wx, wz, w, d]) => {
        const wall = new THREE.Mesh(
            new THREE.BoxGeometry(w, wallHeight, d),
            material
        );

        wall.position.set(wx, wallHeight / 2, wz);
        wall.castShadow = true;
        wall.receiveShadow = true;
        scene.add(wall);
    });

    const panel = new THREE.Mesh(
        new THREE.BoxGeometry(width - 0.7, 0.08, depth - 0.7),
        new THREE.MeshStandardMaterial({
            color: 0x1b3852,
            metalness: 0.5,
            roughness: 0.4
        })
    );

    panel.position.set(x, 0.08, z);
    scene.add(panel);
}

function createStationDecoration(x, z, color) {
    const THREE = window.THREE;

    const object = new THREE.Group();

    const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.8, 0.35, 16),
        new THREE.MeshStandardMaterial({
            color: 0x263d58,
            metalness: 0.7,
            roughness: 0.3
        })
    );

    base.position.y = 0.18;
    object.add(base);

    const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.34, 16, 12),
        new THREE.MeshStandardMaterial({
            color,
            emissive: color,
            emissiveIntensity: 0.65
        })
    );

    core.position.y = 0.65;
    object.add(core);

    object.position.set(x, 0, z);
    scene.add(object);
}

function createSpaceStation() {
    // Central command area
    createRoomBox(0, 0, 13, 11, 0x27435d);

    // Four station sections
    createRoomBox(-15, -13, 11, 9, 0x253b55);
    createRoomBox(15, -13, 11, 9, 0x263b52);
    createRoomBox(-15, 13, 11, 9, 0x263b52);
    createRoomBox(15, 13, 11, 9, 0x253b55);

    // Connecting corridors
    const THREE = window.THREE;

    const corridors = [
        [-8, 0, 4, 5, 0x1c344b],
        [8, 0, 4, 5, 0x1c344b],
        [0, -7, 5, 4, 0x1c344b],
        [0, 7, 5, 4, 0x1c344b]
    ];

    corridors.forEach(([x, z, w, d, color]) => {
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(w, 0.12, d),
            new THREE.MeshStandardMaterial({
                color,
                metalness: 0.5,
                roughness: 0.5
            })
        );

        mesh.position.set(x, 0.1, z);
        scene.add(mesh);
    });

    createStationDecoration(0, 0, 0x00eaff);
    createStationDecoration(-15, -13, 0x36f5a2);
    createStationDecoration(15, -13, 0xa855f7);
    createStationDecoration(-15, 13, 0xffc45e);
    createStationDecoration(15, 13, 0xff4565);
}

/* =========================================
   TASK OBJECTS
========================================= */

function createTasks() {
    const positions = [
        [-15, -13],
        [15, -13],
        [-15, 13],
        [15, 13],
        [0, 0]
    ];

    positions.forEach((position, index) => {
        const object = createTaskMarker(
            position[0],
            position[1],
            index
        );

        taskObjects.push(object);
    });
}

function createTaskMarker(x, z, index) {
    const THREE = window.THREE;

    const group = new THREE.Group();

    const base = new THREE.Mesh(
        new THREE.BoxGeometry(1.3, 1.1, 0.8),
        new THREE.MeshStandardMaterial({
            color: 0x203a54,
            metalness: 0.65,
            roughness: 0.3
        })
    );

    base.position.y = 0.55;
    group.add(base);

    const screen = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.55, 0.08),
        new THREE.MeshStandardMaterial({
            color: 0x00bde8,
            emissive: 0x007b9a,
            emissiveIntensity: 0.8
        })
    );

    screen.position.set(0, 0.75, 0.43);
    group.add(screen);

    group.position.set(x, 0, z);
    group.userData.taskIndex = index;

    scene.add(group);

    return group;
}

/* =========================================
   PLAYER MODEL
========================================= */

function createPlayerModel(color) {
    const THREE = window.THREE;

    const group = new THREE.Group();

    const bodyMaterial = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.45,
        metalness: 0.2
    });

    const body = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.55, 0.65, 5, 10),
        bodyMaterial
    );

    body.position.y = 0.9;
    body.castShadow = true;
    group.add(body);

    const visor = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 18, 12),
        new THREE.MeshStandardMaterial({
            color: 0x83e8ff,
            metalness: 0.75,
            roughness: 0.12,
            emissive: 0x103b58,
            emissiveIntensity: 0.5
        })
    );

    visor.scale.set(1, 0.65, 0.42);
    visor.position.set(0, 1.2, 0.46);
    group.add(visor);

    const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.7, 0.35),
        bodyMaterial
    );

    pack.position.set(0, 0.9, -0.48);
    group.add(pack);

    const shadow = new THREE.Mesh(
        new THREE.CircleGeometry(0.7, 20),
        new THREE.MeshBasicMaterial({
            color: 0x000000,
            transparent: true,
            opacity: 0.25
        })
    );

    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    group.add(shadow);

    return group;
}

function getPlayerColor(player) {
    if (typeof player.color === "number") {
        return player.color;
    }

    if (typeof player.color === "string") {
        const parsed = Number(player.color.replace("#", "0x"));
        if (!Number.isNaN(parsed)) return parsed;
    }

    const index = Math.abs(
        String(player.id || player.name || "0")
            .split("")
            .reduce((sum, char) => sum + char.charCodeAt(0), 0)
    ) % COLORS.length;

    return COLORS[index];
}

function updatePlayerModel(player) {
    if (!scene || !player || !player.id) return;

    let object = playerObjects.get(player.id);

    if (!object) {
        object = createPlayerModel(getPlayerColor(player));
        scene.add(object);
        playerObjects.set(player.id, object);
    }

    object.position.x = Number(player.x) || 0;
    object.position.z = Number(player.z) || 0;

    if (typeof player.rotation === "number") {
        object.rotation.y = player.rotation;
    }

    object.visible = player.alive !== false;

    object.userData.playerId = player.id;
}

function syncPlayers(players) {
    if (!worldReady) return;

    const activeIds = new Set();

    (players || []).forEach(player => {
        activeIds.add(player.id);
        updatePlayerModel(player);
    });

    for (const [id, object] of playerObjects.entries()) {
        if (!activeIds.has(id)) {
            scene.remove(object);
            playerObjects.delete(id);
        }
    }
}

/* =========================================
   CAMERA AND RENDER LOOP
========================================= */

function animate() {
    if (!worldReady) return;

    requestAnimationFrame(animate);

    const delta = Math.min(clock.getDelta(), 0.05);

    const me = playerObjects.get(myId);

    if (me) {
        const target = new window.THREE.Vector3(
            me.position.x,
            8,
            me.position.z + 10
        );

        camera.position.lerp(target, 0.08);

        camera.lookAt(
            me.position.x,
            me.position.y + 0.5,
            me.position.z
        );
    }

    taskObjects.forEach((task, index) => {
        if (!completedTasks.has(index)) {
            task.rotation.y += delta * 0.3;
        }
    });

    renderer.render(scene, camera);
}

function resizeWorld() {
    if (!renderer || !camera) return;

    const container = $("gameCanvasContainer");

    if (!container) return;

    camera.aspect =
        container.clientWidth / container.clientHeight;

    camera.updateProjectionMatrix();

    renderer.setSize(
        container.clientWidth,
        container.clientHeight
    );
}

/* =========================================
   MOVEMENT - KEYBOARD
========================================= */

window.addEventListener("keydown", event => {
    keys[event.key.toLowerCase()] = true;

    if (
        ["w", "a", "s", "d", "arrowup",
         "arrowdown", "arrowleft", "arrowright", " "]
            .includes(event.key.toLowerCase())
    ) {
        event.preventDefault();
    }
});

window.addEventListener("keyup", event => {
    keys[event.key.toLowerCase()] = false;
});

function getKeyboardDirection() {
    let x = 0;
    let z = 0;

    if (keys.w || keys.arrowup) z -= 1;
    if (keys.s || keys.arrowdown) z += 1;
    if (keys.a || keys.arrowleft) x -= 1;
    if (keys.d || keys.arrowright) x += 1;

    return { x, z };
}

function updateMovement() {
    if (!gameStarted || !myId) return;

    const keyboard = getKeyboardDirection();

    let x = keyboard.x + moveDirection.x;
    let z = keyboard.z + moveDirection.z;

    const length = Math.hypot(x, z);

    if (length > 1) {
        x /= length;
        z /= length;
    }

    if (Math.abs(x) < 0.05 && Math.abs(z) < 0.05) {
        return;
    }

    const me = playerObjects.get(myId);

    if (me) {
        me.position.x += x * PLAYER_SPEED * 0.016;
        me.position.z += z * PLAYER_SPEED * 0.016;

        me.position.x = Math.max(-21, Math.min(21, me.position.x));
        me.position.z = Math.max(-21, Math.min(21, me.position.z));

        me.rotation.y = Math.atan2(x, z);
    }

    const now = Date.now();

    if (now - lastMoveSent > 65 && me) {
        lastMoveSent = now;

        socket.emit("player-move", {
            x: me.position.x,
            z: me.position.z,
            rotation: me.rotation.y
        });
    }
}

setInterval(updateMovement, 16);

/* =========================================
   MOBILE JOYSTICK
========================================= */

function setupJoystick() {
    const area = $("joystickArea");
    const knob = $("joystickKnob");

    if (!area || !knob) return;

    let activePointer = null;

    function moveJoystick(event) {
        const rect = area.getBoundingClientRect();

        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        let dx = event.clientX - centerX;
        let dy = event.clientY - centerY;

        const maxDistance = rect.width * 0.32;
        const distance = Math.hypot(dx, dy);

        if (distance > maxDistance) {
            dx = dx / distance * maxDistance;
            dy = dy / distance * maxDistance;
        }

        knob.style.transform =
            `translate(${dx}px, ${dy}px)`;

        moveDirection.x = dx / maxDistance;
        moveDirection.z = dy / maxDistance;
    }

    area.addEventListener("pointerdown", event => {
        activePointer = event.pointerId;
        area.setPointerCapture(activePointer);
        moveJoystick(event);
    });

    area.addEventListener("pointermove", event => {
        if (event.pointerId !== activePointer) return;
        moveJoystick(event);
    });

    function resetJoystick() {
        activePointer = null;
        moveDirection = { x: 0, z: 0 };
        knob.style.transform = "translate(0px, 0px)";
    }

    area.addEventListener("pointerup", resetJoystick);
    area.addEventListener("pointercancel", resetJoystick);
}

/* =========================================
   TASK SYSTEM
========================================= */

function showTasks(tasks) {
    myTasks = Array.isArray(tasks) ? tasks : [];

    const list = $("taskList");
    if (!list) return;

    list.innerHTML = "";

    myTasks.forEach((task, index) => {
        const item = document.createElement("div");

        item.textContent =
            "□ " + (task.name || "Station Task");

        item.dataset.taskIndex = index;

        list.appendChild(item);
    });

    updateTaskProgress();
}

function updateTaskProgress(done, total) {
    const progress = $("taskProgress");

    if (!progress) return;

    let percentage = 0;

    if (typeof done === "number" && typeof total === "number" && total > 0) {
        percentage = (done / total) * 100;
    } else if (myTasks.length > 0) {
        percentage =
            (completedTasks.size / myTasks.length) * 100;
    }

    progress.style.width =
        Math.max(0, Math.min(100, percentage)) + "%";
}

function completeNearbyTask() {
    if (!gameStarted) return;

    if (myRole === "impostor") {
        tryKillNearbyPlayer();
        return;
    }

    const me = playerObjects.get(myId);

    if (!me) return;

    let nearestIndex = -1;
    let nearestDistance = Infinity;

    taskObjects.forEach((task, index) => {
        const distance = me.position.distanceTo(task.position);

        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestIndex = index;
        }
    });

    if (nearestIndex === -1 || nearestDistance > 3.5) {
        notify("Move closer to a task station.");
        return;
    }

    if (completedTasks.has(nearestIndex)) {
        notify("This station is already completed.");
        return;
    }

    const task = myTasks[nearestIndex];

    socket.emit("complete-task", {
        taskId: task?.id
    });

    completedTasks.add(nearestIndex);

    const listItem = $("taskList")?.children[nearestIndex];

    if (listItem) {
        listItem.textContent =
            "✓ " + (task?.name || "Station Task");
    }

    updateTaskProgress();

    notify("Task completed.");
}

/* =========================================
   IMPOSTOR ACTION
========================================= */

function tryKillNearbyPlayer() {
    const me = playerObjects.get(myId);

    if (!me) return;

    let targetId = null;
    let nearestDistance = Infinity;

    for (const [id, object] of playerObjects.entries()) {
        if (id === myId || !object.visible) continue;

        const distance = me.position.distanceTo(object.position);

        if (distance < nearestDistance) {
            nearestDistance = distance;
            targetId = id;
        }
    }

    if (!targetId || nearestDistance > 3.2) {
        notify("No player nearby.");
        return;
    }

    socket.emit("kill-player", {
        targetId
    });
}

/* =========================================
   REPORT AND EMERGENCY
========================================= */

function reportBody() {
    if (!gameStarted) return;

    socket.emit("report-body");
}

function callEmergency() {
    if (!gameStarted) return;

    socket.emit("emergency-meeting");
}

/* =========================================
   MEETING AND VOTING
========================================= */

function startMeeting(data) {
    gameStarted = false;

    showScreen("meetingScreen");

    setText(
        "meetingTimer",
        "Discuss and vote. Meeting called by " +
        (data.caller || "a player")
    );

    renderVotingPlayers();

    notify("Meeting started!");
}

function renderVotingPlayers() {
    const container = $("votingPlayers");

    if (!container || !roomData) return;

    container.innerHTML = "";

    (roomData.players || []).forEach(player => {
        if (!player.alive) return;
        if (player.id === myId) return;

        const button = document.createElement("button");

        button.className = "vote-player";
        button.textContent = player.name || "Player";

        button.addEventListener("click", () => {
            selectedVote = player.id;

            container.querySelectorAll(".vote-player")
                .forEach(item => item.classList.remove("selected"));

            button.classList.add("selected");

            socket.emit("cast-vote", {
                targetId: selectedVote
            });

            notify("Vote submitted.");
        });

        container.appendChild(button);
    });
}

function skipVote() {
    socket.emit("cast-vote", {
        targetId: null
    });

    notify("Vote skipped.");
}

function meetingResult(data) {
    if (data.tied) {
        notify("Voting ended in a tie.");
    } else if (data.skipped) {
        notify("Nobody was ejected.");
    } else if (data.ejected) {
        notify("A player was ejected.");
    }

    selectedVote = null;
}

/* =========================================
   GAME END
========================================= */

function endGame(data) {
    gameStarted = false;

    showScreen("endScreen");

    const impostorsWon = data.winner === "impostor";

    setText(
        "endIcon",
        impostorsWon ? "☠" : "🚀"
    );

    setText(
        "endTitle",
        impostorsWon ? "IMPOSTORS WIN" : "CREWMATES WIN"
    );

    setText(
        "endReason",
        data.reason || "The mission has ended."
    );
}

function returnToLobby() {
    socket.emit("return-lobby");
    gameStarted = false;
    completedTasks.clear();

    showScreen("lobbyScreen");
}

/* =========================================
   SERVER EVENTS
========================================= */

socket.on("connect", () => {
    console.log("Connected to SPACE MYSTERY server.");
});

socket.on("disconnect", () => {
    notify("Connection lost. Refresh to reconnect.");
});

socket.on("notice", data => {
    notify(
        typeof data === "string"
            ? data
            : data?.message || "Game update"
    );
});

socket.on("room-update", data => {
    updateLobby(data);

    if (data.phase === "playing") {
        showScreen("gameScreen");
        createWorld().then(() => {
            syncPlayers(data.players);
        });
    }

    if (data.phase === "lobby") {
        gameStarted = false;
        showScreen("lobbyScreen");
    }

    if (data.phase === "meeting") {
        startMeeting({
            caller: "Player"
        });
    }

    if (worldReady && data.players) {
        syncPlayers(data.players);
    }

    if (typeof data.tasksDone === "number") {
        updateTaskProgress(
            data.tasksDone,
            data.tasksTotal || 0
        );
    }
});

socket.on("game-started", async data => {
    myRole = data.role || "crewmate";
    gameStarted = true;

    completedTasks.clear();

    setText(
        "roleDisplay",
        myRole.toUpperCase()
    );

    if (myRole === "impostor") {
        setText("roleDisplay", "IMPOSTOR");
    }

    showTasks(data.tasks || []);

    showScreen("gameScreen");

    await createWorld();

    if (roomData?.players) {
        syncPlayers(roomData.players);
    }

    notify("Mission started!");
});

socket.on("bots-moved", data => {
    if (!worldReady) return;

    const players = Array.isArray(data)
        ? data
        : data?.players || [];

    players.forEach(player => {
        updatePlayerModel(player);
    });
});

socket.on("player-moved", data => {
    if (!worldReady || !data) return;

    const player = data.player || data;

    if (player.id) {
        updatePlayerModel(player);
    }
});

socket.on("player-killed", data => {
    if (!worldReady || !data) return;

    const playerId = data.targetId || data.playerId;
    const object = playerObjects.get(playerId);

    if (object) {
        object.visible = false;
    }

    notify("A player has been eliminated.");
});

socket.on("task-progress", data => {
    if (!data) return;

    updateTaskProgress(
        data.done ?? data.tasksDone,
        data.total ?? data.tasksTotal
    );
});

socket.on("meeting-started", data => {
    startMeeting(data || {});
});

socket.on("vote-update", data => {
    if (!data) return;

    setText(
        "meetingTimer",
        "Votes received: " + (data.votes || 0)
    );
});

socket.on("meeting-result", data => {
    meetingResult(data || {});

    setTimeout(() => {
        if (roomData?.phase === "playing") {
            showScreen("gameScreen");
            gameStarted = true;
        }
    }, 1800);
});

socket.on("game-ended", data => {
    endGame(data || {});
});

/* =========================================
   BUTTON CONNECTIONS
========================================= */

function bindButton(id, callback) {
    const element = $(id);

    if (element) {
        element.addEventListener("click", callback);
    }
}

bindButton("createRoomBtn", createRoom);
bindButton("joinRoomBtn", joinRoom);
bindButton("startGameBtn", startGame);
bindButton("leaveRoomBtn", leaveRoom);
bindButton("addAIButton", () => addAI(2));

bindButton("interactButton", completeNearbyTask);
bindButton("reportButton", reportBody);
bindButton("emergencyButton", callEmergency);

bindButton("skipVoteBtn", skipVote);
bindButton("returnLobbyBtn", returnToLobby);

// Optional AI amount buttons.
document.querySelectorAll("[data-ai-count]").forEach(button => {
    button.addEventListener("click", () => {
        addAI(button.dataset.aiCount);
    });
});

/* =========================================
   INITIALIZATION
========================================= */

setupJoystick();

showScreen("mainMenu");

console.log("SPACE MYSTERY game client loaded.");
