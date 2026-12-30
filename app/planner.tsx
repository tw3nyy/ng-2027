"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Check, ChevronRight, ClipboardList, Home, ImagePlus,
  MapPin, Menu, MessageSquare, Pencil, Plus, ShoppingBasket, Sparkles, Users, Utensils, Wallet, X,
} from "lucide-react";
import {
  attendance, currency, foodCategories, partySchema, partySchemaVersion, purchaseStates, settlement, starter, taskStates, wishKinds,
} from "../lib/party";
import type { Collection, Party, Snapshot } from "../lib/party";
import { partyFetch, pickInvite, pickedGuest, rememberInvite, rememberGuest } from "../lib/party-client";
import { purchaseSources, removeUnusedAutoPurchases, routeWish, writeDish } from "../lib/meal-plan";
import type { IngredientInput } from "../lib/meal-plan";

const views = [
  {id:"home",label:"Обзор",icon:Home},
  {id:"menu",label:"Меню",icon:Utensils},
  {id:"shopping",label:"Покупки",icon:ShoppingBasket},
  {id:"tasks",label:"Задачи",icon:ClipboardList},
  {id:"guests",label:"Гости",icon:Users},
  {id:"wallet",label:"Деньги",icon:Wallet},
  {id:"roles",label:"Роли",icon:Sparkles},
  {id:"wishes",label:"Пожелания",icon:MessageSquare},
] as const;
type View = typeof views[number]["id"];
type EditorKind = Collection | "event" | "wish-route";
type RecordFor<K extends Collection> = Party[K][number];
type FoodCategory = RecordFor<"menu">["category"];
const mobileViews:readonly View[]=["home","menu","shopping","tasks","wallet"];
type Editor = {kind:EditorKind,id?:string};
const copy:Record<EditorKind,{add:string,empty:string}> = {
  event:{add:"Место и время",empty:""},
  guests:{add:"Добавить гостя",empty:"Добавьте людей, которые могут прийти."},
  tasks:{add:"Добавить задачу",empty:"Добавьте дело и выберите, кто за него отвечает."},
  shopping:{add:"Добавить продукт",empty:"Добавьте первую позицию в список покупок."},
  menu:{add:"Добавить блюдо",empty:"Добавьте блюдо или выберите его в «Пожеланиях»."},
  "wish-route":{add:"Куда добавить",empty:""},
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
  const [destination,setDestination]=useState<"menu"|"shopping">("menu");
  const record=editor.kind==="event" ? data.event : data[editor.kind==="wish-route"?"wishes":editor.kind].find(r=>r.id===editor.id);
  const current=(record??{}) as EditorValue;
  const kind=editor.kind;
  const dish=kind==="menu"?data.menu.find(item=>item.id===editor.id):undefined;
  const linkedTask=dish&&data.tasks.find(task=>task.dishId===dish.id);
  const [wishKind,setWishKind]=useState(String(current.kind??"Еда"));
  const [ingredientRows,setIngredientRows]=useState(()=>dish?.ingredients.map((item,key)=>({
    key,title:data.shopping.find(product=>product.id===item.productId)?.title??"",quantity:item.quantity,
  }))??[]);
  const nextIngredient=useRef(ingredientRows.length);
  const blocked=busy||uploading;
  useEffect(()=>{dialog.current?.showModal();},[]);
  const read=(key:string,fallback="")=>String(current[key]??fallback);
  const expenseInput=(key:string)=>typeof current[key]==="number"?String((current[key] as number)/100):"";
  const options=(key:string,items:readonly string[],label:string,def:string)=><label>{label}<select name={key} defaultValue={read(key,def)}>{items.map(i=><option key={i}>{i}</option>)}</select></label>;
  const guestSelect=(key:string,label:string,required=false,fallback="")=><label>{label}<select name={key} defaultValue={read(key,fallback)} required={required}><option value="">{required?"Выбрать гостя":"Без участника"}</option>{data.guests.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label>;
  const input=(key:string,label:string,required=false,placeholder="",maxLength=130)=><label>{label}<input name={key} defaultValue={read(key)} required={required} placeholder={placeholder} maxLength={maxLength}/></label>;
  const payment=(key:string,label:string,required=false)=><label>{label}<input name={key} defaultValue={expenseInput(key)} required={required} inputMode="decimal" placeholder="0,00" maxLength={12}/></label>;
  const categorySelect=(label:string,required=false)=><label>{label}<select name="foodCategory" defaultValue={read("category")} required={required}><option value="">{required?"Выбрать категорию":"Без категории"}</option>{foodCategories.map(name=><option key={name}>{name}</option>)}</select></label>;
  const team=(ids:string[])=><fieldset><legend>Ответственные</legend>{data.guests.length===0 ? <p className="muted-text">Сначала добавьте людей в разделе «Гости».</p> : <div className="checkbox-grid">{data.guests.map(g=><label key={g.id} className="check-person"><input type="checkbox" name="owner" value={g.id} defaultChecked={ids.includes(g.id)}/>{g.name}</label>)}</div>}</fieldset>;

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
        case "tasks":value={title:current.dishId?read("title"):title,owners:form.getAll("owner").map(String),due:get("due"),status:get("status"),note};break;
        case "shopping":value={title,quantity:get("quantity"),status:get("status"),buyer:get("buyer"),automatic:false,payer:get("payer"),plan:moneyField(form,"plan"),actual:moneyField(form,"actual"),note};break;
        case "wishes":value={title,kind:wishKind,category:wishKind==="Еда"?get("foodCategory")||null:null,author:get("author"),note};break;
        case "wish-route":value={destination,category:get("foodCategory")||null};break;
        case "menu": {
          const ingredients=ingredientRows.map(item=>({title:item.title.trim(),quantity:item.quantity.trim()}));
          if(ingredients.some(item=>!item.title))throw Error("Укажите название каждого ингредиента или уберите пустую строку");
          value={title,category:get("foodCategory"),owners:form.getAll("owner").map(String),ingredients,note};
          break;
        }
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
      <header className="editor-head"><h2>{kind==="wish-route"||!editor.id?copy[kind].add:"Редактировать"}</h2><button className="icon-button" disabled={blocked} type="button" aria-label="Закрыть" onClick={onClose}><X size={21}/></button></header>
      <div className="fields">
        {kind==="wish-route" ? <>
          <strong>{read("title")}</strong>
          <label>Добавить в<select value={destination} onChange={event=>setDestination(event.target.value as typeof destination)}>
            <option value="menu">Меню · нужно приготовить</option>
            <option value="shopping">Покупки · готовый продукт</option>
          </select></label>
          {destination==="menu"&&categorySelect("Категория в меню",true)}
        </> : kind==="event" ? <>{input("place","Место и адрес",false,"Где встречаемся?",240)}{input("time","Во сколько сбор",false,"Например, 19:00",80)}</> : <>
          {kind==="guests" ? input("name","Имя",true) : kind==="tasks"&&current.dishId ? <strong>{read("title")}</strong> : kind!=="transfers" && input("title",kind==="roles"?"Роль или персонаж":kind==="wishes"?"Пожелание":"Название",true)}
          {kind==="guests" && options("status",attendance,"Участие","Под вопросом")}
          {kind==="tasks" && <>
            <div className="split">{input("due","Срок / время",false,"Например, 31.12 к 20:00",80)}{options("status",taskStates,"Статус","К делу")}</div>
            {team(Array.isArray(current.owners)?current.owners:[])}
          </>}
          {kind==="menu" && <>
            {categorySelect("Категория в меню",true)}
            {team(linkedTask?.owners??[])}
            <fieldset className="ingredient-editor"><legend>Ингредиенты для покупок</legend>
              <datalist id="party-products">{data.shopping.map(item=><option key={item.id} value={item.title}/>)}</datalist>
              {ingredientRows.map(item=><div key={item.key} className="ingredient-input">
                <input aria-label="Ингредиент" placeholder="Продукт" list="party-products" maxLength={130} value={item.title} onChange={event=>setIngredientRows(rows=>rows.map(row=>row.key===item.key?{...row,title:event.target.value}:row))}/>
                <input aria-label="Количество ингредиента" placeholder="Например, 500 г" maxLength={80} value={item.quantity} onChange={event=>setIngredientRows(rows=>rows.map(row=>row.key===item.key?{...row,quantity:event.target.value}:row))}/>
                <button type="button" className="icon-button" aria-label="Убрать ингредиент" onClick={()=>setIngredientRows(rows=>rows.filter(row=>row.key!==item.key))}><X size={17}/></button>
              </div>)}
              {ingredientRows.length<45&&<button type="button" className="link-button" onClick={()=>{
                const key=nextIngredient.current++;
                setIngredientRows(rows=>[...rows,{key,title:"",quantity:""}]);
              }}><Plus size={16}/> Добавить ингредиент</button>}
            </fieldset>
          </>}
          {kind==="shopping" && <><div className="split">{input("quantity","Купить всего",false,"Например, 2 уп.",80)}{options("status",purchaseStates,"Статус","Купить")}</div><div className="split">{guestSelect("buyer","Кто покупает")}{guestSelect("payer","Кто оплатил")}</div><div className="split">{payment("plan","План, ₽")}{payment("actual","Факт, ₽")}</div></>}
          {kind==="wishes" && <>
            <div className="split"><label>Тип пожелания<select value={wishKind} onChange={event=>setWishKind(event.target.value)}>{wishKinds.map(item=><option key={item}>{item}</option>)}</select></label>{guestSelect("author","От кого",false,guestId)}</div>
            {wishKind==="Еда"&&categorySelect("Категория блюда")}
          </>}
          {kind==="roles" && <>{guestSelect("guest","Кто играет")}<label className="upload-field"><ImagePlus size={19}/>Фото или мем<input type="file" name="photo" accept="image/*"/></label>
            {read("photo")&&!photoRemoved&&<button type="button" className="link-button" onClick={()=>setPhotoRemoved(true)}>Убрать текущее фото</button>}</>}
          {kind==="expenses" && <>{guestSelect("payer","Кто оплатил",true,guestId)}{payment("amount","Сумма, ₽",true)}</>}
          {kind==="transfers" && <><div className="split">{guestSelect("from","Кто отправил",true,guestId)}{guestSelect("to","Кому",true)}</div>{payment("amount","Сумма, ₽",true)}</>}
          <label>{noteText}<textarea name="note" defaultValue={read("note")} maxLength={800} rows={2}/></label>
        </>}
        {(formError||error)&&<p className="error" role="alert">{formError||error}</p>}
      </div>
      <footer className="editor-actions">
        {editor.id && kind!=="wish-route" && !(kind==="tasks"&&current.dishId) && <button className="button danger" disabled={blocked} type="button" onClick={async()=>{if(!deletePending){setDeletePending(true);return;}await onSave(kind,editor.id,null);}}>{deletePending?kind==="menu"?"Удалить блюдо и задачу":"Подтвердить удаление":"Удалить"}</button>}
        <button className="button primary" disabled={blocked} type="submit">{uploading?"Загрузка…":busy?"Сохранение…":kind==="wish-route"?"Добавить":"Сохранить"}</button>
      </footer>
    </form>
  </dialog>;
}

export default function Planner({apiBase=""}:{apiBase?:string}) {
  const [snapshot,setSnapshot]=useState<Snapshot>({revision:0,data:starter});
  const [ready,setReady]=useState(false);
  const [view,setView]=useState<View>("home");
  const [focusItem,setFocusItem]=useState("");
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
  const myTasks=openTasks.filter(task=>task.owners.includes(guestId));
  const toBuy=data.shopping.filter(s=>s.status==="Купить");
  const myPurchases=data.shopping.filter(s=>s.buyer===guestId&&(s.status==="Купить"||s.status==="Уточнить"));
  const sources=purchaseSources(data);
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
      const raw=await response.json() as Snapshot;
      const value={revision:raw.revision,data:partySchema.parse(raw.data)};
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
  useEffect(()=>{
    if(!focusItem)return;
    document.getElementById("record-"+focusItem)?.scrollIntoView({block:"start"});
    setFocusItem("");
  },[focusItem,view,data]);
  const go=(next:View,id?:string)=>{
    setView(next);setMore(false);
    if(location.hash!=="#"+next) location.hash=next;
    if(id) {
      if(next==="shopping")setFilter("Все");
      setFocusItem(id);
    }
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
      const response=await request("/api/party",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({schemaVersion:partySchemaVersion,revision:snapshot.revision,data:parsed.data})});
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
    let target:{view:"menu"|"shopping";id:string}|undefined;
    if(kind==="wish-route"&&id&&value) {
      const route=value as {destination:"menu"|"shopping";category:FoodCategory|null};
      target={view:route.destination,id:routeWish(next,id,route)};
    } else if(kind==="menu") {
      if(value)writeDish(next,id,value as {title:string;category:FoodCategory;owners:string[];note:string;ingredients:IngredientInput[]});
      else {
        next.menu=next.menu.filter(dish=>dish.id!==id);
        next.tasks=next.tasks.filter(task=>task.dishId!==id);
      }
    } else if(kind==="event") {
      if(value)next.event=value as Party["event"];
    } else if(kind!=="wish-route") {
      const collection=next[kind] as unknown as EditorValue[];
      const index=collection.findIndex(row=>row.id===id);
      if(index<0 && id){setError("Эту запись уже удалили.");return false;}
      if(kind==="wishes"&&id) {
        const dish=next.menu.find(item=>item.wishId===id);
        const wish=next.wishes.find(item=>item.id===id);
        if(value&&value.kind!=="Еда"&&(dish||wish?.purchaseId)) throw Error("Сначала уберите связь с меню или покупками");
        if(dish) {
          if(!value) dish.wishId="";
          else {
            dish.title=String(value.title);
            dish.category=(value.category??dish.category) as FoodCategory;
            value.category=dish.category;
            const task=next.tasks.find(item=>item.dishId===dish.id);
            if(task)task.title=("Приготовить: "+dish.title).slice(0,130);
          }
        }
      }
      if(index>=0 && value)collection[index]={...collection[index],...value};
      else if(index>=0)collection.splice(index,1);
      else if(value) {
        const newId=crypto.randomUUID();
        collection.push({id:newId,...value});
        if(kind==="guests"&&!activeGuest)newGuest=newId;
      }
    }
    removeUnusedAutoPurchases(next);
    const saved=await persist(next,true);
    if(saved&&newGuest)chooseGuest(newGuest);
    if(saved&&target)go(target.view,target.id);
    return saved;
  }
  const editIcon=(kind:EditorKind,id:string,label:string)=><button className="icon-button" type="button" aria-label={"Редактировать: "+label} onClick={()=>open(kind,id)}><Pencil size={17}/></button>;
  const add=(kind:EditorKind)=> <Button onClick={()=>open(kind)}><Plus size={19}/>{copy[kind].add}</Button>;
  const empty=(kind:EditorKind)=> <p className="empty">{copy[kind].empty}</p>;
  const donePurchase=(item:RecordFor<"shopping">)=>{
    if(item.status==="Куплено" && item.actual!==null){open("shopping",item.id);return;}
    void persist({...data,shopping:data.shopping.map(s=>s.id===item.id?{...s,automatic:false,status:s.status==="Куплено"?"Купить":"Куплено"}:s)});
  };
  const taskRow=(task:RecordFor<"tasks">,compact=false)=><article className="list-row" key={task.id} id={"record-"+task.id}>
    <button className={"tick "+(task.status==="Готово"?"ticked":"")} type="button" aria-label={task.status==="Готово"?"Открыть задачу":"Отметить готовой"} disabled={busy} onClick={()=>void persist({...data,tasks:data.tasks.map(t=>t.id===task.id?{...t,status:t.status==="Готово"?"К делу":"Готово"}:t)})}>{task.status==="Готово"&&<Check size={18}/>}</button>
    <div className="row-info"><strong>{task.title}</strong>{task.due&&<span className="row-meta">{task.due}</span>}{!compact&&task.note&&<p>{task.note}</p>}<People ids={task.owners} data={data}/>
      {!compact&&task.dishId&&<button type="button" className="link-button row-link" onClick={()=>go("menu",task.dishId)}>Открыть блюдо</button>}
    </div>
    {!compact&&<Badge value={task.status}/>}
    {editIcon("tasks",task.id,task.title)}
  </article>;
  const shopRow=(item:RecordFor<"shopping">,compact=false)=><article className="list-row" key={item.id} id={"record-"+item.id}>
    <button className={"tick "+(item.status==="Куплено"?"ticked":"")} type="button" aria-label={item.status==="Куплено"?"Снять отметку о покупке":"Отметить купленным"} disabled={busy} onClick={()=>donePurchase(item)}>{item.status==="Куплено"&&<Check size={18}/>}</button>
    <div className="row-info"><strong>{item.title}</strong>{(item.quantity||(!compact&&item.note))&&<p>{[item.quantity,item.note].filter(Boolean).join(" · ")}</p>}
      {sources.get(item.id)?.map(source=>compact?<span className="row-meta" key={source.id}>{source.label}</span>:<button className="link-button row-link" type="button" key={source.id} onClick={()=>go(source.view,source.id)}>{source.label}</button>)}
      {!compact&&item.buyer&&<span className="row-meta">Покупает {personName(data,item.buyer)}</span>}
      {!compact&&(item.actual!==null||item.plan!==null)&&<span className="row-meta">{item.actual!==null?"Факт "+currency(item.actual):"План "+currency(item.plan??0)}{item.payer?" · "+personName(data,item.payer):""}</span>}</div>
    {!compact&&<Badge value={item.status}/>}
    {editIcon("shopping",item.id,item.title)}
  </article>;
  const sectionHeader=(title:string,description:string,action?:ReactNode)=><header className="section-header"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>;
  const panelHead=(title:string,target:View)=><div className="panel-title"><h2>{title}</h2><button type="button" className="link-button" onClick={()=>go(target)}>Открыть <ChevronRight size={16}/></button></div>;
  const dishRow=(dish:RecordFor<"menu">)=>{
    const task=data.tasks.find(item=>item.dishId===dish.id);
    return <article className="list-row meal-row" key={dish.id} id={"record-"+dish.id}>
      <div className="row-info">
        <strong>{dish.title}</strong>
        <People ids={task?.owners??[]} data={data}/>
        {dish.note&&<p>{dish.note}</p>}
        <div className="meal-links">
          {task&&<button type="button" className="link-button" onClick={()=>go("tasks",task.id)}>Задача: {task.status}</button>}
          {dish.wishId&&<button type="button" className="link-button" onClick={()=>go("wishes",dish.wishId)}>Пожелание</button>}
        </div>
        {dish.ingredients.length>0&&<ul className="meal-ingredients">{dish.ingredients.map(ingredient=><li key={ingredient.productId}>
          <button type="button" className="link-button" onClick={()=>go("shopping",ingredient.productId)}>{data.shopping.find(item=>item.id===ingredient.productId)?.title}</button>
          {ingredient.quantity&&<span>{ingredient.quantity}</span>}
        </li>)}</ul>}
      </div>
      {editIcon("menu",dish.id,dish.title)}
    </article>;
  };
  const wishRow=(wish:RecordFor<"wishes">)=>{
    const dish=data.menu.find(item=>item.wishId===wish.id);
    return <article className="list-row meal-row" key={wish.id} id={"record-"+wish.id}>
      <div className="row-info">
        <strong>{wish.title}</strong>
        {wish.author&&<span className="row-meta">{personName(data,wish.author)}</span>}
        {wish.note&&<p>{wish.note}</p>}
        {wish.kind==="Еда"&&<div className="meal-links">
          {dish ? <button type="button" className="link-button" onClick={()=>go("menu",dish.id)}>В меню</button>
            : wish.purchaseId ? <>
              <button type="button" className="link-button" onClick={()=>go("shopping",wish.purchaseId)}>В покупках</button>
              <button type="button" className="link-button subdued" disabled={busy} onClick={()=>{
                const next=structuredClone(data);
                const item=next.wishes.find(item=>item.id===wish.id);
                if(!item)return;
                item.purchaseId="";
                removeUnusedAutoPurchases(next);
                void persist(next);
              }}>Отвязать</button>
            </> : <button type="button" className="link-button" onClick={()=>open("wish-route",wish.id)}><Plus size={16}/> В меню или покупки</button>}
        </div>}
      </div>
      {editIcon("wishes",wish.id,wish.title)}
    </article>;
  };

  function content(){
    if(view==="home"){
      const preview=myPurchases.length?myPurchases:toBuy.length?toBuy:data.shopping.filter(s=>s.status==="Уточнить");
      const tasks=myTasks.length?myTasks:openTasks;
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
        <section className="panel">{panelHead(myTasks.length?"Мои задачи":"Задачи","tasks")}{tasks.length?tasks.slice(0,3).map(t=>taskRow(t,true)):<p className="empty">Открытых задач пока нет.</p>}</section>
        <section className="panel">{panelHead(myPurchases.length?"Мне купить":"Покупки","shopping")}{preview.length?preview.slice(0,3).map(s=>shopRow(s,true)):<p className="empty">Нет покупок, которые нужно уточнить или купить.</p>}</section>
      </div>
      <div className="quick">
        <button type="button" onClick={()=>go("roles")}><Sparkles size={24}/><span><strong>Роли и мемы</strong><small>Кто кем будет на вечеринке</small></span><ChevronRight size={20}/></button>
        <button type="button" onClick={()=>go("wishes")}><MessageSquare size={24}/><span><strong>Пожелания</strong><small>Блюда, игры, музыка и другие идеи</small></span><ChevronRight size={20}/></button>
      </div>
    </>;
    }
    if(view==="tasks")return <>{sectionHeader("Задачи","Сроки, статусы и несколько ответственных на одно дело.",add("tasks"))}
      <section className="panel">{data.tasks.length?data.tasks.map(t=>taskRow(t)):empty("tasks")}</section></>;
    if(view==="menu")return <>{sectionHeader("Меню","Распишите ингредиенты и назначьте, кто готовит.",add("menu"))}
      {data.menu.length ? <div className="meal-groups">{foodCategories.map(category=>{
        const dishes=data.menu.filter(dish=>dish.category===category);
        return dishes.length>0&&<section className="panel" key={category}><div className="panel-title"><h2>{category}</h2></div>{dishes.map(dishRow)}</section>;
      })}</div> : <section className="panel">{empty("menu")}<div className="empty-action"><Button variant="secondary" onClick={()=>go("wishes")}>Открыть пожелания</Button></div></section>}
    </>;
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
    if(view==="wishes"){
      const groups=[
        ...foodCategories.map(category=>({label:category==="Другое"?"Другая еда":category,rows:data.wishes.filter(wish=>wish.kind==="Еда"&&wish.category===category)})),
        {label:"Еда без категории",rows:data.wishes.filter(wish=>wish.kind==="Еда"&&!wish.category)},
        ...wishKinds.filter(kind=>kind!=="Еда").map(kind=>({label:kind,rows:data.wishes.filter(wish=>wish.kind===kind)})),
      ];
      return <>{sectionHeader("Пожелания","Блюда отправляйте в меню, а готовые снеки — сразу в покупки.",add("wishes"))}
        {data.wishes.length ? <div className="meal-groups">{groups.filter(group=>group.rows.length>0).map(group=><section className="panel" key={group.label}>
          <div className="panel-title"><h2>{group.label}</h2></div>{group.rows.map(wishRow)}
        </section>)}</div> : <section className="panel">{empty("wishes")}</section>}
      </>;
    }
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
      {views.filter(({id})=>mobileViews.includes(id)).map(({id,label,icon:Icon})=><button type="button" aria-current={view===id?"page":undefined} className={view===id?"active":""} key={id} onClick={()=>go(id)}><Icon size={21}/><span>{label}</span></button>)}
      <button type="button" className={(more||!mobileViews.includes(view))?"active":""} aria-expanded={more} onClick={()=>setMore(!more)}><Menu size={21}/><span>Ещё</span></button>
    </nav>
    {more&&<div className="more-menu">{views.filter(({id})=>!mobileViews.includes(id)).map(({id,label,icon:Icon})=><button type="button" key={id} onClick={()=>go(id)}><Icon size={20}/>{label}</button>)}</div>}
    {editorView}
    {notice&&<div className="toast" role="status">{notice}</div>}
  </div>;
}
