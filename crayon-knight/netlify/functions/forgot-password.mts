import { emailOf, endpoint, error, upstreamFailure } from "../shared/http.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (_, body) => {
  const email = emailOf(body);
  if (!email) return error(400, "Enter a valid email address");
  const response = await supabaseRequest("/recover", {
    method: "POST",
    body: { email },
  });
  return (
    upstreamFailure(response) ??
    Response.json({
      success: true,
      message: "If eligible, you will receive a recovery code.",
    })
  );
});

export const config = { path: "/api/auth/forgot-password" };
