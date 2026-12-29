const storedKey="ng2027.invite";
const guestKey="ng2027.guest";
const invitePattern=/^[A-Za-z0-9_-]{32,100}$/;

export function pickInvite() {
  const fragment=new URLSearchParams(location.hash.slice(1));
  const invited=fragment.get("invite");
  if(invited && invitePattern.test(invited)) {
    rememberInvite(invited);
    history.replaceState(null,"",location.pathname+location.search+"#home");
    return invited;
  }
  return sessionStorage.getItem(storedKey)??"";
}

export function rememberInvite(invite:string) {
  if(invite) sessionStorage.setItem(storedKey,invite);
  else sessionStorage.removeItem(storedKey);
}

export const pickedGuest = () => localStorage.getItem(guestKey)??"";
export function rememberGuest(id:string) {
  if(id) localStorage.setItem(guestKey,id);
  else localStorage.removeItem(guestKey);
}

export function partyFetch(base:string,invite:string,path:string,init:RequestInit={}) {
  const headers=new Headers(init.headers);
  headers.set("Authorization","Bearer "+invite);
  return fetch(base+path,{...init,headers,cache:"no-store",credentials:"omit",redirect:"error"});
}
