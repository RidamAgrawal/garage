import { setCookie } from "../shared/cookies.mts";
import { endpoint, error, unavailable } from "../shared/http.mts";
import { generateChallenge, generateVerifier } from "../shared/pkce.mts";

export default endpoint("GET", async (req) => {
  const { origin, searchParams } = new URL(req.url);
  if (
    origin !== "http://localhost:8888" &&
    origin !== "https://crayon-knight.netlify.app"
  ) {
    return error(400, "Unsupported origin");
  }

  const providers = searchParams.getAll("provider");
  if (
    providers.length !== 1 ||
    !["google", "facebook"].includes(providers[0])
  ) {
    return error(400, "Unsupported provider");
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  if (!supabaseUrl) return unavailable();
  const authorize = new URL("/auth/v1/authorize", supabaseUrl);
  if (
    authorize.protocol !== "https:" ||
    authorize.username ||
    authorize.password
  )
    return unavailable();

  const verifier = generateVerifier();
  authorize.searchParams.set("provider", providers[0]);
  authorize.searchParams.set(
    "redirect_to",
    `${origin}/api/auth/oauth/callback`,
  );
  authorize.searchParams.set("code_challenge", generateChallenge(verifier));
  authorize.searchParams.set("code_challenge_method", "s256");

  const response = new Response(null, {
    status: 302,
    headers: { Location: authorize.href },
  });
  setCookie(req, response, "ck_pkce", verifier, 600);
  return response;
});

export const config = { path: "/api/auth/oauth/start" };
