const guestKey="ng2027.guest";

export function clearLegacyInvite() {
  if(new URLSearchParams(location.hash.slice(1)).has("invite")) {
    history.replaceState(null,"",location.pathname+location.search+"#home");
  }
}

export const pickedGuest = () => localStorage.getItem(guestKey)??"";
export function rememberGuest(id:string) {
  if(id) localStorage.setItem(guestKey,id);
  else localStorage.removeItem(guestKey);
}

export function partyFetch(base:string,path:string,init:RequestInit={}) {
  return fetch(base+path,{...init,cache:"no-store",credentials:"omit",redirect:"error"});
}
