"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Check, ChevronRight, ClipboardList, Home, ImagePlus,
  MapPin, Menu, MessageSquare, Pencil, Plus, ShoppingBasket, Sparkles, Users, Wallet, X,
} from "lucide-react";
import {
  attendance, currency, partySchema, purchaseStates, settlement, starter, taskStates, wishKinds,
} from "../lib/party";
import type { Collection, Party, Snapshot } from "../lib/party";
import { partyFetch, pickInvite, pickedGuest, rememberInvite, rememberGuest } from "../lib/party-client";

const views = [
  {id:"home",label:"Обзор",icon:Home},
  {id:"shopping",label:"Покупки",icon:ShoppingBasket},
  {id:"tasks",label:"Задачи",icon:ClipboardList},
  {id:"guests",label:"Гости",icon:Users},
  {id:"wallet",label:"Деньги",icon:Wallet},
  {id:"roles",label:"Роли",icon:Sparkles},
  {id:"wishes",label:"Пожелания",icon:MessageSquare},
] as const;
type View = typeof views[number]["id"];
type EditorKind = Collection | "event";
type RecordFor<K extends Collection> = Party[K][number];
type Editor = {kind:EditorKind,id?:string};
const copy:Record<EditorKind,{add:string,empty:string}> = {
  event:{add:"Место и время",empty:""},
  guests:{add:"Добавить гостя",empty:"Добавьте людей, которые могут прийти."},
  tasks:{add:"Добавить задачу",empty:"Добавьте дело и выберите, кто за него отвечает."},
  shopping:{add:"Добавить продукт",empty:"Добавьте первую позицию в список покупок."},
  wishes:{add:"Добавить пожелание",empty:"Здесь можно предложить блюдо, игру или что угодно для вечеринки."},
  roles:{add:"Добавить роль",empty:"Придумайте персонажа, выберите участника и добавьте фото или мем."},
  expenses:{add:"Добавить расход",empty:"Здесь учитываются траты вне списка покупок."},
  transfers:{add:"Записать перевод",empty:"Записывайте переводы после отправки денег."},
};
const badgeClass:Record<string,string> = {
  "Иду":"green","Под вопросом":"amber","Пас":"pink","К делу":"amber","В процессе":"purple","Готово":"green",
  "Уточнить":"purple","Купить":"amber","Куплено":"green","Уже есть":"green","Не нужно":"muted",
};
const shortName = (name:string) => name.trim().slice(0,2).toLocaleUpperCase("ru");
const personName = (data:Party,id:string) => data.guests.find(p=>p.id===id)?.name??"";
const textField = (f:FormData,key:string) => String(f.get(key)??"").trim();
const presets = ["Все","Купить","Куплено"] as const;
const tabFromHash = (hash:string):View => views.find(v=>v.id===hash.replace("#",""))?.id??"home";
const moneyField = (f:FormData,key:string) => {
  const raw=textField(f,key).replace(",",".");
  if(!raw) return null;
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(raw)) throw Error("Введите сумму в рублях, например 250,50");
  return Math.round(Number(raw)*100);
};

function Badge({value}:{value:string}) {
  return <span className={"badge "+(badgeClass[value]??"purple")}>{value}</span>;
}
function Button({children,onClick,variant="primary"}:{children:ReactNode,onClick:()=>void,variant?:string}) {
  return <button type="button" className={"button "+variant} onClick={onClick}>{children}</button>;
}
function People({ids,data}:{ids:string[],data:Party}) {
  return <div className="people">{ids.length ? ids.map(id=><span className="person" key={id}><b>{shortName(personName(data,id))}</b>{personName(data,id)}</span>) : <span className="muted-text">Без ответственных</span>}</div>;
}
type EditorValue = Record<string,unknown>;

type RequestParty = (path:string,init?:RequestInit)=>Promise<Response>;

async function uploadPhoto(file:File, request:RequestParty) {
  if(!file.type.startsWith("image/") || file.size>20_000_000) throw Error("Выберите изображение размером до 20 МБ");
  const bitmap=await createImageBitmap(file);
  const canvas=document.createElement("canvas");
  const factor=Math.min(1,1000/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*factor));
  canvas.height=Math.max(1,Math.round(bitmap.height*factor));
  const ctx=canvas.getContext("2d");
  if(!ctx){bitmap.close();throw Error("Не удалось обработать фото");}
  ctx.fillStyle="#262233";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/jpeg",.79));
  if(!blob) throw Error("Не удалось обработать фото");
  const response=await request("/api/photos",{method:"POST",body:blob});
  const json=await response.json() as {id?:string,error?:string};
  if(!response.ok) throw Error(json.error??"Не удалось загрузить фото");
  if(!json.id) throw Error("Хранилище не вернуло адрес фото");
  return json.id;
}

function RolePhoto({photo,request}:{photo:string,request:RequestParty}) {
  const [url,setUrl]=useState("");
  useEffect(()=>{
    if(!photo)return;
    const controller=new AbortController();
    let active=true;
    let objectUrl="";
    request("/api/photos?id="+encodeURIComponent(photo),{signal:controller.signal})
      .then(async response=>{if(!response.ok)throw Error();return response.blob();})
      .then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setUrl(objectUrl);}})
      .catch(()=>{if(active)setUrl("");});
    return ()=>{active=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[photo,request]);
  return url?<img alt="" src={url}/>:<div className="role-placeholder"><Sparkles size={35}/></div>;
}

function EditorDialog({editor,data,onClose,onSave,busy,error,request,guestId}:{editor:Editor,data:Party,onClose:()=>void,onSave:(kind:EditorKind,id:string|undefined,value:EditorValue|null)=>Promise<boolean>,busy:boolean,error:string,request:RequestParty,guestId:string}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [formError,setFormError]=useState("");
  const [uploading,setUploading]=useState(false);
  const [deletePending,setDeletePending]=useState(false);
  const [photoRemoved,setPhotoRemoved]=useState(false);
  const record=editor.kind==="event" ? data.event : data[editor.kind].find(r=>r.id===editor.id);
  const current=(record??{}) as EditorValue;
  const kind=editor.kind;
  const blocked=busy||uploading;
  useEffect(()=>{dialog.current?.showModal();},[]);
  const read=(key:string,fallback="")=>String(current[key]??fallback);
  const expenseInput=(key:string)=>typeof current[key]==="number"?String((current[key] as number)/100):"";
  const options=(key:string,items:readonly string[],label:string,def:string)=><label>{label}<select name={key} defaultValue={read(key,def)}>{items.map(i=><option key={i}>{i}</option>)}</select></label>;
  const guestSelect=(key:string,label:string,required=false,fallback="")=><label>{label}<select name={key} defaultValue={read(key,fallback)} required={required}><option value="">{required?"Выбрать гостя":"Без участника"}</option>{data.guests.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>;
  const input=(key:string,label:string,required=false,placeholder="",maxLength=130)=><label>{label}<input name={key} defaultValue={read(key)} required={required} placeholder={placeholder} maxLength={maxLength}/></label>;
  const payment=(key:string,label:string,required=false)=><label>{label}<input name={key} defaultValue={expenseInput(key)} required={required} inputMode="decimal" placeholder="0,00" maxLength={12}/></label>;

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(blocked) return;
    setFormError("");
    const form=new FormData(event.currentTarget);
    const get=(key:string)=>textField(form,key);
    const title=get("title"), note=get("note");
    try {
      let value:EditorValue;
      switch(kind) {
        case "event":value={place:get("place"),time:get("time")};break;
        case "guests":value={name:get("name"),status:get("status"),note};break;
        case "tasks":value={title,owners:form.getAll("owner").map(String),due:get("due"),status:get("status"),note};break;
        case "shopping":value={title,quantity:get("quantity"),status:get("status"),payer:get("payer"),plan:moneyField(form,"plan"),actual:moneyField(form,"actual"),note};break;
        case "wishes":value={title,kind:get("category"),author:get("author"),note};break;
        case "roles":{
          let photo=photoRemoved?"":read("photo");
          const file=form.get("photo");
          if(file instanceof File && file.size) {
            setUploading(true);
            photo=await uploadPhoto(file,request);
          }
          value={title,guest:get("guest"),photo,note};break;
        }
        case "expenses":value={title,payer:get("payer"),amount:moneyField(form,"amount"),note};break;
        case "transfers":value={from:get("from"),to:get("to"),amount:moneyField(form,"amount"),note};break;
      }
      await onSave(kind,editor.id,value);
    } catch (e) {
      setFormError(e instanceof Error?e.message:"Не удалось сохранить");
    } finally {setUploading(false);}
  }
  const noteText=kind==="roles"?"Подпись к фото":"Заметка";
  return <dialog ref={dialog} className="editor" onCancel={event=>{event.preventDefault();if(!blocked)onClose();}}>
    <form onSubmit={submit}>
      <header className="editor-head"><h2>{editor.id?"Редактировать":copy[kind].add}</h2><button className="icon-button" disabled={blocked} type="button" aria-label="Закрыть" onClick={onClose}><X size={21}/></button></header>
      <div className="fields">
        {kind==="event" ? <>{input("place","Место и адрес",false,"Где встречаемся?",240)}{input("time","Во сколько сбор",false,"Например, 19:00",80)}</> : <>
          {kind==="guests" ? input("name","Имя",true) : kind!=="transfers" && input("title",kind==="roles"?"Роль или персонаж":kind==="wishes"?"Пожелание":"Название",true)}
          {kind==="guests" && options("status",attendance,"Участие","Под вопросом")}
          {kind==="tasks" && <>
            <div className="split">{input("due","Срок / время",false,"Например, 31.12 к 20:00",80)}{options("status",taskStates,"Статус","К делу")}</div>
            <fieldset><legend>Ответственные</legend>{data.guests.length===0 ? <p className="muted-text">Сначала добавьте людей в разделе «Гости».</p> : <div className="checkbox-grid">{data.guests.map(g=><label key={g.id} className="check-person"><input type="checkbox" name="owner" value={g.id} defaultChecked={Array.isArray(current.owners)&&current.owners.includes(g.id)}/>{g.name}</label>)}</div>}</fieldset>
          </>}
          {kind==="shopping" && <><div className="split">{input("quantity","Количество",false,"Например, 2 уп.",80)}{options("status",purchaseStates,"Статус","Купить")}</div><div className="split">{payment("plan","План, ₽")}{payment("actual","Факт, ₽")}</div>{guestSelect("payer","Кто оплатил")}</>}
          {kind==="wishes" && <div className="split">{options("category",wishKinds,"Категория","Другое")}{guestSelect("author","От кого",false,guestId)}</div>}
          {kind==="roles" && <>{guestSelect("guest","Кто играет")}<label className="upload-field"><ImagePlus size={19}/>Фото или мем<input type="file" name="photo" accept="image/*"/></label>
            {read("photo")&&!photoRemoved&&<button type="button" className="link-button" onClick={()=>setPhotoRemoved(true)}>Убрать текущее фото</button>}</>}
          {kind==="expenses" && <>{guestSelect("payer","Кто оплатил",true,guestId)}{payment("amount","Сумма, ₽",true)}</>}
          {kind==="transfers" && <><div className="split">{guestSelect("from","Кто отправил",true,guestId)}{guestSelect("to","Кому",true)}</div>{payment("amount","Сумма, ₽",true)}</>}
          <label>{noteText}<textarea name="note" defaultValue={read("note")} maxLength={800} rows={2}/></label>
        </>}
        {(formError||error)&&<p className="error" role="alert">{formError||error}</p>}
      </div>
      <footer className="editor-actions">
        {editor.id && <button className="button danger" disabled={blocked} type="button" onClick={async()=>{if(!deletePending){setDeletePending(true);return;}await onSave(kind,editor.id,null);}}>{deletePending?"Подтвердить удаление":"Удалить"}</button>}
        <button className="button primary" disabled={blocked} type="submit">{uploading?"Загрузка…":busy?"Сохранение…":"Сохранить"}</button>
      </footer>
    </form>
  </dialog>;
}

export default function Planner({apiBase=""}:{apiBase?:string}) {
  const [snapshot,setSnapshot]=useState<Snapshot>({revision:0,data:starter});
  const [ready,setReady]=useState(false);
  const [view,setView]=useState<View>("home");
  const [editor,setEditor]=useState<Editor|null>(null);
  const [filter,setFilter]=useState<typeof presets[number]>("Все");
  const [more,setMore]=useState(false);
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const editing=useRef(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [connectionError,setConnectionError]=useState("");
  const [invite,setInvite]=useState("");
  const [checking,setChecking]=useState(false);
  const [accessError,setAccessError]=useState("");
  const [guestId,setGuestId]=useState("");
  const data=snapshot.data;
  const activeGuest=data.guests.find(guest=>guest.id===guestId);
  const account=settlement(data);
  const openTasks=data.tasks.filter(t=>t.status!=="Готово");
  const toBuy=data.shopping.filter(s=>s.status==="Купить");
  const request:RequestParty=useCallback((path,init)=>partyFetch(apiBase,invite,path,init),[apiBase,invite]);
  const load=useCallback(async (code:string,background=false)=>{
    if(background&&(editing.current||saving.current||document.hidden))return;
    try {
      const response=await partyFetch(apiBase,code,"/api/party");
      if(response.status===401) {
        rememberInvite("");
        setInvite("");
        setReady(false);
        setAccessError("Приглашение больше не действует. Попросите у организатора свежую ссылку.");
        return;
      }
      if(!response.ok)throw Error();
      const value=await response.json() as Snapshot;
      if(!background||(!editing.current&&!saving.current)) {
        setSnapshot(current=>value.revision>=current.revision?value:current);
        setReady(true);
        setConnectionError("");
        setAccessError("");
      }
    } catch {setConnectionError("Нет связи с планом. Попробуйте обновить.");}
  },[apiBase]);
  useEffect(()=>{
    setGuestId(pickedGuest());
    const change=()=>{
      setInvite(pickInvite());
      setView(tabFromHash(location.hash));
    };
    change();
    window.addEventListener("hashchange",change);
    return ()=>window.removeEventListener("hashchange",change);
  },[]);
  useEffect(()=>{
    if(!invite)return;
    setChecking(true);
    void load(invite).finally(()=>setChecking(false));
    const refresh=()=>void load(invite,true);
    window.addEventListener("focus",refresh);
    const timer=setInterval(refresh,14000);
    return ()=>{window.removeEventListener("focus",refresh);clearInterval(timer);};
  },[load,invite]);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(""),3200);return()=>clearTimeout(t);},[notice]);
  const go=(next:View)=>{
    setView(next);setMore(false);
    if(location.hash!=="#"+next) location.hash=next;
    window.scrollTo({top:0,behavior:"instant"});
  };
  const open=(kind:EditorKind,id?:string)=>{if(!ready||saving.current)return;editing.current=true;setError("");setEditor({kind,id});};
  const close=()=>{editing.current=false;setEditor(null);setError("");};
  function chooseGuest(id:string) {
    rememberGuest(id);
    setGuestId(id);
  }
  async function persist(next:Party,inside=false) {
    if(saving.current || !ready)return false;
    const parsed=partySchema.safeParse(next);
    if(!parsed.success) {
      const issue=parsed.error.issues[0];
      const message=issue?.code==="custom"?issue.message:"Проверьте обязательные поля, сумму и длину текста.";
      if(inside)setError(message);else setNotice(message);
      return false;
    }
    saving.current=true;
    setBusy(true);
    setError("");
    try {
      const response=await request("/api/party",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({revision:snapshot.revision,data:parsed.data})});
      const result=await response.json() as Snapshot & {error?:string};
      if(response.status===409)await load(invite);
      if(!response.ok)throw Error(result.error??"Не удалось сохранить");
      setSnapshot(result);
      setNotice("Сохранено в общем плане");
      if(inside)close();
      return true;
    } catch(e) {
      const message=e instanceof Error?e.message:"Не удалось сохранить";
      if(inside)setError(message);else setNotice(message);
      return false;
    } finally {saving.current=false;setBusy(false);}
  }
  async function edit(kind:EditorKind,id:string|undefined,value:EditorValue|null) {
    const next=structuredClone(data);
    let newGuest="";
    if(kind==="event" && value) next.event=value as Party["event"];
    else if(kind!=="event") {
      const collection=next[kind] as unknown as EditorValue[];
      const index=collection.findIndex(row=>row.id===id);
      if(index<0 && id){setError("Эту запись уже удалили.");return false;}
      if(index>=0 && value)collection[index]={id,...value};
      else if(index>=0)collection.splice(index,1);
      else if(value) {
        const newId=crypto.randomUUID();
        collection.push({id:newId,...value});
        if(kind==="guests"&&!activeGuest)newGuest=newId;
      }
    }
    const saved=await persist(next,true);
    if(saved&&newGuest)chooseGuest(newGuest);
    return saved;
  }
  const editIcon=(kind:EditorKind,id:string,label:string)=><button className="icon-button" type="button" aria-label={"Редактировать: "+label} onClick={()=>open(kind,id)}><Pencil size={17}/></button>;
  const add=(kind:EditorKind)=> <Button onClick={()=>open(kind)}><Plus size={19}/>{copy[kind].add}</Button>;
  const empty=(kind:EditorKind)=> <p className="empty">{copy[kind].empty}</p>;
  const donePurchase=(item:RecordFor<"shopping">)=>{
    if(item.status==="Куплено" && item.actual!==null){open("shopping",item.id);return;}
    void persist({...data,shopping:data.shopping.map(s=>s.id===item.id?{...s,status:s.status==="Куплено"?"Купить":"Куплено"}:s)});
  };
  const taskRow=(task:RecordFor<"tasks">,compact=false)=><article className="list-row" key={task.id}>
    <button className={"tick "+(task.status==="Готово"?"ticked":"")} type="button" aria-label={task.status==="Готово"?"Открыть задачу":"Отметить готовой"} disabled={busy} onClick={()=>void persist({...data,tasks:data.tasks.map(t=>t.id===task.id?{...t,status:t.status==="Готово"?"К делу":"Готово"}:t)})}>{task.status==="Готово"&&<Check size={18}/>}</button>
    <div className="row-info"><strong>{task.title}</strong>{task.due&&<span className="row-meta">{task.due}</span>}{!compact&&task.note&&<p>{task.note}</p>}<People ids={task.owners} data={data}/></div>
    {!compact&&<Badge value={task.status}/>}
    {editIcon("tasks",task.id,task.title)}
  </article>;
  const shopRow=(item:RecordFor<"shopping">,compact=false)=><article className="list-row" key={item.id}>
    <button className={"tick "+(item.status==="Куплено"?"ticked":"")} type="button" aria-label={item.status==="Куплено"?"Снять отметку о покупке":"Отметить купленным"} disabled={busy} onClick={()=>donePurchase(item)}>{item.status==="Куплено"&&<Check size={18}/>}</button>
    <div className="row-info"><strong>{item.title}</strong>{(item.quantity||(!compact&&item.note))&&<p>{[item.quantity,item.note].filter(Boolean).join(" · ")}</p>}
      {!compact&&(item.actual!==null||item.plan!==null)&&<span className="row-meta">{item.actual!==null?"Факт "+currency(item.actual):"План "+currency(item.plan??0)}{item.payer?" · "+personName(data,item.payer):""}</span>}</div>
    {!compact&&<Badge value={item.status}/>}
    {editIcon("shopping",item.id,item.title)}
  </article>;
  const sectionHeader=(title:string,description:string,action?:ReactNode)=><header className="section-header"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
  const panelHead=(title:string,target:View)=><div className="panel-title"><h2>{title}</h2><button type="button" className="link-button" onClick={()=>go(target)}>Открыть <ChevronRight size={16}/></button></div>;

  function content(){
    if(view==="home"){
      const preview=toBuy.length?toBuy:data.shopping.filter(s=>s.status==="Уточнить");
      return <>
      <header className="home-heading">
        <p>31 декабря 2026</p>
        <h1>Новый год 2027</h1>
      </header>
      <button className="event-link" type="button" onClick={()=>open("event")}>
        <span className="event-icon"><MapPin size={19}/></span>
        <span className="event-info"><strong>Место и время</strong>
          <span>{[data.event.place,data.event.time].filter(Boolean).join(" · ")||"Ещё не указаны"}</span>
        </span>
        <Pencil size={16}/>
      </button>
      <div className="stats">
        {([
          ["shopping",ShoppingBasket,toBuy.length,"Нужно купить","mint"],
          ["tasks",ClipboardList,openTasks.length,"Открытых задач","blue"],
          ["guests",Users,account.count,"Подтвердили","violet"],
          ["wallet",Wallet,currency(account.total),"Потрачено","amber"],
        ] as const).map(([v,Icon,num,label,color])=><button type="button" key={v} className={"stat "+color} onClick={()=>go(v)}><span className="stat-icon"><Icon size={17}/></span><strong>{num}</strong><span className="stat-label">{label}</span><ChevronRight size={15} className="stat-arrow"/></button>)}
      </div>
      <div className="home-panels">
        <section className="panel">{panelHead("Задачи","tasks")}{openTasks.length?openTasks.slice(0,3).map(t=>taskRow(t,true)):<p className="empty">Открытых задач пока нет.</p>}</section>
        <section className="panel">{panelHead("Покупки","shopping")}{preview.length?preview.slice(0,3).map(s=>shopRow(s,true)):<p className="empty">Нет покупок, которые нужно уточнить или купить.</p>}</section>
      </div>
      <div className="quick">
        <button type="button" onClick={()=>go("roles")}><Sparkles size={24}/><span><strong>Роли и мемы</strong><small>Кто кем будет на вечеринке</small></span><ChevronRight size={20}/></button>
        <button type="button" onClick={()=>go("wishes")}><MessageSquare size={24}/><span><strong>Пожелания</strong><small>Блюда, игры, музыка и другие идеи</small></span><ChevronRight size={20}/></button>
      </div>
    </>;
    }
    if(view==="tasks")return <>{sectionHeader("Задачи","Сроки, статусы и несколько ответственных на одно дело.",add("tasks"))}
      <section className="panel">{data.tasks.length?data.tasks.map(t=>taskRow(t)):empty("tasks")}</section></>;
    if(view==="shopping") {
      const items=data.shopping.filter(item=>filter==="Все"||item.status===filter);
      return <>{sectionHeader("Покупки","Отмечайте купленное прямо в магазине. Суммы попадут в общий счёт.",add("shopping"))}
        <div className="segment" aria-label="Фильтр покупок">{presets.map(p=><button type="button" key={p} aria-pressed={p===filter} onClick={()=>setFilter(p)}>{p}</button>)}</div>
        <section className="panel">{items.length?items.map(s=>shopRow(s)):data.shopping.length?<p className="empty">В этом списке пока ничего нет.</p>:empty("shopping")}</section>
      </>;
    }
    if(view==="guests")return <>{sectionHeader("Гости",`${account.count} подтвердили участие · ${data.guests.filter(g=>g.status==="Под вопросом").length} под вопросом`,add("guests"))}
      <section className="panel">{data.guests.length?data.guests.map(g=><article className="list-row" key={g.id}>
        <span className="avatar">{shortName(g.name)}</span><div className="row-info"><strong>{g.name}</strong>{g.note&&<p>{g.note}</p>}</div>
        <select className="inline-select" aria-label={"Участие: "+g.name} value={g.status} disabled={busy} onChange={event=>void persist({...data,guests:data.guests.map(x=>x.id===g.id?{...x,status:event.target.value as typeof g.status}:x)})}>{attendance.map(status=><option key={status}>{status}</option>)}</select>
        {editIcon("guests",g.id,g.name)}</article>):empty("guests")}</section></>;
    if(view==="roles")return <>{sectionHeader("Роли и мемы","Смешные персонажи, участники и фото в одном месте.",add("roles"))}
      {data.roles.length?<div className="roles-grid">{data.roles.map(role=><article className="role-card" key={role.id}>
        <RolePhoto key={role.photo} photo={role.photo} request={request}/>
        <div className="role-info"><div><h2>{role.title}</h2><p>{personName(data,role.guest)||"Роль свободна"}</p></div>{editIcon("roles",role.id,role.title)}</div>{role.note&&<p className="role-note">{role.note}</p>}
      </article>)}</div>:<section className="panel">{empty("roles")}</section>}</>;
    if(view==="wishes")return <>{sectionHeader("Пожелания","Что добавить в меню, включить в плейлист или устроить в полночь?",add("wishes"))}
      <section className="panel">{data.wishes.length?data.wishes.map(w=><article className="list-row" key={w.id}><span className="avatar"><MessageSquare size={19}/></span><div className="row-info"><strong>{w.title}</strong>{w.author&&<span className="row-meta">{personName(data,w.author)}</span>}{w.note&&<p>{w.note}</p>}</div><Badge value={w.kind}/>{editIcon("wishes",w.id,w.title)}</article>):empty("wishes")}</section></>;
    return <>{sectionHeader("Общий счёт","Расходы делятся между гостями со статусом «Иду».",add("expenses"))}
      <div className="money-stats"><div><span>Потрачено</span><strong>{currency(account.total)}</strong></div><div><span>План покупок</span><strong>{currency(account.planned)}</strong></div><div><span>Участников</span><strong>{account.count}</strong></div></div>
      <section className="panel wallet-panel"><div className="panel-title"><h2>Баланс гостей</h2></div>
        {account.unattributed>0&&<p className="hint">Укажи, кто оплатил покупки на {currency(account.unattributed)}, чтобы свести баланс.</p>}
        {account.count===0?<p className="empty">Доля появится, когда кто-нибудь отметит «Иду».</p>:account.balances.map(g=><article className="list-row" key={g.id}><span className="avatar">{shortName(g.name)}</span><div className="row-info"><strong>{g.name}</strong><span className="row-meta">Оплачено {currency(g.paid)} · доля {currency(g.share)}</span></div><strong className={g.balance>0?"gain":g.balance<0?"loss":""}>{g.balance>0?"+":""}{currency(g.balance)}</strong></article>)}
      </section>
      <section className="panel wallet-panel"><div className="panel-title"><h2>Отдельные расходы</h2></div>
        {data.expenses.length?data.expenses.map(x=><article className="list-row" key={x.id}><div className="row-info"><strong>{x.title}</strong><span className="row-meta">{personName(data,x.payer)}</span>{x.note&&<p>{x.note}</p>}</div><strong>{currency(x.amount)}</strong>{editIcon("expenses",x.id,x.title)}</article>):empty("expenses")}</section>
      <section className="panel wallet-panel"><div className="panel-title"><h2>Переводы</h2>{add("transfers")}</div>
        {data.transfers.length?data.transfers.map(x=><article className="list-row" key={x.id}><div className="row-info"><strong>{personName(data,x.from)} → {personName(data,x.to)}</strong>{x.note&&<p>{x.note}</p>}</div><strong>{currency(x.amount)}</strong>{editIcon("transfers",x.id,"перевод")}</article>):empty("transfers")}</section>
    </>;
  }
  const editorView=editor&&<EditorDialog key={editor.kind+editor.id} editor={editor} data={data} busy={busy} error={error} onClose={close} onSave={edit} request={request} guestId={activeGuest?.id??""}/>;
  if(!ready||!activeGuest) return <main className="invite-screen"><div className="invite-card">
    <span className="brand-mark"><Sparkles size={24}/></span>
    <h1>{ready?"Кто ты?":"НГ 2027"}</h1>
    {ready ? <>
      <p>Выбери своё имя, чтобы открыть общий план.</p>
      <div className="guest-picker">{data.guests.map(guest=><button type="button" className="guest-option" key={guest.id} onClick={()=>chooseGuest(guest.id)}><span className="avatar">{shortName(guest.name)}</span><strong>{guest.name}</strong><ChevronRight size={18}/></button>)}</div>
      <button type="button" className="link-button" onClick={()=>open("guests")}><Plus size={16}/> Меня нет в списке</button>
    </> : <>
      <p>{invite ? checking?"Открываем общий план…":connectionError||"Загружаем список гостей…" : accessError||"Открой ссылку на вечеринку от организатора."}</p>
      {invite&&connectionError&&<Button variant="secondary" onClick={()=>void load(invite)}>Повторить</Button>}
    </>}
  </div>{editorView}</main>;
  return <div className="app">
    <aside className="sidebar">
      <button className="brand" type="button" onClick={()=>go("home")}><span className="brand-mark"><Sparkles size={23}/></span><span>НГ <b>2027</b></span></button>
      <nav aria-label="Разделы">{views.map(({id,label,icon:Icon})=><button key={id} type="button" className={view===id?"active":""} aria-current={view===id?"page":undefined} onClick={()=>go(id)}><Icon size={21}/>{label}</button>)}</nav>
    </aside>
    <main>
      <header className="top"><button className="mobile-brand brand" type="button" onClick={()=>go("home")}><span className="brand-mark"><Sparkles size={19}/></span>НГ <b>2027</b></button><span className="crumb">План вечеринки</span><button className="profile-switch" type="button" onClick={()=>{close();chooseGuest("");}} aria-label="Сменить участника" title="Сменить участника"><span className="avatar">{shortName(activeGuest.name)}</span><span>{activeGuest.name}</span><ChevronRight size={16}/></button></header>
      {connectionError&&<div className="connection-error"><p>{connectionError}</p><Button variant="secondary" onClick={()=>void load(invite)}>Обновить</Button></div>}
      <div className="content" key={view}>{content()}</div>
    </main>
    <nav className="mobile-nav" aria-label="Разделы на телефоне">
      {views.slice(0,5).map(({id,label,icon:Icon})=><button type="button" aria-current={view===id?"page":undefined} className={view===id?"active":""} key={id} onClick={()=>go(id)}><Icon size={21}/><span>{label}</span></button>)}
      <button type="button" className={(more||view==="roles"||view==="wishes")?"active":""} aria-expanded={more} onClick={()=>setMore(!more)}><Menu size={21}/><span>Ещё</span></button>
    </nav>
    {more&&<div className="more-menu">{views.slice(5).map(({id,label,icon:Icon})=><button type="button" key={id} onClick={()=>go(id)}><Icon size={20}/>{label}</button>)}</div>}
    {editorView}
    {notice&&<div className="toast" role="status">{notice}</div>}
  </div>;
}
