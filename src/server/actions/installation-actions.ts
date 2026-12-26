"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { pairInstallationDevice } from "@/lib/db/installations";

export async function changeDevicePairing(accountId: string, enable: boolean) {
  const user = await requireUser();
  if (typeof enable !== "boolean" || typeof accountId !== "string" || !/^[a-f0-9-]{36}$/i.test(accountId)) {
    throw new Error("Invalid Steam account.");
  }
  const token = await pairInstallationDevice(user, accountId, enable);
  revalidatePath("/", "layout");
  return token;
}
