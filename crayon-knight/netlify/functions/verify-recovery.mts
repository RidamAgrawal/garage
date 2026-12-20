import { randomUUID } from "node:crypto";
import { setCookie } from "../shared/cookies.mts";
import {
  emailOf,
  endpoint,
  error,
  unavailable,
  upstreamFailure,
  validOtp,
} from "../shared/http.mts";
import { recoveryGrant, supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (req, body) => {
  const email = emailOf(body);
  if (!email || !validOtp(body.otp))
    return error(400, "Enter an email and a six-digit code");
  const verified = await supabaseRequest("/verify", {
    method: "POST",
    body: { email, token: body.otp, type: "recovery" },
  });
  if (!verified.ok)
    return (
      upstreamFailure(verified) ??
      error(401, "Invalid or expired recovery code")
    );

  const { access_token } = await verified.json();
  if (typeof access_token !== "string" || !access_token) return unavailable();
  const nonce = randomUUID();
  const issued = await recoveryGrant("issue", access_token, nonce);
  if (!issued.ok || (await issued.json()) !== true) return unavailable();

  // Keep recovery separate from gameplay. Never persist the recovery refresh token.
  const response = Response.json({ success: true });
  setCookie(req, response, "ck_recovery", `${nonce}:${access_token}`, 300);
  return response;
});

export const config = { path: "/api/auth/verify-recovery" };
