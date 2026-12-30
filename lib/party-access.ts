import { env } from "cloudflare:workers";

type Settings = { PAGES_SITE_ORIGIN?: string };
const settings = env as typeof env & Settings;

function headersFor(request: Request) {
  const headers = new Headers({"Cache-Control":"no-store", "Vary":"Origin", "X-Robots-Tag":"noindex, nofollow"});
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

export function checkPartyOrigin(request: Request) {
  const origin=request.headers.get("origin");
  if(origin && origin!==settings.PAGES_SITE_ORIGIN && origin!==new URL(request.url).origin) {
    return apiJSON(request,{error:"Доступ с этого сайта не разрешён"},403);
  }
  return null;
}

export function imageHeaders(request: Request) {
  const headers=headersFor(request);
  headers.set("Content-Type","image/jpeg");
  headers.set("X-Content-Type-Options","nosniff");
  return headers;
}
