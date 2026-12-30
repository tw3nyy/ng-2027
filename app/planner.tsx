"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  Check, ChevronRight, ClipboardList, Clock3, Home, ImagePlus,
  MapPin, MessageSquare, MoreHorizontal, Pencil, Plus, ShoppingBasket, Sparkles, Users, Utensils, Wallet, X,
} from "lucide-react";
import {
  attendance, currency, foodCategories, partySchema, partySchemaVersion, purchaseStates, settlement, starter, taskStates, wishKinds,
} from "../lib/party";
import type { Collection, Party, Snapshot } from "../lib/party";
import { clearLegacyInvite, partyFetch, pickedGuest, rememberGuest } from "../lib/party-client";
import { productKey, purchaseAmounts, purchaseSources, removeUnusedAutoPurchases, routeWish, writeDish } from "../lib/meal-plan";
import type { IngredientInput } from "../lib/meal-plan";
import { partyProgress, timeUntilMidnight } from "../lib/party-overview";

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
const guestViews:readonly View[]=["guests","wallet"];
const menuViews:readonly View[]=["menu","shopping"];
const moreViews:readonly View[]=["wishes","roles"];
const taskSections=["В процессе","К делу","Готово"] as const;
type Editor = {kind:EditorKind,id?:string,confirmPurchase?:boolean};
const copy:Record<EditorKind,{add:string,empty:string}> = {
  event:{add:"Место и время",empty:""},
  guests:{add:"Добавить гостя",empty:"Добавьте людей, которые могут прийти."},
  tasks:{add:"Добавить задачу",empty:"Добавьте дело и выберите, кто за него отвечает."},
  shopping:{add:"Добавить покупку",empty:"Добавьте первую позицию в список покупок."},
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
const tabFromHash = (hash:string):View => views.find(v=>v.id===hash.replace("#",""))?.id??"home";
const purchaseReady = (item:RecordFor<"shopping">) => item.status==="Куплено"||item.status==="Уже есть";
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
function People({ids,data,request}:{ids:string[],data:Party,request:RequestParty}) {
  return <span className="people">{ids.length ? ids.map(id=>{
    const guest=data.guests.find(item=>item.id===id);
    if(!guest)return null;
    return <span className="person" key={guest.id}><GuestAvatar guest={guest} request={request}/><span>{guest.name}</span></span>;
  }) : <span className="muted-text">Без ответственных</span>}</span>;
}
type ProgressValue = {completed:number;total:number};

function Progress({label,value}:{label:string,value:ProgressValue}) {
  const percentage=value.total?Math.round(value.completed/value.total*100):0;
  return <div className="progress">
    <div className="progress-caption"><span>{label}</span><strong>{percentage}%</strong></div>
    <div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={percentage} aria-valuetext={`${value.completed} из ${value.total}`}>
      <div style={{width:percentage+"%"}}/>
    </div>
  </div>;
}

function Countdown() {
  const [now,setNow]=useState<number|null>(null);
  useEffect(()=>{
    setNow(Date.now());
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[]);
  const labels=["Дни","Часы","Минуты","Секунды"];
  const parts=now===null?null:timeUntilMidnight(now);
  return <div className="countdown" role="timer" aria-label="До Нового года по Екатеринбургу">
    {labels.map((label,index)=><div className="countdown-cell" key={label}>
      <strong>{parts?String(parts[index]).padStart(2,"0"):"––"}</strong>
      <span>{label}</span>
    </div>)}
  </div>;
}

function DoneButton({checked,label,onClick,busy}:{checked:boolean,label:string,onClick:()=>void,busy:boolean}) {
  return <button className="tick" type="button" aria-pressed={checked} aria-label={label} disabled={busy} onClick={onClick}>
    {checked&&<Check size={16}/>}
  </button>;
}
function MoreSheet({onClose,onNavigate,onSwitch}:{onClose:()=>void,onNavigate:(view:View)=>void,onSwitch:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    dialog?.showModal();
    return ()=>{if(dialog?.open)dialog.close();};
  },[]);
  return <dialog ref={ref} className="more-sheet" aria-labelledby="more-heading"
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="more-sheet-inner">
      <header className="more-sheet-head"><h2 id="more-heading">Ещё</h2><button className="icon-button" type="button" aria-label="Закрыть" onClick={onClose}><X size={20}/></button></header>
      <div className="more-sheet-options">
        {views.filter(({id})=>moreViews.includes(id)).map(({id,label,icon:Icon})=><button type="button" key={id} onClick={()=>onNavigate(id)}><Icon size={20}/><span>{label}</span><ChevronRight size={17}/></button>)}
        <button type="button" onClick={onSwitch}><Users size={20}/><span>Сменить участника</span><ChevronRight size={17}/></button>
      </div>
    </div>
  </dialog>;
}
function MenuAddSheet({onClose,onChoose}:{onClose:()=>void,onChoose:(kind:"menu"|"shopping")=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal();},[]);
  return <dialog ref={ref} className="more-sheet" aria-labelledby="menu-add-title"
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget)onClose();}}>
    <div className="more-sheet-inner">
      <header className="more-sheet-head"><h2 id="menu-add-title">Добавить в меню</h2><button className="icon-button" type="button" aria-label="Закрыть" onClick={onClose}><X size={20}/></button></header>
      <div className="more-sheet-options">
        <button type="button" onClick={()=>onChoose("menu")}><Utensils size={20}/><span>Блюдо</span><ChevronRight size={17}/></button>
        <button type="button" onClick={()=>onChoose("shopping")}><ShoppingBasket size={20}/><span>Отдельная покупка</span><ChevronRight size={17}/></button>
      </div>
    </div>
  </dialog>;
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

function usePartyPhoto(photo:string,request:RequestParty) {
  const [image,setImage]=useState<{photo:string,url:string}|null>(null);
  useEffect(()=>{
    if(!photo)return;
    const controller=new AbortController();
    let active=true;
    let objectUrl="";
    request("/api/photos?id="+encodeURIComponent(photo),{signal:controller.signal})
      .then(async response=>{if(!response.ok)throw Error();return response.blob();})
      .then(blob=>{if(active){objectUrl=URL.createObjectURL(blob);setImage({photo,url:objectUrl});}})
      .catch(()=>{if(active)setImage(null);});
    return ()=>{active=false;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);};
  },[photo,request]);
  return image?.photo===photo?image.url:"";
}

function RolePhoto({photo,request}:{photo:string,request:RequestParty}) {
  const url=usePartyPhoto(photo,request);
  return url?<img alt="" src={url}/>:<div className="role-placeholder"><Sparkles size={35}/></div>;
}

function GuestAvatar({guest,request}:{guest:Party["guests"][number],request:RequestParty}) {
  const url=usePartyPhoto(guest.photo,request);
  return <span className="avatar guest-avatar" aria-hidden="true">{url?<img alt="" src={url}/>:shortName(guest.name)}</span>;
}

function EditorDialog({editor,data,onClose,onSave,onRelated,onPurchaseDetails,busy,error,request,guestId}:{editor:Editor,data:Party,onClose:()=>void,onSave:(kind:EditorKind,id:string|undefined,value:EditorValue|null)=>Promise<boolean>,onRelated:(view:View,id:string)=>void,onPurchaseDetails:()=>void,busy:boolean,error:string,request:RequestParty,guestId:string}) {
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
  const related=kind==="shopping"&&editor.id?purchaseSources(data).get(editor.id):undefined;
  const suggested=kind==="shopping"&&editor.id?purchaseAmounts(data).get(editor.id):undefined;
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

  async function savePhoto(form:FormData) {
    const file=form.get("photo");
    if(file instanceof File&&file.size) {
      setUploading(true);
      return uploadPhoto(file,request);
    }
    return photoRemoved?"":read("photo");
  }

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
        case "guests":value={name:get("name"),status:get("status"),photo:await savePhoto(form),note};break;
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
        case "roles":value={title,guest:get("guest"),photo:await savePhoto(form),note};break;
        case "expenses":value={title,payer:get("payer"),forGuest:get("forGuest"),amount:moneyField(form,"amount"),note};break;
        case "transfers":value={from:get("from"),to:get("to"),amount:moneyField(form,"amount"),note};break;
      }
      await onSave(kind,editor.id,value);
    } catch (e) {
      setFormError(e instanceof Error?e.message:"Не удалось сохранить");
    } finally {setUploading(false);}
  }
  const noteText=kind==="roles"?"Подпись к фото":"Заметка";
  if(editor.confirmPurchase) {
    const purchased=read("status")==="Куплено";
    return <dialog ref={dialog} className="editor" aria-labelledby="purchase-confirm-title" onCancel={event=>{event.preventDefault();if(!blocked)onClose();}}>
      <div className="editor-head"><h2 id="purchase-confirm-title">{purchased?"Снять отметку о покупке?":"Отметить купленным?"}</h2><button type="button" className="icon-button" disabled={blocked} aria-label="Закрыть" onClick={onClose}><X size={21}/></button></div>
      <div className="fields"><strong>{read("title")}</strong>{(read("quantity")||suggested?.text)&&<p className="muted-text">Всего {read("quantity")||suggested?.text}</p>}{related&&related.filter(source=>source.view==="menu").length>1&&<p className="muted-text">Отметка обновится во всех блюдах с этим продуктом.</p>}{error&&<p className="error" role="alert">{error}</p>}</div>
      <footer className="editor-actions">
        <button className="button secondary" type="button" disabled={blocked} onClick={onPurchaseDetails}>Детали покупки</button>
        <button className="button primary" type="button" disabled={blocked} onClick={()=>void onSave("shopping",editor.id,{status:purchased?"Купить":"Куплено",automatic:false})}>{busy?"Сохранение…":purchased?"Вернуть к покупке":"Куплено"}</button>
      </footer>
    </dialog>;
  }
  return <dialog ref={dialog} className="editor" onCancel={event=>{event.preventDefault();if(!blocked)onClose();}}>
    <form onSubmit={submit}>
      <header className="editor-head"><h2>{kind==="wish-route"||!editor.id?copy[kind].add:"Редактировать"}</h2><button className="icon-button" disabled={blocked} type="button" aria-label="Закрыть" onClick={onClose}><X size={21}/></button></header>
      <div className="fields">
        {kind==="wish-route" ? <>
          <strong>{read("title")}</strong>
          <label>Добавить в<select value={destination} onChange={event=>setDestination(event.target.value as typeof destination)}>
            <option value="menu">Меню · нужно приготовить</option>
            <option value="shopping">Отдельная покупка</option>
          </select></label>
          {destination==="menu"&&categorySelect("Категория в меню",true)}
        </> : kind==="event" ? <>{input("place","Место и адрес",false,"Где встречаемся?",240)}{input("time","Во сколько сбор",false,"Например, 19:00",80)}</> : <>
          {kind==="guests" ? input("name","Имя",true) : kind==="tasks"&&current.dishId ? <strong>{read("title")}</strong> : kind!=="transfers" && input("title",kind==="roles"?"Роль или персонаж":kind==="wishes"?"Пожелание":"Название",true)}
          {kind==="guests" && options("status",attendance,"Участие","Под вопросом")}
          {kind==="tasks" && <>
            <div className="split">{input("due","Срок / время",false,"Например, 31.12 к 20:00",80)}{options("status",taskStates,"Статус","К делу")}</div>
            {team(Array.isArray(current.owners)?current.owners:[])}
            {read("dishId")&&<button type="button" className="link-button" onClick={()=>onRelated("menu",read("dishId"))}><Utensils size={16}/> Открыть блюдо <ChevronRight size={15}/></button>}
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
          {kind==="shopping" && <><div className="split">{input("quantity","Купить всего",false,suggested?.text||"Например, 2 уп.",80)}{options("status",purchaseStates,"Статус","Купить")}</div>{suggested&&<p className="muted-text">Оставь поле пустым, чтобы количество считалось из меню{suggested.incomplete?". Для части блюд количество ещё не указано":""}.</p>}<div className="split">{guestSelect("buyer","Кто покупает")}{guestSelect("payer","Кто оплатил")}</div><div className="split">{payment("plan","План, ₽")}{payment("actual","Факт, ₽")}</div></>}
          {related?.length? <fieldset><legend>Связано с покупкой</legend><div className="detail-links">{related.map(source=><button className="link-button" key={source.id} type="button" onClick={()=>onRelated(source.view,source.id)}>{source.label}<ChevronRight size={15}/></button>)}</div></fieldset>:null}
          {kind==="wishes" && <>
            <div className="split"><label>Тип пожелания<select value={wishKind} onChange={event=>setWishKind(event.target.value)}>{wishKinds.map(item=><option key={item}>{item}</option>)}</select></label>{guestSelect("author","От кого",false,guestId)}</div>
            {wishKind==="Еда"&&categorySelect("Категория блюда")}
          </>}
          {kind==="roles" && guestSelect("guest","Кто играет")}
          {(kind==="guests"||kind==="roles") && <><label className="upload-field"><ImagePlus size={19}/>{kind==="guests"?"Аватарка":"Фото или мем"}<input type="file" name="photo" accept="image/*"/></label>
            {read("photo")&&!photoRemoved&&<button type="button" className="link-button" onClick={()=>setPhotoRemoved(true)}>Убрать текущее фото</button>}</>}
          {kind==="expenses" && <>{guestSelect("payer","Кто оплатил",true,guestId)}{guestSelect("forGuest","Для кого (пусто — общий расход)")}{payment("amount","Сумма, ₽",true)}</>}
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
  const [more,setMore]=useState(false);
  const [menuAdd,setMenuAdd]=useState(false);
  const [taskScope,setTaskScope]=useState<"all"|"mine">("all");
  const lastGuest=useRef<View>("guests");
  const [busy,setBusy]=useState(false);
  const saving=useRef(false);
  const editing=useRef(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [connectionError,setConnectionError]=useState("");
  const [guestId,setGuestId]=useState("");
  const data=snapshot.data;
  const activeGuest=data.guests.find(guest=>guest.id===guestId);
  const account=settlement(data);
  const progress=partyProgress(data);
  const hasPlan=data.shopping.some(item=>item.plan!==null);
  const sharedExpenses=data.expenses.filter(expense=>!expense.forGuest);
  const personalExpenses=data.expenses.filter(expense=>expense.forGuest);
  const personalGroups=new Map<string,Party["expenses"]>();
  for(const expense of personalExpenses){
    const key=expense.forGuest+"/"+expense.payer;
    const group=personalGroups.get(key)??[];
    group.push(expense);
    personalGroups.set(key,group);
  }
  const hasActual=sharedExpenses.length>0||data.shopping.some(item=>item.actual!==null);
  const share=account.count&&(hasPlan||hasActual)?Math.round((hasActual?account.total:account.planned)/account.count):null;
  const myTasks=data.tasks.filter(task=>task.owners.includes(guestId));
  const products=new Map(data.shopping.map(item=>[item.id,item]));
  const amounts=purchaseAmounts(data);
  const ingredientIds=new Set(data.menu.flatMap(dish=>dish.ingredients.map(ingredient=>ingredient.productId)));
  const extras=data.shopping.filter(item=>!ingredientIds.has(item.id));
  const extraPurchases=[...extras.filter(item=>!purchaseReady(item)&&item.status!=="Не нужно"),...extras.filter(item=>purchaseReady(item)||item.status==="Не нужно")];
  const request:RequestParty=useCallback((path,init)=>partyFetch(apiBase,path,init),[apiBase]);
  const load=useCallback(async (background=false)=>{
    if(background&&(editing.current||saving.current||document.hidden))return;
    try {
      const response=await request("/api/party");
      if(!response.ok)throw Error();
      const raw=await response.json() as Snapshot;
      const value={revision:raw.revision,data:partySchema.parse(raw.data)};
      if(!background||(!editing.current&&!saving.current)) {
        setSnapshot(current=>value.revision>=current.revision?value:current);
        setReady(true);
        setConnectionError("");
      }
    } catch {setConnectionError("Нет связи с планом. Попробуйте обновить.");}
  },[request]);
  useEffect(()=>{
    setGuestId(pickedGuest());
    const change=()=>{
      clearLegacyInvite();
      setView(tabFromHash(location.hash));
    };
    change();
    window.addEventListener("hashchange",change);
    return ()=>window.removeEventListener("hashchange",change);
  },[]);
  useEffect(()=>{
    void load();
    const refresh=()=>void load(true);
    window.addEventListener("focus",refresh);
    const timer=setInterval(refresh,14000);
    return ()=>{window.removeEventListener("focus",refresh);clearInterval(timer);};
  },[load]);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(""),3200);return()=>clearTimeout(t);},[notice]);
  useEffect(()=>{
    if(guestViews.includes(view))lastGuest.current=view;
  },[view]);
  useEffect(()=>{
    if(!focusItem)return;
    const target=document.getElementById("record-"+focusItem);
    const folded=target?.closest("details");
    if(folded)folded.open=true;
    target?.scrollIntoView({block:"start"});
    setFocusItem("");
  },[focusItem,view,data]);
  const go=(next:View,id?:string)=>{
    setView(next);setMore(false);
    if(next==="tasks"&&id)setTaskScope("all");
    if(location.hash!=="#"+next) location.hash=next;
    if(id)setFocusItem(id);
    window.scrollTo({top:0,behavior:"instant"});
  };
  const open=(kind:EditorKind,id?:string,confirmPurchase=false)=>{if(!ready||saving.current)return;editing.current=true;setError("");setEditor({kind,id,confirmPurchase});};
  const close=()=>{editing.current=false;setEditor(null);setError("");};
  function chooseGuest(id:string) {
    rememberGuest(id);
    setGuestId(id);
  }
  const switchGuest=()=>{
    setMore(false);
    close();
    chooseGuest("");
  };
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
      if(response.status===409)await load();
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
      if(kind==="shopping"&&typeof value?.title==="string"){
        const title=productKey(value.title);
        const duplicate=next.shopping.some(item=>item.id!==id&&productKey(item.title)===title);
        if(duplicate&&(!id||productKey(next.shopping[index].title)!==title))throw Error("Такая покупка уже есть в списке");
      }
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
    const canUndo=item.status==="Куплено"&&item.actual===null;
    const canConfirm=canUndo||item.status==="Купить"||item.status==="Уточнить";
    open("shopping",item.id,canConfirm);
  };
  const toggleTask=(task:RecordFor<"tasks">)=>void persist({
    ...data,tasks:data.tasks.map(item=>item.id===task.id?{...item,status:task.status==="Готово"?"К делу":"Готово"}:item),
  });
  const taskRow=(task:RecordFor<"tasks">)=><article className={"list-row"+(task.status==="Готово"?" is-done":"")} key={task.id} id={"record-"+task.id}>
    <DoneButton checked={task.status==="Готово"} label={(task.status==="Готово"?"Вернуть задачу в работу: ":"Отметить задачу готовой: ")+task.title} busy={busy} onClick={()=>toggleTask(task)}/>
    <button className="task-summary" type="button" onClick={()=>open("tasks",task.id)}>
      <span className="row-info"><strong>{task.title}</strong>
        <span className="task-details">
          {task.owners.length>0&&<People ids={task.owners} data={data} request={request}/>}
          {task.due&&<span><Clock3 size={14} aria-hidden="true"/>{task.due}</span>}
        </span>
      </span>
      <ChevronRight size={16} aria-hidden="true"/>
    </button>
  </article>;
  const taskGroups=(visible:Party["tasks"],onHome=false)=><div className="task-groups">{taskSections.map(status=>{
    const tasks=visible.filter(task=>task.status===status);
    if(!tasks.length)return null;
    const label=<span className="task-group-label"><span className={"task-mark "+badgeClass[status]} aria-hidden="true"/>{status}<span className="task-group-count">{tasks.length}</span></span>;
    const rows=<div className="panel task-list">{tasks.map(taskRow)}</div>;
    const Heading=onHome?"h3":"h2";
    return status==="Готово"
      ? <details className="task-group" key={status} open={onHome||undefined}><summary>{label}<ChevronRight size={16} aria-hidden="true"/></summary>{rows}</details>
      : <section className="task-group" key={status}><Heading>{label}</Heading>{rows}</section>;
  })}</div>;
  const shopRow=(item:RecordFor<"shopping">)=>{
    const total=amounts.get(item.id);
    const quantity=item.quantity||total?.text;
    const incomplete=!item.quantity&&total?.incomplete;
    const metadata=[personName(data,item.buyer),item.status==="Уточнить"&&item.status].filter(Boolean).join(" · ");
    return <article className={"list-row"+(purchaseReady(item)?" is-done":"")} key={item.id} id={"record-"+item.id}>
    <DoneButton checked={purchaseReady(item)} label={purchaseReady(item)||item.status==="Не нужно"?"Проверить отметку: "+item.title:"Отметить купленным: "+item.title} busy={busy} onClick={()=>donePurchase(item)}/>
    <button className="task-summary" type="button" onClick={()=>open("shopping",item.id)}>
      <span className="row-info"><strong>{item.title}</strong>
        {metadata&&<span className="row-meta">{metadata}</span>}
      </span>
      <span className="shop-amount">
        {quantity&&<strong>{quantity}</strong>}
        {incomplete&&<small>{quantity?"Часть не указана":"Указать количество"}</small>}
        {(item.actual??item.plan)!==null&&<span className="shop-cost">{currency((item.actual??item.plan)!)}</span>}
      </span>
      <ChevronRight size={16} aria-hidden="true"/>
    </button>
  </article>;};
  const sectionHeader=(title:string,description:string,action?:ReactNode)=>{
    return <>
      <header className="section-header"><div><h1>{title}</h1><p>{description}</p></div>{action}</header>
      {menuViews.includes(view)&&<nav className="section-switch menu-switch" aria-label="Меню и покупки">
        {menuViews.map(id=><button type="button" key={id} aria-current={view===id?"page":undefined} onClick={()=>go(id)}>
          {id==="menu"?"Блюда":"Покупки"}
        </button>)}
      </nav>}
      {guestViews.includes(view)&&<nav className="section-switch mobile-only" aria-label="Гости и бюджет">
        {guestViews.map(id=><button type="button" key={id} aria-current={view===id?"page":undefined} onClick={()=>go(id)}>
          {id==="wallet"?"Бюджет":views.find(item=>item.id===id)?.label}
        </button>)}
      </nav>}
    </>;
  };
  const panelHead=(title:string,target:View)=><div className="panel-title"><h2>{title}</h2><button type="button" className="link-button" onClick={()=>go(target)}>Открыть <ChevronRight size={16}/></button></div>;
  const quickAdd=(kind:"shopping"|"tasks"|"menu"|"wishes")=><button type="button" className="quick-add" onClick={()=>open(kind)}><Plus size={17}/>{copy[kind].add}</button>;
  const budgetValues=<div className="budget-values">
    <div><span>Общий бюджет</span><strong>{hasPlan?currency(account.planned):"—"}</strong><small>План покупок</small></div>
    <div><span>С человека</span><strong>{share===null?"—":currency(share)}</strong><small>{hasActual?"По факту":"По плану"}</small></div>
  </div>;
  const guestRole=(id:string)=>data.roles.filter(role=>role.guest===id).map(role=>role.title).join(" · ");
  const dishRow=(dish:RecordFor<"menu">)=>{
    const task=data.tasks.find(item=>item.dishId===dish.id);
    return <article className="panel dish-card" key={dish.id} id={"record-"+dish.id}>
      <header className="dish-head">
        <h3>{dish.title}</h3>
        {editIcon("menu",dish.id,dish.title)}
      </header>
      {task&&<div className="dish-prep">
        <DoneButton checked={task.status==="Готово"} label={task.status==="Готово"?"Снять отметку о готовности блюда":"Отметить блюдо готовым"} busy={busy} onClick={()=>toggleTask(task)}/>
        <button type="button" className="dish-task" title="Открыть задачу" aria-label={"Открыть задачу: "+task.status} onClick={()=>go("tasks",task.id)}>
          <Badge value={task.status}/><ChevronRight size={14}/>
        </button>
        <People ids={task.owners} data={data} request={request}/>
      </div>}
      {dish.note&&<p className="dish-note">{dish.note}</p>}
      {dish.ingredients.length>0&&<div className="dish-ingredients">
        <h4><ShoppingBasket size={15}/> Ингредиенты</h4>
        <ul>{dish.ingredients.map(ingredient=>{
          const item=products.get(ingredient.productId);
          if(!item)return null;
          const ready=purchaseReady(item);
          return <li key={ingredient.productId}>
          <button type="button" className="dish-product" data-ready={ready} aria-label={[item.title,ingredient.quantity,item.status].filter(Boolean).join(", ")} disabled={busy} onClick={()=>donePurchase(item)}>
            {ready&&<Check size={14} aria-hidden="true"/>}
            <span className="dish-product-title">{item.title}</span>
            {(ingredient.quantity||item.status==="Не нужно")&&<span className="dish-quantity">{[ingredient.quantity,item.status==="Не нужно"&&item.status].filter(Boolean).join(" · ")}</span>}
          </button>
        </li>;})}</ul>
      </div>}
      {dish.wishId&&<button type="button" className="link-button dish-origin" onClick={()=>go("wishes",dish.wishId)}><MessageSquare size={15}/> Из пожеланий <ChevronRight size={14}/></button>}
    </article>;
  };
  const wishRow=(wish:RecordFor<"wishes">)=>{
    const dish=data.menu.find(item=>item.wishId===wish.id);
    return <article className={"list-row meal-row"+(wish.handled?" is-done":"")} key={wish.id} id={"record-"+wish.id}>
      <DoneButton checked={wish.handled} label={wish.handled?"Вернуть пожелание в список":"Отметить пожелание выполненным"} busy={busy} onClick={()=>void persist({
        ...data,wishes:data.wishes.map(item=>item.id===wish.id?{...item,handled:!item.handled}:item),
      })}/>
      <div className="row-info">
        <strong>{wish.title}</strong>
        {wish.author&&<span className="row-meta">{personName(data,wish.author)}</span>}
        {wish.note&&<p>{wish.note}</p>}
        {wish.kind==="Еда"&&<div className="meal-links">
          {dish ? <button type="button" className="link-button" onClick={()=>go("menu",dish.id)}>В меню</button>
            : wish.purchaseId ? <>
              <button type="button" className="link-button" onClick={()=>open("shopping",wish.purchaseId)}>Открыть покупку</button>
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
    if(view==="home")return (
      <div className="bento">
        <section className="panel countdown-panel">
          <div className="countdown-title"><Clock3 size={19}/><h2>До Нового года</h2></div>
          <Countdown/>
          <Progress label="Готовность к вечеринке" value={progress.all}/>
        </section>
        <section className="panel logistics-panel">
          <button className="event-link" type="button" onClick={()=>open("event")}>
            <span className="event-icon"><MapPin size={19}/></span>
            <span className="event-info"><strong>Место и время</strong>
              <span>{["31 дек",data.event.time,data.event.place].filter(Boolean).join(" · ")}</span>
            </span>
            <Pencil size={16}/>
          </button>
          <button className="event-link" type="button" onClick={()=>go("guests")}>
            <span className="event-icon"><Users size={19}/></span>
            <span className="event-info"><strong>Гости</strong><span>Подтвердили участие: {account.count} из {data.guests.length}</span></span>
            <ChevronRight size={16}/>
          </button>
        </section>
        <section className="home-tasks">
          <div className="panel-title"><h2>Мои задачи</h2><button type="button" className="link-button" onClick={()=>{setTaskScope("all");go("tasks");}}>Все задачи <ChevronRight size={16}/></button></div>
          {myTasks.length?taskGroups(myTasks,true):<div className="panel"><p className="empty">У тебя пока нет назначенных задач.</p></div>}
          {quickAdd("tasks")}
        </section>
        <section className="panel budget-panel">{panelHead("Бюджет","wallet")}{budgetValues}</section>
        <section className="panel logistics-panel shortcuts">
          <button className="event-link" type="button" onClick={()=>go("menu")}><span className="event-icon"><Utensils size={19}/></span><strong>Меню</strong><ChevronRight size={16}/></button>
          <button className="event-link" type="button" onClick={()=>go("wishes")}><span className="event-icon"><MessageSquare size={19}/></span><strong>Пожелания</strong><ChevronRight size={16}/></button>
          <button className="event-link" type="button" onClick={()=>go("roles")}><span className="event-icon"><Sparkles size={19}/></span><strong>Роли и мемы</strong><ChevronRight size={16}/></button>
        </section>
      </div>
    );
    if(view==="tasks"){
      const visible=taskScope==="mine"?myTasks:data.tasks;
      const completed=visible.filter(task=>task.status==="Готово").length;
      return <>{sectionHeader("Задачи","Сроки и ответственные за подготовку.",add("tasks"))}
        <div className="task-tools">
          <div className="task-scope" role="group" aria-label="Показать задачи">
            <button type="button" aria-pressed={taskScope==="all"} onClick={()=>setTaskScope("all")}>Все</button>
            <button type="button" aria-pressed={taskScope==="mine"} onClick={()=>setTaskScope("mine")}>Мои</button>
          </div>
          <span className="task-count">{completed} из {visible.length} готовы</span>
        </div>
        {visible.length?taskGroups(visible):<section className="panel">{taskScope==="mine"?<p className="empty">У тебя пока нет назначенных задач.</p>:empty("tasks")}</section>}
      </>;
    }
    if(view==="menu")return <>{sectionHeader("Меню","Блюда, ингредиенты и покупки к празднику.",<Button onClick={()=>setMenuAdd(true)}><Plus size={19}/>Добавить</Button>)}
      <div className="panel progress-panel"><Progress label="Блюда готовы" value={progress.menu}/></div>
      {data.menu.length ? <div className="dish-groups">{foodCategories.map(category=>{
        const dishes=data.menu.filter(dish=>dish.category===category);
        return dishes.length>0&&<section className="dish-group" key={category}><h2>{category}</h2><div className="dish-grid">{dishes.map(dishRow)}</div></section>;
      })}</div> : <section className="panel">{empty("menu")}<div className="empty-action"><Button variant="secondary" onClick={()=>go("wishes")}>Открыть пожелания</Button></div></section>}
      <section className="panel extra-purchases">
        <div className="panel-title"><h2>Остальные покупки</h2></div>
        {extraPurchases.length?extraPurchases.map(shopRow):<p className="empty">Пока все покупки входят в блюда.</p>}
        {quickAdd("shopping")}
      </section>
    </>;
    if(view==="shopping"){
      const groups=[
        {label:"Купить",items:data.shopping.filter(item=>!purchaseReady(item)&&item.status!=="Не нужно")},
        {label:"Куплено или уже есть",items:data.shopping.filter(purchaseReady)},
        {label:"Не нужно",items:data.shopping.filter(item=>item.status==="Не нужно")},
      ];
      return <>{sectionHeader("Покупки","Общее количество продуктов по всем блюдам.",add("shopping"))}
        {data.shopping.length?<div className="shopping-groups">{groups.filter(group=>group.items.length).map(group=><section className="panel" key={group.label}>
          <div className="panel-title"><h2>{group.label}</h2></div>{group.items.map(shopRow)}
        </section>)}</div>:<section className="panel">{empty("shopping")}</section>}
      </>;
    }
    if(view==="guests")return <>{sectionHeader("Гости",`${account.count} подтвердили участие · ${data.guests.filter(g=>g.status==="Под вопросом").length} под вопросом`,add("guests"))}
      {data.guests.length?<div className="passes" role="group" aria-label="Пропуска участников">{data.guests.map(g=>{
        const role=guestRole(g.id);
        return <article className="panel party-pass" key={g.id}>
        <button type="button" className="pass-identity" onClick={()=>open("guests",g.id)}>
          <GuestAvatar guest={g} request={request}/>
          <span className="row-info"><strong>{g.name}</strong>{role?<span className="pass-role"><Sparkles size={14} aria-hidden="true"/><span>{role}</span></span>:<span className="row-meta">Роль пока не назначена</span>}<span className="mobile-only pass-summary-status"><Badge value={g.status}/></span></span>
          <ChevronRight className="pass-chevron" size={18} aria-hidden="true"/>
        </button>
        <div className="pass-footer desktop-only">{g.note&&<p>{g.note}</p>}
          <select className={"pass-status "+badgeClass[g.status]} aria-label={"Участие: "+g.name} value={g.status} disabled={busy} onChange={event=>void persist({...data,guests:data.guests.map(x=>x.id===g.id?{...x,status:event.target.value as typeof g.status}:x)})}>{attendance.map(status=><option key={status}>{status}</option>)}</select>
        </div>
      </article>;})}</div>:<section className="panel">{empty("guests")}</section>}</>;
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
        <div className="panel progress-panel"><Progress label="Идеи выполнены" value={progress.wishes}/></div>
        {data.wishes.length ? <div className="meal-groups">{groups.filter(group=>group.rows.length>0).map(group=><section className="panel" key={group.label}>
          <div className="panel-title"><h2>{group.label}</h2></div>{group.rows.map(wishRow)}
        </section>)}</div> : <section className="panel">{empty("wishes")}</section>}
      </>;
    }
    return <>{sectionHeader("Общий счёт","Общие расходы делятся между гостями со статусом «Иду».",add("expenses"))}
      <section className="panel budget-panel">{budgetValues}<div className="budget-spent"><span>Потрачено</span><strong>{currency(account.total)}</strong></div></section>
      {personalGroups.size>0&&<section className="panel wallet-panel">
        <div className="panel-title"><h2>Личные покупки</h2></div>
        {data.transfers.length>0&&<p className="hint">Здесь суммы покупок. Переводы учтены в балансе гостей.</p>}
        {[...personalGroups].map(([key,expenses])=>{
          const {forGuest,payer}=expenses[0];
          const owner=data.guests.find(guest=>guest.id===forGuest);
          const selfPaid=forGuest===payer;
          return <details className="personal-purchase" key={key}>
            <summary className="list-row">
              {owner&&<GuestAvatar guest={owner} request={request}/>}
              <span className="row-info">
                <strong>{personName(data,forGuest)}{!selfPaid&&" → "+personName(data,payer)}</strong>
                <span className="row-meta">{selfPaid?"Оплатил сам":expenses.map(expense=>expense.title).join(" · ")}</span>
              </span>
              <strong className={selfPaid?"":"shop-cost"}>{currency(expenses.reduce((total,expense)=>total+expense.amount,0))}</strong>
              <ChevronRight className="personal-chevron" size={16} aria-hidden="true"/>
            </summary>
            {expenses.map(expense=><article className="list-row personal-purchase-item" key={expense.id}>
              <div className="row-info"><strong>{expense.title}</strong>{expense.note&&<p>{expense.note}</p>}</div>
              <strong>{currency(expense.amount)}</strong>{editIcon("expenses",expense.id,expense.title)}
            </article>)}
          </details>;
        })}
      </section>}
      <section className="panel wallet-panel"><div className="panel-title"><h2>Баланс гостей</h2></div>
        {account.unattributed>0&&<p className="hint">Укажи, кто оплатил покупки на {currency(account.unattributed)}, чтобы свести баланс.</p>}
        {account.count===0&&<p className="empty">Доля появится, когда кто-нибудь отметит «Иду».</p>}
        {(account.count>0||personalExpenses.length>0)&&account.balances.map(g=><article className="list-row" key={g.id}><GuestAvatar guest={g} request={request}/><div className="row-info"><strong>{g.name}</strong><span className="row-meta">Оплачено общих {currency(g.paid)} · доля {currency(g.share)}</span>{g.personal!==0&&<span className="row-meta">За личные покупки {g.personal>0?"+":""}{currency(g.personal)}</span>}</div><strong className={g.balance>0?"gain":g.balance<0?"loss":""}>{g.balance>0?"+":""}{currency(g.balance)}</strong></article>)}
      </section>
      <section className="panel wallet-panel"><div className="panel-title"><h2>Отдельные расходы</h2></div>
        {sharedExpenses.length?sharedExpenses.map(x=><article className="list-row" key={x.id}><div className="row-info"><strong>{x.title}</strong><span className="row-meta">{personName(data,x.payer)}</span>{x.note&&<p>{x.note}</p>}</div><strong>{currency(x.amount)}</strong>{editIcon("expenses",x.id,x.title)}</article>):empty("expenses")}</section>
      <section className="panel wallet-panel"><div className="panel-title"><h2>Переводы</h2>{add("transfers")}</div>
        {data.transfers.length?data.transfers.map(x=><article className="list-row" key={x.id}><div className="row-info"><strong>{personName(data,x.from)} → {personName(data,x.to)}</strong>{x.note&&<p>{x.note}</p>}</div><strong>{currency(x.amount)}</strong>{editIcon("transfers",x.id,"перевод")}</article>):empty("transfers")}</section>
    </>;
  }
  const editorView=editor&&<EditorDialog key={editor.kind+editor.id+Boolean(editor.confirmPurchase)} editor={editor} data={data} busy={busy} error={error} onClose={close} onSave={edit} onRelated={(next,id)=>{close();go(next,id);}} onPurchaseDetails={()=>open("shopping",editor.id)} request={request} guestId={activeGuest?.id??""}/>;
  if(!ready||!activeGuest) return <main className="invite-screen"><div className="invite-card">
    <span className="brand-mark"><Sparkles size={24}/></span>
    <h1>{ready?"Кто ты?":"НГ 2027"}</h1>
    {ready ? <>
      <p>Выбери своё имя, чтобы открыть общий план.</p>
      <div className="guest-picker">{data.guests.map(guest=><button type="button" className="guest-option" key={guest.id} onClick={()=>chooseGuest(guest.id)}><GuestAvatar guest={guest} request={request}/><strong>{guest.name}</strong><ChevronRight size={18}/></button>)}</div>
      <button type="button" className="link-button" onClick={()=>open("guests")}><Plus size={16}/> Меня нет в списке</button>
    </> : <>
      <p role="status">{connectionError||"Загружаем список гостей…"}</p>
      {connectionError&&<Button variant="secondary" onClick={()=>void load()}>Повторить</Button>}
    </>}
  </div>{editorView}</main>;
  return <div className="app">
    <aside className="sidebar">
      <button className="brand" type="button" onClick={()=>go("home")}><span className="brand-mark"><Sparkles size={23}/></span><span>НГ <b>2027</b></span></button>
      <nav aria-label="Разделы">{views.map(({id,label,icon:Icon})=><button key={id} type="button" className={view===id?"active":""} aria-current={view===id?"page":undefined} onClick={()=>go(id)}><Icon size={21}/>{label}</button>)}</nav>
    </aside>
    <main>
      <header className="top"><button className="mobile-brand brand" type="button" onClick={()=>go("home")}><span className="brand-mark"><Sparkles size={19}/></span>НГ <b>2027</b></button><span className="crumb">План вечеринки</span><button className="profile-switch" type="button" onClick={switchGuest} aria-label="Сменить участника" title="Сменить участника"><GuestAvatar guest={activeGuest} request={request}/><span>{activeGuest.name}</span><ChevronRight size={16}/></button></header>
      {connectionError&&<div className="connection-error"><p>{connectionError}</p><Button variant="secondary" onClick={()=>void load()}>Обновить</Button></div>}
      <div className={view==="guests"?"content guests-page":"content"} key={view}>{content()}</div>
    </main>
    <nav className="mobile-nav" aria-label="Разделы на телефоне">
      <button type="button" aria-current={view==="home"?"page":undefined} onClick={()=>go("home")}><Home size={20}/><span>Главная</span></button>
      <button type="button" aria-current={menuViews.includes(view)?"page":undefined} onClick={()=>go("menu")}><Utensils size={20}/><span>Меню</span></button>
      <button type="button" aria-current={view==="tasks"?"page":undefined} onClick={()=>go("tasks")}><ClipboardList size={20}/><span>Задачи</span></button>
      <button type="button" aria-current={guestViews.includes(view)?"page":undefined} onClick={()=>go(lastGuest.current)}><Users size={20}/><span>Гости</span></button>
      <button type="button" aria-current={moreViews.includes(view)?"page":undefined} aria-haspopup="dialog" aria-expanded={more} onClick={()=>setMore(true)}><MoreHorizontal size={20}/><span>Ещё</span></button>
    </nav>
    {more&&<MoreSheet onClose={()=>setMore(false)} onNavigate={go} onSwitch={switchGuest}/>}
    {menuAdd&&<MenuAddSheet onClose={()=>setMenuAdd(false)} onChoose={kind=>{setMenuAdd(false);open(kind);}}/>}
    {editorView}
    {notice&&<div className="toast" role="status">{notice}</div>}
  </div>;
}
