import { createHash } from "node:crypto";

// Keep searches separate on shared devices without sending the account ID to the board.
export function boardSessionKey(userId: string) {
  return "board:v1:" + createHash("sha256").update("board:" + userId).digest("hex").slice(0, 20);
}
