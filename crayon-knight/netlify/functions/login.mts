import { emailOf, endpoint, error } from "../shared/http.mts";
import { startSession } from "../shared/session.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (req, body) => {
  const email = emailOf(body);
  if (!email || typeof body.password !== "string" || !body.password) {
    return error(400, "Email and password required");
  }
  const response = await supabaseRequest("/token?grant_type=password", {
    method: "POST",
    body: { email, password: body.password },
  });
  return startSession(req, response, "Invalid email or password");
});

export const config = { path: "/api/auth/login" };
