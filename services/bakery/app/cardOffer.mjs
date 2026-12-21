import { createHash } from "node:crypto";

const cardDigest = "82840ce2ff4853c5d107b04f515d603fbbc0ca48144b965a59af6b995c573e84";

export function validCardToken(token) {
  return (
    typeof token === "string" &&
    token.length === 32 &&
    createHash("sha256").update(token).digest("hex") === cardDigest
  );
}
