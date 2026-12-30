import type { Party } from "./party";

type FoodCategory = Party["menu"][number]["category"];
export type IngredientInput = { title:string; quantity:string };
type DishInput = {title:string; category:FoodCategory; owners:string[]; note:string; ingredients:IngredientInput[]};
const productKey = (name:string) => name.trim().replace(/\s+/g," ").toLocaleLowerCase("ru");

function shoppingProduct(plan:Party,title:string) {
  const match=plan.shopping.find(product=>productKey(product.title)===productKey(title));
  if(match) {
    if(match.status==="Уточнить"||match.status==="Не нужно") match.status="Купить";
    return match.id;
  }
  const id=crypto.randomUUID();
  plan.shopping.push({id,title,quantity:"",status:"Купить",buyer:"",automatic:true,payer:"",plan:null,actual:null,note:""});
  return id;
}

export function writeDish(plan:Party,id:string|undefined,input:DishInput) {
  const index=plan.menu.findIndex(dish=>dish.id===id);
  if(id&&index<0) throw Error("Блюдо уже удалено");
  const wishId=index<0?"":plan.menu[index].wishId;
  const previous=plan.menu[index]?.ingredients??[];
  const oldProducts=plan.shopping.filter(product=>previous.some(item=>item.productId===product.id));
  const ingredients=input.ingredients.map(item=>({
    productId:oldProducts.find(product=>productKey(product.title)===productKey(item.title))?.id??shoppingProduct(plan,item.title),
    quantity:item.quantity,
  }));
  const dish={title:input.title,category:input.category,note:input.note,ingredients,id:id??crypto.randomUUID(),wishId};
  if(index<0)plan.menu.push(dish);
  else plan.menu[index]=dish;
  upsertCookTask(plan,dish,input.owners);
  const wish=plan.wishes.find(item=>item.id===wishId);
  if(wish) {
    wish.title=dish.title;
    wish.category=dish.category;
  }
}

function upsertCookTask(plan:Party,dish:Party["menu"][number],owners:string[]) {
  const existing=plan.tasks.find(task=>task.dishId===dish.id);
  const title=("Приготовить: "+dish.title).slice(0,130);
  if(existing) Object.assign(existing,{title,owners});
  else plan.tasks.push({id:crypto.randomUUID(),dishId:dish.id,title,owners,due:"",status:"К делу",note:""});
}

export function routeWish(plan:Party,id:string,value:{destination:"menu"|"shopping";category:FoodCategory|null}) {
  const wish=plan.wishes.find(item=>item.id===id);
  if(!wish||wish.kind!=="Еда") throw Error("Пожелание больше недоступно");
  if(wish.purchaseId||plan.menu.some(dish=>dish.wishId===id)) throw Error("Пожелание уже добавлено");
  if(value.destination==="shopping") {
    wish.purchaseId=shoppingProduct(plan,wish.title);
    return wish.purchaseId;
  }
  if(!value.category) throw Error("Выберите категорию блюда");
  wish.category=value.category;
  writeDish(plan,undefined,{title:wish.title,category:value.category,owners:[],ingredients:[],note:wish.note});
  const dish=plan.menu[plan.menu.length-1];
  dish.wishId=id;
  return dish.id;
}

export function purchaseSources(data:Party) {
  type Source={id:string;view:"menu"|"wishes";label:string};
  const sources=new Map<string,Source[]>();
  const add=(id:string,source:Source)=>sources.set(id,[...(sources.get(id)??[]),source]);
  for(const dish of data.menu) {
    for(const ingredient of dish.ingredients) {
      add(ingredient.productId,{id:dish.id,view:"menu",label:[dish.title,ingredient.quantity].filter(Boolean).join(" — ")});
    }
  }
  for(const wish of data.wishes) if(wish.purchaseId) add(wish.purchaseId,{id:wish.id,view:"wishes",label:"Из пожеланий"});
  return sources;
}

export function removeUnusedAutoPurchases(data:Party) {
  const sources=purchaseSources(data);
  data.shopping=data.shopping.filter(item=>!item.automatic||sources.has(item.id)||item.status!=="Купить");
}
