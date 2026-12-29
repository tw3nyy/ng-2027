import { env } from "cloudflare:workers";
import { apiJSON, imageHeaders, preflight, requireInvite } from "../../../lib/party-access";

export const dynamic = "force-dynamic";
export { preflight as OPTIONS };

export async function GET(request:Request) {
  const denied=await requireInvite(request);
  if(denied)return denied;
  const id=new URL(request.url).searchParams.get("id");
  if(!id || !/^[a-f0-9-]{36}$/.test(id)) return new Response(null,{status:404});
  const image=await env.BUCKET?.get("roles/"+id);
  if(!image) return new Response(null,{status:404});
  return new Response(image.body,{headers:imageHeaders(request)});
}

export async function POST(request:Request) {
  const denied=await requireInvite(request);
  if(denied)return denied;
  if(!env.BUCKET) return apiJSON(request,{error:"Хранилище фото недоступно"},503);
  if(Number(request.headers.get("Content-Length"))>800_000) {
    return apiJSON(request,{error:"Выберите JPEG размером до 800 КБ"},413);
  }
  const bytes=new Uint8Array(await request.arrayBuffer());
  if(bytes.length>800_000 || bytes[0]!==255 || bytes[1]!==216 || bytes[2]!==255) {
    return apiJSON(request,{error:"Выберите JPEG размером до 800 КБ"},400);
  }
  const id=crypto.randomUUID();
  await env.BUCKET.put("roles/"+id,bytes,{httpMetadata:{contentType:"image/jpeg"}});
  return apiJSON(request,{id});
}
