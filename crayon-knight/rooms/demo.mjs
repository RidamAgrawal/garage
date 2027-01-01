import { once } from "node:events";
import { createInterface } from "node:readline/promises";
import { startLocal } from "./local.mjs";

const terminal = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const { connect, stop } = startLocal();
try {
  console.log("Crayon Knight | Local test players only. No login required.");
  const host = await connect("Alice");
  const room = await host.next();
  console.log(`1. Alice created room ${room.roomId} with seed ${room.seed}.`);
  console.log(`   Invite code ${room.code} is valid for five minutes.`);

  let guest;
  do {
    const code = await terminal.question("2. Enter the invite code as Bob > ");
    guest = await connect("Bob", code);
    if (guest.error) {
      if (Date.now() >= room.expiresAt)
        throw new Error("Invite expired. Restart the demo.");
      console.log(
        "That code did not work. Check the eight characters and try again.",
      );
    }
  } while (guest.error);
  const joined = await guest.next();
  const roster = await host.next();
  console.log(`   Bob joined room ${joined.roomId} with seed ${joined.seed}.`);
  console.log(`   Seats taken ${roster.players}/5.`);

  for (const [name, sender, recipient] of [
    ["Alice", host, guest],
    ["Bob", guest, host],
  ]) {
    let reply;
    let nextChatId = 1;
    do {
      const text = await terminal.question(`3. Send a message as ${name} > `);
      sender.send({ type: "chat.send", clientMessageId: nextChatId++, text });
      reply = await sender.next();
      if (reply.type === "chat.error" || reply.type === "error")
        console.log(
          reply.code === "rate_limited"
            ? "Wait ten seconds and try again."
            : "Enter 1 to 200 characters.",
        );
    } while (reply.type !== "chat.message");
    const received = await recipient.next();
    console.log(
      `   Received #${received.id} from ${received.sender} — ${received.text}`,
    );
  }

  await terminal.question(
    "4. Press Enter to leave as Bob and close the room > ",
  );
  guest.send({ type: "room.leave" });
  console.log(`   Bob left. Seats taken ${(await host.next()).players}/5.`);
  const closed = once(host.socket, "close");
  host.send({ type: "room.leave" });
  await closed;
  console.log("   Alice closed the room. The invite is no longer valid.");
} finally {
  terminal.close();
  await stop();
}
