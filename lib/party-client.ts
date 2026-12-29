const storedKey="ng2027.invite";
const invitePattern=/^[A-Za-z0-9_-]{32,100}$/;

export function pickInvite() {
  const fragment=new URLSearchParams(location.hash.slice(1));
  const invited=fragment.get("invite");
  if(invited) history.replaceState(null,"",location.pathname+location.search+"#home");
  if(invited && invitePattern.test(invited)) return invited;
  return sessionStorage.getItem(storedKey)??"";
}

export function rememberInvite(invite:string) {
  if(invite) sessionStorage.setItem(storedKey,invite);
  else sessionStorage.removeItem(storedKey);
}

export function partyFetch(base:string,invite:string,path:string,init:RequestInit={}) {
  const headers=new Headers(init.headers);
  headers.set("Authorization","Bearer "+invite);
  return fetch(base+path,{...init,headers,cache:"no-store",credentials:"omit",redirect:"error"});
}
