# SPACE MYSTERY

A browser-based 3D multiplayer social-deduction starter game for phones and laptops.

## Included
- Three.js third-person 3D spaceship scene
- Responsive desktop keyboard and mobile joystick controls
- Socket.IO online rooms with six-character codes
- Up to 15 players per room
- Host-controlled match start (minimum 4 players)
- Crewmate and impostor roles
- Task progress, proximity-based elimination, body reports, emergency meetings and voting
- Render deployment configuration and health endpoint

## Run locally
1. Install Node.js 20 or newer.
2. Open a terminal in this folder.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

For testing multiplayer locally, open the URL in multiple browser tabs or devices on the same network (use the computer's local IP for other devices).

## Deploy to Render
1. Push this folder to a GitHub repository.
2. In Render, choose **New + → Blueprint** and connect the repository.
3. Render reads `render.yaml`, installs dependencies and runs `npm start`.
4. Open the deployed URL on your phone and laptop.

## Notes
- This is a playable first full-game build, not a finished commercial clone.
- Multiplayer rooms are stored in server memory and reset when the service restarts or redeploys. A single Render instance is recommended for this version.
- The game uses a Three.js module loaded from jsDelivr, so clients need internet access.
- The current 3D environment and tasks are original, simplified gameplay assets. More maps, animations, cosmetics, audio, and hardened anti-cheat can be added in later versions.
