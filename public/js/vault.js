// Password-derived AES-GCM encryption for everything the app stores.
export async function derive(password,salt){let material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:250000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},true,['encrypt','decrypt'])}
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

// Staying unlocked across a refresh. sessionStorage belongs to one tab and is cleared when the tab closes. It holds
// the key encrypted with a second key, which stays in IndexedDB and cannot be exported. Neither is useful alone.
const SESSION='fdmpro.session.v1',ACTIVE='fdmpro.active.v1';
export const IDLE_LIMIT=10*60*1000;

function wrappingKey(created){
  return new Promise((resolve,reject)=>{
    const opening=indexedDB.open('fdmpro-session',1);
    opening.onupgradeneeded=()=>opening.result.createObjectStore('keys');
    opening.onerror=()=>reject(opening.error);
    opening.onsuccess=()=>{
      const db=opening.result,change=db.transaction('keys','readwrite'),keys=change.objectStore('keys'),found=keys.get('wrap');
      let result;
      found.onsuccess=()=>{result=found.result;if(!result&&created){keys.put(created,'wrap');result=created}};
      change.oncomplete=()=>{db.close();resolve(result)};
      change.onabort=()=>{db.close();reject(change.error)};
    };
  });
}

export async function rememberKey(key){
  const wrap=await wrappingKey(await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']));
  const raw=b64(await crypto.subtle.exportKey('raw',key));
  sessionStorage.setItem(SESSION,JSON.stringify(await encryptJSON(raw,wrap)));
  markActive();
}
export const markActive=()=>sessionStorage.setItem(ACTIVE,Date.now());
export const hasRememberedKey=()=>sessionStorage.getItem(SESSION)!==null;
export function forgetKey(){sessionStorage.removeItem(SESSION);sessionStorage.removeItem(ACTIVE)}

/** The key from before a refresh, or null if there is none or the tab was idle for too long. */
export async function recallKey(){
  if(!hasRememberedKey()||!(Date.now()-Number(sessionStorage.getItem(ACTIVE))<IDLE_LIMIT))return null;
  const raw=await decryptJSON(JSON.parse(sessionStorage.getItem(SESSION)),await wrappingKey());
  return crypto.subtle.importKey('raw',un64(raw),{name:'AES-GCM'},true,['encrypt','decrypt']);
}
