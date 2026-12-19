import { emailOf, endpoint, error, validOtp } from "../shared/http.mts";
import { startSession } from "../shared/session.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (req, body) => {
  const email = emailOf(body);
  if (!email || !validOtp(body.otp))
    return error(400, "Enter an email and a six-digit code");
  const response = await supabaseRequest("/verify", {
    method: "POST",
    body: { email, token: body.otp, type: "signup" },
  });
  return startSession(req, response, "Invalid or expired verification code");
});

export const config = { path: "/api/auth/verify" };
