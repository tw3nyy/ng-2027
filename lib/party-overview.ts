import type { Party } from "./party";

const midnight = Date.parse("2027-01-01T00:00:00+05:00");

export function timeUntilMidnight(now: number) {
  const seconds = Math.max(0, Math.ceil((midnight - now) / 1000));
  return [
    Math.floor(seconds / 86400),
    Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ];
}

export function partyProgress(data: Party) {
  const purchases = data.shopping.filter(item => item.status !== "Не нужно");
  const finishedPurchases = purchases.filter(item => item.status === "Куплено" || item.status === "Уже есть").length;
  const finishedTasks = data.tasks.filter(task => task.status === "Готово").length;
  const finishedDishes = data.tasks.filter(task => task.dishId && task.status === "Готово").length;
  return {
    all: { completed: finishedPurchases + finishedTasks, total: purchases.length + data.tasks.length },
    tasks: { completed: finishedTasks, total: data.tasks.length },
    shopping: { completed: finishedPurchases, total: purchases.length },
    menu: { completed: finishedDishes, total: data.menu.length },
    wishes: { completed: data.wishes.filter(wish => wish.handled).length, total: data.wishes.length },
  };
}
