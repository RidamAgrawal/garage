import { randomBytes, createHash } from "node:crypto";

export function generateVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function generateChallenge(verifier: string): string {
  return createHash("sha-256").update(verifier).digest("base64url");
}
