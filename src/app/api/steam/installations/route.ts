import { parseInstallationSnapshot, reportInstallations } from "@/lib/db/installations";

export async function POST(request: Request) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return new Response(null, { status: 401 });
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const length = Number(request.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length <= 0 || length > 65536) return new Response(null, { status: 413 });
  const ids = parseInstallationSnapshot(await request.json().catch(() => null));
  if (!ids) return new Response(null, { status: 400 });
  const accepted = await reportInstallations(token, ids);
  return new Response(null, { status: accepted ? 204 : 401 });
}
