import {
  emailOf,
  endpoint,
  error,
  upstreamFailure,
  validPassword,
} from "../shared/http.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (_, body) => {
  const email = emailOf(body);
  if (!email || !validPassword(body.password)) {
    return error(
      400,
      "Enter a valid email and a password of at least 12 characters.",
    );
  }
  const response = await supabaseRequest("/signup", {
    method: "POST",
    body: { email, password: body.password },
  });
  if (!response.ok) {
    const failure = upstreamFailure(response);
    if (failure) return failure;
    const { error_code } = await response.json();
    if (error_code !== "user_already_exists" && error_code !== "email_exists") {
      return error(400, "Check your email address and password requirements.");
    }
  }
  return Response.json({
    success: true,
    message: "Check your email for a verification code.",
  });
});

export const config = { path: "/api/auth/signup" };
