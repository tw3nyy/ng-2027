import { env } from "cloudflare:workers";

type Settings = { PARTY_INVITE_CODE?: string; PAGES_SITE_ORIGIN?: string };
const settings = env as typeof env & Settings;
const encoder = new TextEncoder();
const codePattern = /^[A-Za-z0-9_-]{32,100}$/;

function headersFor(request: Request) {
  const headers = new Headers({"Cache-Control":"no-store", "Vary":"Origin"});
  const origin = request.headers.get("origin");
  if(origin && origin === settings.PAGES_SITE_ORIGIN) {
    headers.set("Access-Control-Allow-Origin",origin);
    headers.set("Access-Control-Allow-Methods","GET, PUT, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers","Authorization, Content-Type");
    headers.set("Access-Control-Max-Age","600");
  }
  return headers;
}

export function apiJSON(request: Request, body: unknown, status=200) {
  return Response.json(body,{status,headers:headersFor(request)});
}

export function preflight(request: Request) {
  const headers=headersFor(request);
  return new Response(null,{status:headers.has("Access-Control-Allow-Origin")?204:403,headers});
}

export async function requireInvite(request: Request) {
  const origin=request.headers.get("origin");
  if(origin && origin!==settings.PAGES_SITE_ORIGIN && origin!==new URL(request.url).origin) {
    return apiJSON(request,{error:"Доступ с этого сайта не разрешён"},403);
  }
  const code=request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  const expected=settings.PARTY_INVITE_CODE;
  if(!expected || !codePattern.test(expected)) {
    return apiJSON(request,{error:"Приглашение пока не настроено"},503);
  }
  if(!code || !codePattern.test(code)) return apiJSON(request,{error:"Нужен код приглашения"},401);
  const [a,b]=await Promise.all([code,expected].map(value=>crypto.subtle.digest("SHA-256",encoder.encode(value))));
  const left=new Uint8Array(a);
  const right=new Uint8Array(b);
  let mismatch=0;
  for(let i=0;i<left.length;i++) mismatch|=left[i]^right[i];
  if(mismatch) return apiJSON(request,{error:"Код приглашения недействителен"},401);
  return null;
}

export function imageHeaders(request: Request) {
  const headers=headersFor(request);
  headers.set("Content-Type","image/jpeg");
  headers.set("X-Content-Type-Options","nosniff");
  return headers;
}
