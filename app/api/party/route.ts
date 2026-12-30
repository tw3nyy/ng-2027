import { env } from "cloudflare:workers";
import { z } from "zod";
import { partySchema, partySchemaVersion, starter } from "../../../lib/party";
import { apiJSON, preflight, requireInvite } from "../../../lib/party-access";

export const dynamic = "force-dynamic";
const bodySchema = z.object({schemaVersion:z.literal(partySchemaVersion),revision:z.number().int().min(0),data:partySchema});
export { preflight as OPTIONS };

export async function GET(request: Request) {
  const denied=await requireInvite(request);
  if(denied)return denied;
  const send=(data:unknown,status=200)=>apiJSON(request,data,status);
  if(!env.DB) return send({error:"Хранилище недоступно"},503);
  const row=await env.DB.prepare("SELECT revision, data FROM party WHERE id = 1").first<{revision:number,data:string}>();
  return send(row ? {revision:row.revision,data:partySchema.parse(JSON.parse(row.data))} : {revision:0,data:starter});
}

export async function PUT(request:Request) {
  const denied=await requireInvite(request);
  if(denied)return denied;
  const send=(data:unknown,status=200)=>apiJSON(request,data,status);
  if(!env.DB) return send({error:"Хранилище недоступно"},503);
  if(!request.headers.get("content-type")?.startsWith("application/json")) return send({error:"Ожидается JSON"},415);
  const raw=await request.text();
  if(raw.length>900_000) return send({error:"Слишком много данных"},413);
  let input:unknown;
  try { input=JSON.parse(raw); } catch { return send({error:"Не удалось прочитать данные"},400); }
  if(!input||typeof input!=="object"||!("schemaVersion" in input)||input.schemaVersion!==partySchemaVersion) {
    return send({error:"Обновите страницу, чтобы сохранить изменения в новой версии плана"},426);
  }
  const value=bodySchema.safeParse(input);
  if(!value.success) return send({error:value.error.issues[0]?.message??"Проверьте поля"},400);
  const {revision,data}=value.data;
  const serialized=JSON.stringify(data);
  const result=revision===0
    ? await env.DB.prepare("INSERT INTO party (id, revision, data) VALUES (1, 1, ?) ON CONFLICT(id) DO NOTHING").bind(serialized).run()
    : await env.DB.prepare("UPDATE party SET revision = revision + 1, data = ? WHERE id = 1 AND revision = ?").bind(serialized,revision).run();
  if(!result.meta.changes) return send({error:"Другой участник обновил план. Данные обновлены, проверьте запись и сохраните снова."},409);
  return send({revision:revision+1,data});
}
