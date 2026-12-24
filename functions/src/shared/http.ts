import admin from "firebase-admin";
export async function validateHttpRequest(request: any): Promise<true | "missing" | "invalid"> {
  if (process.env.NODE_ENV !== "production") return true;
  const token = request.header("X-Firebase-AppCheck");
  if (!token) return "missing";
  try { await admin.appCheck().verifyToken(token); return true; } catch { return "invalid"; }
}

export function isPost(request: any): boolean { return request.method === "POST"; }
