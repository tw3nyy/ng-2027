import { z } from "zod";

export const attendance = ["Иду", "Под вопросом", "Пас"] as const;
export const taskStates = ["К делу", "В процессе", "Готово"] as const;
export const purchaseStates = ["Уточнить", "Купить", "Куплено", "Уже есть", "Не нужно"] as const;
export const wishKinds = ["Еда", "Музыка", "Игры", "Другое"] as const;
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,60}$/);
const person = z.union([id, z.literal("")]);
const title = z.string().trim().min(1).max(130);
const note = z.string().trim().max(800);
const cents = z.number().int().min(0).max(100_000_000);
const short = z.string().trim().max(80);

export const partySchema = z.object({
  event: z.object({ place: z.string().trim().max(240), time: short }),
  guests: z.array(z.object({id, name:title, status:z.enum(attendance), note})).max(75),
  tasks: z.array(z.object({id, title, owners:z.array(id).max(12), due:short, status:z.enum(taskStates), note})).max(160),
  shopping: z.array(z.object({id, title, quantity:short, status:z.enum(purchaseStates), payer:person, plan:cents.nullable(), actual:cents.nullable(), note})).max(240),
  wishes: z.array(z.object({id, title, kind:z.enum(wishKinds), author:person, note})).max(150),
  roles: z.array(z.object({id, title, guest:person, photo:person, note})).max(75),
  expenses: z.array(z.object({id, title, payer:id, amount:cents.min(1), note})).max(160),
  transfers: z.array(z.object({id, from:id, to:id, amount:cents.min(1), note})).max(160),
}).superRefine((data, ctx) => {
  for (const [key, items] of Object.entries(data)) {
    if (Array.isArray(items) && new Set(items.map(item => item.id)).size !== items.length) {
      ctx.addIssue({code:"custom", path:[key], message:"Найдены повторяющиеся записи"});
    }
  }
  const people = new Set(data.guests.map(guest=>guest.id));
  const names = new Set(data.guests.map(guest=>guest.name.toLocaleLowerCase("ru")));
  if(names.size !== people.size) ctx.addIssue({code:"custom",path:["guests"],message:"У гостей должны быть разные имена"});
  const refs = [
    ...data.tasks.flatMap(task=>task.owners),
    ...data.shopping.map(item=>item.payer),
    ...data.wishes.map(wish=>wish.author),
    ...data.roles.map(role=>role.guest),
    ...data.expenses.map(expense=>expense.payer),
    ...data.transfers.flatMap(transfer=>[transfer.from,transfer.to]),
  ];
  if(refs.some(ref=>ref && !people.has(ref))) {
    ctx.addIssue({code:"custom",path:["guests"],message:"Этот гость указан в другой записи. Сначала уберите его оттуда"});
  }
  if(data.tasks.some(task=>new Set(task.owners).size !== task.owners.length)) {
    ctx.addIssue({code:"custom",path:["tasks"],message:"У задачи повторяется ответственный"});
  }
  if(data.transfers.some(t=>t.from===t.to)) {
    ctx.addIssue({code:"custom",path:["transfers"],message:"Выберите разных отправителя и получателя"});
  }
});

export type Party = z.infer<typeof partySchema>;
export type Collection = Exclude<keyof Party,"event">;
export type Snapshot = {revision:number, data:Party};

export const starter:Party = {
  event:{place:"",time:""}, guests:[], expenses:[], transfers:[], wishes:[],
  tasks:[
    {id:"menu",title:"Согласовать меню и порции",owners:[],due:"",status:"К делу",note:""},
    {id:"table",title:"Накрыть на стол",owners:[],due:"",status:"К делу",note:""},
    {id:"midnight",title:"Встретить 2027",owners:[],due:"00:00",status:"К делу",note:""},
  ],
  shopping:[
    ["chicken","Куриное филе","Ананасовый салат и «Цезарь»"],
    ["pineapple","Ананасы","На фирменный салат"],
    ["cheese","Сыр","Салаты и пицца"],
    ["dumplings","Пельмени","К сметанному соусу"],
    ["soda","Газировка",""],
  ].map(([id,title,note])=>({id,title,note,quantity:"",status:"Уточнить",payer:"",plan:null,actual:null})),
  roles:[],
};

export function settlement(data:Party) {
  const people = data.guests.filter(g=>g.status==="Иду");
  const charges = [
    ...data.shopping.filter(s=>s.actual !== null).map(s=>({payer:s.payer,amount:s.actual??0})),
    ...data.expenses,
  ];
  const total = charges.reduce((sum,c)=>sum+c.amount,0);
  const unattributed = charges.filter(c=>!c.payer).reduce((sum,c)=>sum+c.amount,0);
  const roundedShare = people.length ? Math.floor(total/people.length) : 0;
  const remainder = people.length ? total % people.length : 0;
  const balances = data.guests.map(guest=>{
    const position = people.findIndex(g=>g.id===guest.id);
    const paid = charges.filter(c=>c.payer===guest.id).reduce((sum,c)=>sum+c.amount,0);
    const share = position<0 ? 0 : roundedShare + Number(position<remainder);
    const sent = data.transfers.filter(t=>t.from===guest.id).reduce((sum,t)=>sum+t.amount,0);
    const received = data.transfers.filter(t=>t.to===guest.id).reduce((sum,t)=>sum+t.amount,0);
    return {...guest,paid,share,balance:paid-share+sent-received};
  });
  return {total,unattributed,balances,count:people.length,planned:data.shopping.reduce((n,x)=>n+(x.plan??0),0)};
}

const rubles = new Intl.NumberFormat("ru-RU",{style:"currency",currency:"RUB",minimumFractionDigits:0,maximumFractionDigits:2});
export const currency = (amount:number) => rubles.format(amount/100);
