import { endpoint, error } from "../shared/http.mts";
import { supabaseRequest } from "../shared/supabase.mts";

export default endpoint("GET", async () => {
  if (
    !process.env.SUPABASE_URL?.trim() ||
    !process.env.SUPABASE_PUBLISHABLE_KEY?.trim()
  ) {
    return error(500, "Server configuration missing");
  }
  const response = await supabaseRequest("/settings", { method: "GET" });
  if (!response.ok) return error(502, "Supabase connection failed");
  return Response.json({
    success: true,
    message: "Crayon Knight API is running",
    supabaseConfigured: true,
  });
});

export const config = { path: "/health" };
