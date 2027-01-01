import { spawn } from "node:child_process";
import { once } from "node:events";
import { startLocal } from "./local.mjs";

const service = startLocal();
try {
  const url = await service.ready;
  console.log(
    "Local room service ready. Open the Netlify URL when it appears.",
  );
  const site = spawn(
    "netlify dev --offline --no-open --functions netlify/functions",
    {
      cwd: new URL("../", import.meta.url),
      shell: true,
      stdio: "inherit",
      env: {
        ...process.env,
        BROWSER: "none",
        ROOM_SERVICE_URL: url.origin,
        ROOM_SERVICE_SECRET: service.key,
      },
    },
  );
  const [status] = await once(site, "exit");
  process.exitCode = status ?? 1;
} finally {
  await service.stop();
}
