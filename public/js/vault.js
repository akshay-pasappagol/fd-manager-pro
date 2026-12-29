// Password-derived AES-GCM encryption for everything the app stores.
export async function derive(password,salt){let material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])}
export function b64(buf){
  const bytes=buf instanceof Uint8Array?buf:new Uint8Array(buf);
  let binary='';
  const chunk=0x8000;
  for(let i=0;i<bytes.length;i+=chunk){
    binary+=String.fromCharCode.apply(null,bytes.subarray(i,i+chunk));
  }
  return btoa(binary);
}
export function un64(s){const bin=atob(s);const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out}

export const newSalt=()=>crypto.getRandomValues(new Uint8Array(16));

export async function encryptJSON(value,key){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(value)));
  return {iv:b64(iv),cipher:b64(cipher)};
}

/** Throws if the key is wrong or the data was changed. */
export async function decryptJSON(stored,key){
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:un64(stored.iv)},key,un64(stored.cipher));
  return JSON.parse(new TextDecoder().decode(plain));
}
