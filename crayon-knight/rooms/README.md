# Crayon Knight · Rooms for two to five players

Run commands in PowerShell from the `crayon-knight` game directory with Node.js 22.19 or newer. On a fresh checkout, install the game's dependencies and run `npm.cmd --prefix rooms ci`.

## Playtest on phones over Wi-Fi

Use this mode on a trusted private network. Stop anything using port 8888 first. The game and the local Worker use the same address. No Supabase account or Netlify login is needed.

```powershell
npm.cmd --prefix rooms run lan
```

1. Wait for **LAN playtest ready**. Open the printed `http://<PC-IP>:8888` address on the PC and each phone. Use landscape mode. Each browser profile gets one temporary player. Tabs in the same profile share that identity.
2. On the PC choose **Multiplayer → Create Room**. On each phone choose **Multiplayer**, enter the eight-character code and tap **Join** within five minutes.
3. With two to five players, tap **Ready** on every device, then **Start Game** on the host. Keep the host tab visible. Move, jump, send chat and compare the positions after everyone stops.
4. Stop with Ctrl+C. This command builds once. Restart it after editing code.

If it selects a VPN or a different adapter, run `ipconfig` and pass the PC's Wi-Fi IPv4 address, for example `npm.cmd --prefix rooms run lan -- 192.168.1.25`. Both devices must be able to reach each other. Check guest network isolation and allow Node through Windows Firewall on private networks for TCP 8888 if needed.

LAN mode serves a compiled game with disposable identities over HTTP and WS. It has no account sign-in or cloud saves. Do not port-forward it or use it on public networks. For real local accounts, use `npm.cmd --prefix rooms run dev` at `http://localhost:8888`. The regular Vite command alone serves only the game.

## Phase 6.4 · Shared exploration

- One host simulates movement and elevation. Blue is the host. Red, Purple, Yellow and Black are guest seats. Lobby changes reset readiness and leave existing players in their colors. The host can remove a specific guest.
- Guests send movement and jump requests at 20 Hz. The host sends snapshots at about 12 Hz with processed input and jump IDs. Each guest interpolates those snapshots and follows its own knight. The Worker limits gameplay traffic separately to 40 messages per second per socket.
- The host streams colliders around all knights. Chat, pause and lost focus stop local input. Losing a player during loading or play closes the run. Start a fresh room to play again. Combat and progression remain solo features.

## Phase 6.3.2 · Duplicate messages and chat limits

Start or restart `npm.cmd --prefix rooms run dev` and reload both browsers. Connect two accounts using the [private room demo](http://localhost:8888/tests/rooms.html).

1. Send six short messages from Chrome within ten seconds. Both players should receive messages 1–5. Only Chrome should see the warning on the sixth attempt.
2. Reply from Brave. Both players should receive message 6 on their existing sockets.
3. Wait ten seconds and send again from Chrome. Both players should see message 7 and the warning should clear.

Each `chat.send` includes a positive, increasing `clientMessageId` per socket. The Worker ignores repeated or older accepted IDs. It assigns a separate room-wide ID to each accepted message. Each seat can send five messages of up to 200 Unicode code points per rolling ten seconds. Invalid or rate-limited chat gets a private `chat.error` response. The general ten-message limit still counts non-gameplay attempts except leave, including duplicates, pings and rejected chat. Exceeding that limit closes the socket.

## Phase 6.2.9 · Lobby integration verification

Run these checks from the game directory.

```powershell
npm.cmd --prefix rooms test
node --test --test-reporter=spec tests/*.test.mjs
npm.cmd run build
```

The room tests race two guests for one seat, reject unsupported protocol versions, and check that repeated Ready and Start requests produce one transition. Three guest rejoins must preserve the room ID and seed, reset both ready flags and deliver each update once. The Phaser tests check that closing each lobby sends one leave and removes its event listeners.

1. Follow the Chrome and Brave setup below. Before joining, try an invalid invite code. Brave should show an error and allow another attempt.
2. Join, ready both players, then close Brave's lobby. Chrome should show only the host, unready. Rejoin with the same code. Both players should be unready. Repeat the leave and rejoin two more times within the five-minute invite lifetime.
3. Ready both players again and double-click **Start Game**. Each browser should enter the same world once and keep its original socket. Close Brave's tab and check that Chrome returns to the menu with **Guest left the game.**
4. Open a fresh lobby in each browser and join again. Close Chrome's tab. Brave should show **Host closed the room.** Start a solo game and check that it has no active room.

## Phase 6.2.7 · Check the Phaser lobby and host start

1. Start `npm.cmd --prefix rooms run dev` and open [the game](http://localhost:8888/) in Chrome and Brave. Restart this command after changing `rooms/room.ts`. The local Worker loads its compiled code at startup.
2. Sign in with two profiles that have different names and avatars. In Chrome, choose **Multiplayer → Create Room**. Check the host avatar, **HOST (You)** and the waiting guest row.
3. In Brave, join with the eight-character code. Both browsers should show the same two profiles, host first, and mark only their own row with **(You)**.
4. Click **Ready** in Chrome, then Brave. Both browsers should show the same row statuses and advance from 0/2 to 1/2 to 2/2. The lobby stays open. Click **Unready** in Chrome and check that only the host changes, then ready up again.
5. Close Brave's lobby. Chrome should clear the guest name and avatar, reset the host to **NOT READY** and disable **Ready**. Rejoin and check that both players start unready. Close Chrome's lobby and check that Brave shows **Host closed the room.**
6. Create a fresh room and rejoin. Only the host should see **Start Game**. Ready both players, then unready one and confirm that Start becomes disabled. Ready up again and double-click **Start Game** in Chrome.
7. Both browsers should enter the same seeded terrain once, keeping their original room sockets. The two local knights start one tile apart, with no initial shield pickup. Each browser shows both knights and follows its own.
8. Return to the main menu from either pause screen. The other player should return to the menu with a disconnect message. A new solo game should have a fresh seed.

## Phase 6.1.4 · Connect Chrome and Brave

1. Run `npm.cmd --prefix rooms run dev` once. Wait for Netlify to report port 8888. Use the same server for both browsers.
2. In Chrome and Brave, sign in to [the local game](http://localhost:8888/) with different accounts that have saved usernames. Open [Private Room](http://localhost:8888/tests/rooms.html) in each browser.
3. In Chrome, click **Create Room**. Keep the tab open. Copy the eight-character code shown under the seed.
4. In Brave, enter that code and click **Join** within five minutes. Each browser obtains and uses its own 30-second ticket automatically. Both should show **2/5 players**, the same room ID and seed, and opposite roles.
5. Send a short message in each direction. Record the connection and round-trip times in each browser. Connection time runs from the button click to the first authenticated room state. Round-trip time measures a ping and pong over that socket.
6. Click **Leave** in Brave. Chrome should return to **1/5 players**. Rejoin with the same code before it expires. Leave in Chrome and confirm Brave returns to the room controls.

The Phaser test page runs only on the development server. The localhost test measures loopback latency. Repeat on home Wi-Fi and mobile data using a hosted HTTPS build and WSS service before comparing network performance.

### Connection boundaries

- The Worker accepts upgrades only from its exact `GAME_ORIGIN`. Local development uses `http://localhost:8888` and a loopback socket. A hosted service requires HTTPS and WSS.
- The first frame must contain `room.auth` and the single-use ticket within five seconds. The socket URL holds only an opaque routing ID. Keep tickets out of URLs, storage, screenshots and logs. See the [OWASP WebSocket guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html).
- The Worker requires numeric `protocolVersion: 6` and `generatorVersion: 1` in `room.auth`. Missing or unsupported versions release the reservation and close the socket with code `4406` before any room data is sent. All players check these versions on every `room.state`, including the transition to gameplay.
- The host sends `room.start` with a distinct spawn for each connected role. The Worker checks integer tile coordinates from −96 to 96. Each tile after the first must share an edge with a previous tile. Every client verifies the group against its seed before using the tile centers.
- Lobby states omit `runId`. When at least two players are connected and everyone is ready and the host starts, the Worker creates one UUID for the run and sends it to all players with the same room ID and seed. After that, a changed or missing run ID closes the client socket with code `4002`.
- Start enters `loading`. Each socket sends `world.ready` with the current `runId` after all spawn areas have colliders. The Worker enters `playing` once all seats acknowledge. A departure closes the room. After 20 seconds in loading the Worker closes all sockets with `4410` (`loading_timeout`).
- For deployments with a compatibility date before 2026-04-07, enable [`web_socket_auto_reply_to_close`](https://developers.cloudflare.com/changelog/post/2026-04-07-websocket-auto-reply-to-close/) as in `local.mjs`. This lets browsers finish closing the socket and show the error when they reject an incompatible room state.
- Netlify forwards the verified account ID, saved username and avatar ID, [client IP from the function context](https://docs.netlify.com/build/functions/api/#ip) and optional code. Only authenticated sockets appear in the roster, which contains each player's role, username, avatar ID and readiness. A `room.ready` message sets the sending player's boolean `ready` flag when at least two seats are connected.
- The Worker limits reservations to 10 attempts per account and 30 per address per minute. It also limits socket attempts to 30 per address per minute and pending connections to four per room.
- The Worker needs Durable Object bindings `ROOMS` for `Room` and `LIMITS` for `AttemptLimit`. The local launcher sets both up with a temporary secret.

## Phase 6.1.3 · Check the reservation endpoints separately

1. Use the existing Supabase configuration in the game's `.env` and the Netlify CLI. Start both services with `npm.cmd --prefix rooms run dev`. This generates a temporary service secret for the two processes. No Cloudflare login or deployment is needed.
2. Open [the local game](http://localhost:8888/) in Chrome and Brave. Sign in with different accounts and check that each has a saved username. A login on the production site does not sign you in locally.
3. Open the developer console in each browser. Prepare the two requests below before running either. Run the Chrome request first. In Brave, type the eight-character invite code from Chrome into the prompt within **30 seconds**. Both requests display only the role, room ID, code and any error. Keep cookies and tickets private.

**Chrome · Create**

```js
await fetch("/api/rooms/create", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: "{}",
})
  .then((r) => r.json())
  .then(({ role, roomId, code, message }) => ({ role, roomId, code, message }));
```

**Brave · Join**

```js
await fetch("/api/rooms/join", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ code: prompt("Invite code") }),
})
  .then((r) => r.json())
  .then(({ role, roomId, code, message }) => ({ role, roomId, code, message }));
```

Expect `host` in Chrome and `guest` in Brave with matching room IDs. The API returns a different single-use ticket for each seat. These console checks leave the tickets unclaimed, so the reservations expire after 30 seconds. Repeat Create for a fresh code if needed. Press Ctrl+C in the terminal to stop the services.

The Netlify functions verify the access cookie with Supabase, match the profile owner and require a saved username. The service authenticates Netlify using `ROOM_SERVICE_SECRET`.

## Production deployment

Run these commands from the game directory with the licensed assets installed. The Worker configuration in [wrangler.jsonc](wrangler.jsonc) accepts browser connections from `https://crayon-knight.netlify.app` and creates the room and rate-limit bindings on the first deploy.

1. Run `npm.cmd --prefix rooms test` and `npx.cmd --yes wrangler@4 deploy --config rooms/wrangler.jsonc --dry-run`. Check the selected Cloudflare account with `npx.cmd --yes wrangler@4 whoami`.
2. Deploy the Worker with `npx.cmd --yes wrangler@4 deploy --config rooms/wrangler.jsonc`. On first setup, use `npx.cmd --yes wrangler@4 secret put ROOM_SERVICE_SECRET --config rooms/wrangler.jsonc` to enter a randomly generated secret of at least 32 characters.
3. In the Netlify project's production function environment, set `ROOM_SERVICE_URL` to the Worker's HTTPS origin and `ROOM_SERVICE_SECRET` to the same secret. Keep the existing secret during routine updates. Keep both values out of the client bundle.
4. Confirm the linked site with `netlify.cmd status`, then run `npm.cmd run build`. After the Worker is ready, publish with `netlify.cmd deploy --prod --no-build --dir dist/crayon-knight --functions netlify/functions`.
5. Check `/health`, then sign in with two separate profiles on the live site. Create a room, join by code, ready both players, start a game, move and send chat. The LAN server and Netlify draft URLs are outside the production WebSocket origin.

## Phase 6.1.2 · Terminal demo with test identities

```powershell
npm.cmd --prefix rooms run demo
```

1. Alice hosts a room. Find the eight-character code below the room ID.
2. Enter that code as Bob within five minutes. Compare the two room IDs and seeds.
3. Type a message as Alice, then a reply as Bob. Each received message comes from the other player's socket.
4. Press Enter. Bob leaves, the seat count falls to one, and Alice closes the room.

Run `npm.cmd --prefix rooms test` to check simultaneous joins, duplicate accounts, room isolation, message validation, disconnects and invite expiry.

## How it works

The [local emulator](https://developers.cloudflare.com/workers/testing/miniflare/get-started/) runs one Durable Object per invite code. The object assigns a separate random room ID and a shared seed. It checks and assigns the guest seat in one synchronous operation. Expiry blocks new joins while existing connections can keep chatting.

The terminal demo and automated tests use the same WebSocket handshake as the browser. Closing the host or stopping the emulator ends the room. The room service stores no chat history or game saves.
