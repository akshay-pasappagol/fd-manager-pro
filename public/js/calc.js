// Calculations and formatting. No page or storage access, so all of it can be unit tested.
export const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(Number(n)||0);
export const fmtDate=s=>s?new Date(s+'T00:00:00').toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}):'—';
export const days=s=>Math.round((new Date(s+'T00:00:00')-new Date(new Date().toDateString()))/86400000);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function status(x){
  if(x.status==='Broken')return 'Broken';
  // Transfer only moves FD between accounts — deposit stays in portfolio
  let d=days(x.maturity);return d<0?'Matured':d<=30?'Maturing soon':'Active';
}
export function isOpenDeposit(x){return (x.status||'')!=='Broken'}
export function principal(x){return Number(x.amount||0)+(x.additions||[]).reduce((a,v)=>a+Number(v.amount||0),0)}
/** Maturity from amount kept, rate (% p.a.), and exact tenure (opening → maturity).
 *  FD (cumulative): compound interest P×(1+r/n)^(n×t)
 *  FD (payout options): still show compound equivalent of principal growth for estimate
 *  RD: monthly instalment M over N months → M×[((1+rm)^N−1)/rm]×(1+rm)  (instalment at start of each month)
 */
export function estimate(x){
  const P=principal(x);
  const r=Number(x.rate)/100;
  const n=Number(x.frequency)||4;
  const open=new Date(x.opened+'T00:00:00');
  const mat=new Date(x.maturity+'T00:00:00');
  const daysTotal=Math.max(0,(mat-open)/86400000);
  const t=daysTotal/365.25; // years
  if(x.type==='RD'){
    const m=Number(x.amount)||0; // amount kept = monthly instalment for RD
    const months=Math.max(1,Math.round(daysTotal/30.4375));
    const rm=r/12;
    if(rm<=0) return m*months;
    // Standard RD maturity (instalments at beginning of period)
    return m*((Math.pow(1+rm,months)-1)/rm)*(1+rm);
  }
  // FD — compound interest on total amount kept (principal + additions)
  if(r<=0||t<=0) return P;
  return P*Math.pow(1+r/n,n*t);
}
export function tenureLabel(x){
  const open=new Date(x.opened+'T00:00:00');
  const mat=new Date(x.maturity+'T00:00:00');
  const daysTotal=Math.max(0,Math.round((mat-open)/86400000));
  const y=Math.floor(daysTotal/365.25);
  const m=Math.floor((daysTotal-y*365.25)/30.4375);
  const d=Math.round(daysTotal-y*365.25-m*30.4375);
  const parts=[];
  if(y) parts.push(y+(y===1?' year':' years'));
  if(m) parts.push(m+(m===1?' month':' months'));
  if(d&&!y) parts.push(d+(d===1?' day':' days'));
  return parts.join(' ')|| (daysTotal+' days');
}
export function accountBalance(acc){
  if(!acc)return 0;
  let bal=Number(acc.seedBalance||0);
  (acc.history||[]).forEach(h=>{bal+=Number(h.amount||0)});
  return bal;
}

/** Today's date in the user's own time zone. toISOString() would give yesterday in India before 5:30 am. */
export const todayISO=(d=new Date())=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');

/** Quote a CSV cell, and stop spreadsheets from running text that starts like a formula. */
export function csvCell(v){
  let s=String(v??'');
  if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s))s="'"+s;
  return '"'+s.replaceAll('"','""')+'"';
}

export const emptyData=()=>({deposits:[],members:[{id:'self',name:'Self',relation:'Primary user'}],documents:[],accounts:[],activity:[]});

/** Bring stored or restored records to the current shape, dropping anything unusable. */
export function normalise(raw){
  if(!raw||typeof raw!=='object'||!Array.isArray(raw.deposits))throw new Error('This file does not contain FD Manager Pro records.');
  const list=v=>Array.isArray(v)?v.filter(x=>x&&typeof x==='object'):[];
  const out={deposits:list(raw.deposits),members:list(raw.members),documents:list(raw.documents),accounts:list(raw.accounts),activity:list(raw.activity)};
  if(!out.members.some(m=>m.id==='self'))out.members.unshift(emptyData().members[0]);
  out.deposits.forEach(d=>{
    d.type=d.type==='RD'?'RD':'FD';
    // Old "Transferred" status meant the account changed, not that the deposit closed
    if(d.status==='Transferred')d.status=undefined;
    if(!/^data:image\/(jpeg|png|webp|gif);base64,/.test(d.receiptPhoto||''))d.receiptPhoto=null;
  });
  return out;
}

/** How much of the term has passed, from 0 to 100. */
export function progress(x,now=Date.now()){
  const start=new Date(x.opened+'T00:00:00').getTime(),end=new Date(x.maturity+'T00:00:00').getTime();
  if(!(end>start))return 100;
  return Math.round(Math.min(1,Math.max(0,(now-start)/(end-start)))*100);
}
