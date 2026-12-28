import admin from "firebase-admin";

type AppCheckResult = true | "missing" | "invalid";

export async function validateHttpRequest(
  request: any,
): Promise<AppCheckResult> {
  if (process.env.NODE_ENV !== "production") return true;
  return verifyAppCheckToken(request.header("X-Firebase-AppCheck"));
}

export async function verifyAppCheckToken(
  token: string | undefined,
): Promise<AppCheckResult> {
  if (!token) return "missing";
  try {
    await admin.appCheck().verifyToken(token);
    return true;
  } catch {
    return "invalid";
  }
}

export function isPost(request: any): boolean {
  return request.method === "POST";
}
