import { clearSession, readCookie, setCookie } from "../shared/cookies.mts";
import {
  endpoint,
  error,
  unavailable,
  upstreamFailure,
  validPassword,
} from "../shared/http.mts";
import { recoveryGrant, supabaseRequest } from "../shared/supabase.mts";

export default endpoint("POST", async (req, body) => {
  const [nonce, accessToken] = readCookie(req, "ck_recovery")?.split(":") ?? [];
  if (
    !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(nonce) ||
    !accessToken
  ) {
    return error(401, "Verify a recovery code first");
  }
  if (!validPassword(body.password))
    return error(400, "Use at least 12 characters");

  // Consume before changing the password so two concurrent requests cannot both win.
  const claim = await recoveryGrant("consume", accessToken, nonce);
  if (!claim.ok && claim.status !== 401 && claim.status !== 403)
    return unavailable();
  if (!claim.ok || (await claim.json()) !== true) {
    const denied = error(401, "Request a new recovery code");
    setCookie(req, denied, "ck_recovery", "", 0);
    return denied;
  }

  const changed = await supabaseRequest("/user", {
    method: "PUT",
    accessToken,
    body: { password: body.password },
  });
  if (!changed.ok) {
    const failure =
      upstreamFailure(changed) ??
      error(400, "Password rejected. Request a new recovery code.");
    setCookie(req, failure, "ck_recovery", "", 0);
    return failure;
  }
  // The password has changed even if revoking the remaining session fails.
  const logout = await supabaseRequest("/logout?scope=global", {
    method: "POST",
    accessToken,
  }).catch(() => null);
  return clearSession(
    req,
    Response.json({
      success: true,
      message: logout?.ok
        ? "Password changed. Sign in again."
        : "Password changed. Could not confirm sign-out on all devices.",
    }),
  );
});

export const config = { path: "/api/auth/reset-password" };
