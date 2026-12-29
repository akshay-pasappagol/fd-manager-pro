import {money,fmtDate,days,esc,status,isOpenDeposit,principal,estimate,tenureLabel,progress,accountBalance,todayISO,csvCell,emptyData,normalise} from './calc.js';
import {derive,b64,un64,newSalt,encryptJSON,decryptJSON,rememberKey,recallKey,forgetKey,hasRememberedKey,markActive,IDLE_LIMIT} from './vault.js';

const $=id=>document.getElementById(id), STORE='fdmpro.enc.v3', SALT='fdmpro.salt.v3', REM='fdmpro.rem.v3', REM_OFF='fdmpro.remindersOff.v1', PAGE='fdmpro.page.v1';
const remindersOn=()=>'Notification'in window&&Notification.permission==='granted'&&!localStorage.getItem(REM_OFF);
let data=emptyData(),key=null,additions=[],pendingPhoto=null;
const uid=()=>crypto.randomUUID();
const icon=name=>`<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const BANNER_ICONS={created:'check',updated:'pencil',deleted:'trash',enabled:'bell',disabled:'off',done:'check'};
let bannerTimer;
/** Show the result of an action. The kind sets the colour and icon. */
function banner(kind,title,detail=''){
  const el=$('banner');
  el.className='banner';void el.offsetWidth; // restart the animation when banners follow each other
  el.innerHTML=`<span class="bannericon">${icon(BANNER_ICONS[kind])}</span><div><b>${esc(title)}</b>${detail?`<div>${esc(detail)}</div>`:''}</div><button type="button" data-hide-banner aria-label="Dismiss">${icon('x')}</button>`;
  el.className='banner show '+kind;
  clearTimeout(bannerTimer);bannerTimer=setTimeout(hideBanner,5000);
}
function hideBanner(){$('banner').classList.remove('show')}
/** Open a dialog headed in the colour of what it does: create, read, update or remove. */
function openDialog(id,mode){$(id).dataset.mode=mode;$(id).showModal()}
/** A round badge with initials, always the same colour for the same name. */
function avatar(name){
  const words=String(name||'?').trim().split(/\s+/),letters=words.slice(0,2).map(w=>[...w][0]).join('').toUpperCase();
  return `<span class="avatar a${[...String(name)].reduce((n,c)=>n+c.codePointAt(0),0)%6}" aria-hidden="true">${esc(letters)}</span>`;
}
function memberName(id){return data.members.find(m=>m.id===id)?.name||'Unknown'}
function accountLabel(a){return `${a.accountNo} · ${a.bank} (${memberName(a.holder)})`}
function accountById(id){return data.accounts.find(a=>a.id===id)}

function accountPrincipalLinked(accId){
  return data.deposits.filter(d=>d.accountId===accId && isOpenDeposit(d)).reduce((s,d)=>s+principal(d),0);
}

async function persist(){
  if(!key) throw new Error('App is locked. Unlock again and retry.');
  const payload=JSON.stringify(await encryptJSON(data,key));
  try{
    localStorage.setItem(STORE,payload);
  }catch(cause){
    throw new Error('Storage full. Remove large receipt photos or clear old data, then try again.',{cause});
  }
}
/** Save, then redraw. If saving fails, reload the last saved records so the screen never shows unsaved data. */
async function saveAndRender(kind,title,detail){
  try{await persist();banner(kind,title,detail)}
  catch(err){await reloadSaved();showMessage(err.message)}
  renderAll();
}
async function reloadSaved(){
  try{data=normalise(await decryptJSON(JSON.parse(localStorage.getItem(STORE)),key))}catch{/* keep what is on screen */}
}

async function unlock(){
  const password=$('password').value,fail=text=>{key=null;$('lockError').textContent=text};
  if(password.length<8)return fail('Use at least 8 characters.');
  $('unlockBtn').disabled=true;$('lockError').textContent='';
  try{
    const salt=localStorage.getItem(SALT),stored=localStorage.getItem(STORE);
    if(!salt||!stored){
      if(password!==$('confirmPassword').value)return fail('Passwords do not match.');
      const fresh=newSalt();
      key=await derive(password,fresh);
      await persist();
      localStorage.setItem(SALT,b64(fresh));
      navigator.storage?.persist?.();
    }else{
      key=await derive(password,un64(salt));
      data=normalise(await decryptJSON(JSON.parse(stored),key));
    }
  }catch(err){
    return fail(err.message?.startsWith('Storage full')?err.message:'Incorrect password or data cannot be decrypted.');
  }finally{$('unlockBtn').disabled=false}
  $('password').value='';$('confirmPassword').value='';
  await stayUnlocked();
  showApp();
}
function showApp(){
  $('lockscreen').classList.add('hidden');$('app').classList.remove('hidden');
  renderAll();checkReminders();
}
/** Keep this tab unlocked across a refresh. If the browser refuses, a refresh asks for the password as before. */
async function stayUnlocked(){
  try{await rememberKey(key)}catch(err){forgetKey();console.warn('A refresh will lock the app',err)}
}
/** After a refresh, carry on where the tab was. Anything unexpected leads to the lock screen. */
async function resume(){
  if(!hasRememberedKey())return;
  $('lockscreen').classList.add('hidden');
  try{
    const remembered=await recallKey();
    if(!remembered)throw Error('Idle for too long');
    data=normalise(await decryptJSON(JSON.parse(localStorage.getItem(STORE)),remembered));
    key=remembered;
    showApp();
    const page=sessionStorage.getItem(PAGE);
    if(page&&$('page-'+page))go(page);
  }catch{
    key=null;forgetKey();
    $('app').classList.add('hidden');$('lockscreen').classList.remove('hidden');
  }
}
function lock(){forgetKey();sessionStorage.removeItem(PAGE);location.reload()}
$('unlockBtn').onclick=unlock;for(const id of ['password','confirmPassword'])$(id).addEventListener('keydown',e=>{if(e.key==='Enter')unlock()});
if(localStorage.getItem(SALT)&&localStorage.getItem(STORE)){$('lockTitle').textContent='Welcome back';$('lockHint').textContent='Enter your app password to unlock your encrypted records.';$('confirmWrap').classList.add('hidden');$('unlockBtn').textContent='Unlock'}
function closeDialog(id){$(id).close()}

/** Ask a question in a dialog. Resolves to the typed text (or true), or null if cancelled. Passwords stay hidden, unlike with prompt(). */
let finishAsk=null;
function ask(message,{input=null,value='',ok='Continue',cancel=true}={}){
  $('askDialog').dataset.mode=ok.startsWith('Delete')?'remove':'';
  const dialog=$('askDialog'),field=$('askInput');
  finishAsk?.(null);
  $('askMessage').textContent=message;$('askOk').textContent=ok;
  $('askCancel').classList.toggle('hidden',!cancel);
  field.classList.toggle('hidden',!input);field.type=input||'text';field.value=value;field.autocomplete='off';
  return new Promise(resolve=>{
    finishAsk=answer=>{finishAsk=null;field.value='';dialog.close();resolve(answer)};
    $('askForm').onsubmit=e=>{e.preventDefault();finishAsk(input?field.value:true)};
    $('askCancel').onclick=()=>finishAsk(null);
    dialog.oncancel=e=>{e.preventDefault();finishAsk(null)};
    dialog.showModal();
    if(input)field.focus();
  });
}
const showMessage=message=>{ask(message,{ok:'OK',cancel:false})};

function go(page){sessionStorage.setItem(PAGE,page);document.querySelectorAll('main>section').forEach(s=>s.classList.add('hidden'));$('page-'+page).classList.remove('hidden');document.querySelectorAll('.nav').forEach(b=>b.classList.toggle('active',b.dataset.page===page));if(page==='reports')renderReports();if(page==='accounts')renderAccounts()}
$('nav').onclick=e=>{let b=e.target.closest('[data-page]');if(b)go(b.dataset.page)};
function memberOptions(sel){return data.members.map(m=>`<option value="${esc(m.id)}" ${m.id===sel?'selected':''}>${esc(m.name)}</option>`).join('')}
function accountOptions(sel,excludeId){return data.accounts.filter(a=>a.id!==excludeId).map(a=>`<option value="${esc(a.id)}" ${a.id===sel?'selected':''}>${esc(accountLabel(a))}</option>`).join('')}
function renderAll(){renderDashboard();renderDeposits();renderFamily();renderDocs();renderReports();renderAccounts()}

function card(x){
  let d=days(x.maturity),s=status(x),own=memberName(x.owner);
  let acc=x.accountId?accountById(x.accountId):null;
  let photoBtn=x.receiptPhoto?`<button class="small soft-read" data-action="viewPhoto" data-id="${esc(x.id)}">View receipt</button>`:'';
  let breakBtn=isOpenDeposit(x)?`<button class="small soft-warn" data-action="openBreak" data-id="${esc(x.id)}">Break</button>`:'';
  let transferBtn=isOpenDeposit(x)?`<button class="small soft-enable" data-action="openTransfer" data-id="${esc(x.id)}">Transfer</button>`:'';
  return `<article class="item status-${s.toLowerCase().replace(' ','-')}"><div class="itemhead">${avatar(x.bank)}<div class="grow"><h3>${esc(x.bank)} · ${esc(x.type)}</h3><div class="muted">${esc(x.scheme||'Deposit')} · ${esc(own)}</div></div><span class="pill ${s==='Matured'||s==='Broken'?'bad':s==='Maturing soon'?'warn':''}">${s}</span></div><div class="amount">${money(principal(x))}</div><div class="muted" style="font-size:11px">Amount kept</div>${s==='Broken'?'':`<div class="progress" role="img" aria-label="${progress(x)}% of the term completed"><span style="width:${progress(x)}%"></span></div><div class="muted progresslabel">${progress(x)}% of the term completed</div>`}<div class="details">
<div><small>Opened</small><b>${fmtDate(x.opened)}</b></div><div><small>Maturity</small><b>${fmtDate(x.maturity)}</b></div>
<div><small>Interest rate</small><b>${Number(x.rate).toFixed(2)}% p.a.</b></div><div><small>Expected maturity</small><b>${x.maturityValue?money(x.maturityValue):money(estimate(x))+'*'}</b></div>
<div><small>Receipt no.</small><b>${esc(x.receiptNo||x.receipt||'—')}</b></div><div><small>Account no.</small><b>${esc(x.accountNo||'—')}</b></div>
<div><small>Linked account</small><b>${acc?esc(acc.accountNo+' · '+acc.bank):'—'}</b></div>
<div><small>Days remaining</small><b>${s==='Broken'?'—':(d<0?Math.abs(d)+' days ago':d===0?'Today':d+' days')}</b></div>
</div><div class="actions"><button class="small soft-update" data-action="editDeposit" data-id="${esc(x.id)}">Edit</button><button class="small soft-read" data-action="details" data-id="${esc(x.id)}">Details</button>${photoBtn}${breakBtn}${transferBtn}<button class="small soft-remove" data-action="removeDeposit" data-id="${esc(x.id)}">Delete</button></div></article>`;
}

function renderDashboard(){
  // All non-broken FDs count (transfer only moves account, does not close the FD)
  let ds=data.deposits.filter(isOpenDeposit);
  $('samplePanel').classList.toggle('hidden',data.deposits.length+data.accounts.length>0);
  const now=new Date(),hour=now.getHours(),soon=ds.filter(x=>days(x.maturity)>=0&&days(x.maturity)<=30).length;
  $('todayLabel').textContent=now.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('greeting').textContent=hour<12?'Good morning':hour<17?'Good afternoon':'Good evening';
  $('heroSummary').textContent=!ds.length?'Add your first deposit to start tracking it.':soon?`${soon} deposit${soon===1?' matures':'s mature'} in the next 30 days.`:'Nothing matures in the next 30 days.';
  $('statPrincipal').textContent=money(ds.reduce((a,x)=>a+principal(x),0));
  $('statActive').textContent=ds.filter(x=>days(x.maturity)>30).length;
  $('statSoon').textContent=soon;
  $('statMatured').textContent=ds.filter(x=>days(x.maturity)<0).length;
  $('statAccBalance').textContent=money(data.accounts.reduce((s,a)=>s+accountBalance(a),0));
  $('statEstMaturity').textContent=money(ds.reduce((a,x)=>a+(Number(x.maturityValue)||estimate(x)),0));

  // In-app maturity alerts (works without browser notification permission)
  const alertDays=[5,3,2,0];
  const due=ds.filter(x=>alertDays.includes(days(x.maturity))).sort((a,b)=>a.maturity.localeCompare(b.maturity));
  if(due.length){
    $('maturityAlerts').classList.remove('hidden');
    $('maturityAlerts').innerHTML=`<div class="panel" style="background:#fff8e8;border-color:#f0d58a;box-shadow:none"><h2 style="color:#805400">⚠ Maturity reminders</h2>
      ${due.map(x=>{
        const d=days(x.maturity);
        const when=d===0?'Matures <b>today</b>':`Matures in <b>${d} day${d===1?'':'s'}</b>`;
        return `<div style="padding:8px 0;border-top:1px solid #f0d58a;font-size:13px"><b>${esc(x.bank)} · ${esc(x.type)}</b> · ${esc(memberName(x.owner))}<div class="muted">${when} (${fmtDate(x.maturity)}) · Amount kept ${money(principal(x))}</div></div>`;
      }).join('')}
    </div>`;
  }else{
    $('maturityAlerts').classList.add('hidden');
    $('maturityAlerts').innerHTML='';
  }

  if(!data.accounts.length){
    $('dashAccounts').innerHTML='<div class="empty">No accounts yet. Add accounts to see balances here.</div>';
  }else{
    $('dashAccounts').innerHTML=data.accounts.map(a=>{
      let bal=accountBalance(a);
      let linked=data.deposits.filter(d=>d.accountId===a.id);
      let activeLinked=linked.filter(isOpenDeposit);
      let fdRows=linked.length?linked.map(d=>{
        const s=status(d);
        const mv=d.maturityValue?money(d.maturityValue):money(estimate(d))+'*';
        return `<div style="padding:6px 0;border-top:1px solid var(--line);font-size:12px;display:grid;grid-template-columns:1fr auto;gap:4px">
          <div><b>${esc(d.bank)} · ${d.type}</b> · ${esc(d.scheme||'')} <span class="pill ${s==='Matured'||s==='Broken'?'bad':s==='Maturing soon'?'warn':''}" style="margin-left:4px">${s}</span>
          <div class="muted">Kept ${money(principal(d))} → Maturity ${mv} · ${fmtDate(d.maturity)}</div></div>
          <div style="text-align:right;font-weight:700">${money(principal(d))}</div>
        </div>`;
      }).join(''):'<div class="muted" style="font-size:12px;margin-top:6px">No FD/RD linked yet.</div>';
      return `<article class="item"><div class="itemhead">${avatar(a.bank)}<div class="grow"><h3>${esc(a.accountNo)}</h3><div class="muted">${esc(a.bank)} · ${esc(memberName(a.holder))}</div></div><span class="pill">Balance</span></div>
        <div class="amount">${money(bal)}</div>
        <div class="muted" style="font-size:11px">Running balance · ${activeLinked.length} active deposit(s)</div>
        ${fdRows}
        <div class="actions"><button class="small soft-read" data-action="viewAccount" data-id="${esc(a.id)}">Full history</button></div>
      </article>`;
    }).join('');
  }

  let up=ds.filter(x=>days(x.maturity)>=0).sort((a,b)=>a.maturity.localeCompare(b.maturity)).slice(0,6);
  $('upcoming').innerHTML=up.length?up.map(card).join(''):'<div class="empty">No upcoming maturities.</div>';
  let acts=data.activity.slice(-8).reverse();
  $('activity').innerHTML=acts.length?acts.map(a=>`<div style="padding:7px 0;border-bottom:1px solid var(--line)"><b>${esc(a.action)}</b> — ${esc(a.detail)} <span class="muted">· ${fmtDate(a.date)}</span></div>`).join(''):'No activity recorded yet.';
}

function renderAccounts(){
  let q=($('accSearch')?.value||'').toLowerCase();
  let bankF=$('accBankFilter')?.value||'';
  let list=data.accounts.filter(a=>{
    let hay=[a.accountNo,a.bank,memberName(a.holder),a.notes].join(' ').toLowerCase();
    return (!q||hay.includes(q))&&(!bankF||a.bank===bankF);
  });
  $('accountList').innerHTML=list.length?list.map(a=>{
    let bal=accountBalance(a);
    let linked=accountPrincipalLinked(a.id);
    let histCount=(a.history||[]).length;
    return `<article class="item"><div class="itemhead">${avatar(a.bank)}<div class="grow"><h3>${esc(a.accountNo)}</h3><div class="muted">${esc(a.bank)} · ${esc(memberName(a.holder))}</div></div><span class="pill">Account</span></div>
<div class="amount">${money(bal)}</div><div class="muted" style="font-size:11px">Running balance (seed + history)</div>
<div class="details"><div><small>Linked active principal</small><b>${money(linked)}</b></div><div><small>History entries</small><b>${histCount}</b></div></div>
${a.notes?`<p class="muted" style="font-size:12px">${esc(a.notes)}</p>`:''}
<div class="actions"><button class="small soft-read" data-action="viewAccount" data-id="${esc(a.id)}">View / history</button><button class="small soft-update" data-action="editAccount" data-id="${esc(a.id)}">Edit</button><button class="small soft-remove" data-action="deleteAccount" data-id="${esc(a.id)}">Delete</button></div></article>`;
  }).join(''):'<div class="empty">No accounts yet. Add a bank account to link FDs and track balances.</div>';
  let bf=$('accBankFilter')?.value;
  if($('accBankFilter')){$('accBankFilter').innerHTML='<option value="">All banks</option>'+[...new Set(data.accounts.map(a=>a.bank))].map(b=>`<option>${esc(b)}</option>`).join('');$('accBankFilter').value=bf||'';}
}

function viewAccount(id){
  let a=accountById(id);if(!a)return;
  let bal=accountBalance(a);
  let linkedDeps=data.deposits.filter(d=>d.accountId===id);
  let hist=[...(a.history||[])].slice().reverse();
  $('accDetailTitle').textContent=a.accountNo+' · '+a.bank;
  $('accDetailBody').innerHTML=`
<div class="stats" style="grid-template-columns:repeat(3,1fr);margin-bottom:14px">
<div class="stat"><small>Running balance</small><strong style="font-size:18px">${money(bal)}</strong></div>
<div class="stat"><small>Seed balance</small><strong style="font-size:18px">${money(a.seedBalance||0)}</strong></div>
<div class="stat"><small>Linked deposits</small><strong style="font-size:18px">${linkedDeps.length}</strong></div>
</div>
<p><b>Holder:</b> ${esc(memberName(a.holder))}</p>
${a.notes?`<p class="muted">${esc(a.notes)}</p>`:''}
<h3 style="margin:16px 0 8px;font-size:15px">Account history</h3>
${hist.length?hist.map(h=>`<div class="history-row"><b>${esc(h.type)}</b> · ${money(h.amount)} <span class="muted">· ${fmtDate(h.date)}</span><div class="muted" style="font-size:12px">${esc(h.detail||'')}</div></div>`).join(''):'<p class="muted">No history yet. Adding / breaking / transferring deposits will appear here.</p>'}
<h3 style="margin:16px 0 8px;font-size:15px">Linked FD / RD</h3>
${linkedDeps.length?`<div class="tablewrap"><table><tr><th>Type</th><th>Bank</th><th>Principal</th><th>Status</th><th>Maturity</th></tr>${linkedDeps.map(d=>`<tr><td>${d.type}</td><td>${esc(d.bank)}</td><td>${money(principal(d))}</td><td>${status(d)}</td><td>${fmtDate(d.maturity)}</td></tr>`).join('')}</table></div>`:'<p class="muted">No deposits linked to this account.</p>'}
`;
  openDialog('accountDetailDialog','read');
}

function renderDeposits(){
  let q=$('depSearch').value.toLowerCase(),type=$('depType').value,st=$('depStatus').value,holder=$('depHolder').value,bank=$('depBank').value,acc=$('depAccount')?.value||'';
  let ds=data.deposits.filter(x=>{
    let own=memberName(x.owner);
    return (!q||[x.bank,x.scheme,x.receiptNo,x.receipt,x.accountNo,own].join(' ').toLowerCase().includes(q))
      &&(!type||x.type===type)&&(!st||status(x)===st)&&(!holder||x.owner===holder)&&(!bank||x.bank===bank)&&(!acc||x.accountId===acc);
  }).sort((a,b)=>(a.maturity||'').localeCompare(b.maturity||''));
  $('depositList').innerHTML=ds.length?ds.map(card).join(''):'<div class="empty">No matching records. Add your first FD or RD.</div>';
  let h=$('depHolder').value,b=$('depBank').value,ac=$('depAccount')?.value;
  $('depHolder').innerHTML='<option value="">All family members</option>'+memberOptions('');
  $('depHolder').value=h;
  $('depBank').innerHTML='<option value="">All banks</option>'+[...new Set(data.deposits.map(x=>x.bank))].map(v=>`<option>${esc(v)}</option>`).join('');
  $('depBank').value=b;
  if($('depAccount')){$('depAccount').innerHTML='<option value="">All accounts</option>'+accountOptions('');$('depAccount').value=ac||'';}
}

function renderFamily(){$('familyList').innerHTML=data.members.map(m=>{let count=data.deposits.filter(x=>x.owner===m.id).length;return `<article class="item"><div class="itemhead">${avatar(m.name)}<div class="grow"><h3>${esc(m.name)}</h3><div class="muted">${esc(m.relation||'Family member')}</div></div></div><div class="amount">${count} deposits</div><div class="actions"><button class="small soft-update" data-action="renameMember" data-id="${esc(m.id)}">Edit</button>${m.id!=='self'?`<button class="small soft-remove" data-action="deleteMember" data-id="${esc(m.id)}">Delete</button>`:''}</div></article>`}).join('')}
function renderDocs(){$('documentList').innerHTML=data.documents.length?data.documents.map(d=>`<article class="item"><h3>${esc(d.title)}</h3><span class="pill">${esc(d.category)}</span><p class="muted">${esc(memberName(d.owner)||'Unassigned')}</p><div><small class="muted">Reference: </small>${esc(d.ref||'—')}</div><p>${esc(d.notes||'')}</p><div class="actions"><button class="small soft-remove" data-action="deleteDoc" data-id="${esc(d.id)}">Delete</button></div></article>`).join(''):'<div class="empty">No document records added.</div>'}
function renderReports(){
  let ds=data.deposits.filter(isOpenDeposit),groups={};
  ds.forEach(x=>groups[x.bank]=(groups[x.bank]||0)+principal(x));
  const total=ds.reduce((a,x)=>a+principal(x),0)||1;
  $('reportSummary').innerHTML=[['Total deposits',ds.length],['Total principal',money(ds.reduce((a,x)=>a+principal(x),0))],['Total estimated maturity',money(ds.reduce((a,x)=>a+(Number(x.maturityValue)||estimate(x)),0))],['Maturing within 30 days',ds.filter(x=>days(x.maturity)>=0&&days(x.maturity)<=30).length]].map(([k,v])=>`<div class="stat"><small>${k}</small><strong style="font-size:18px">${v}</strong></div>`).join('');
  $('bankReport').innerHTML=Object.keys(groups).length?`<table><tr><th>Bank</th><th>Records</th><th>Principal</th><th>Share</th></tr>${Object.entries(groups).sort((p,q)=>q[1]-p[1]).map(([b,v])=>`<tr><td>${esc(b)}</td><td>${ds.filter(x=>x.bank===b).length}</td><td>${money(v)}</td><td><div class="progress"><span style="width:${Math.round(v/total*100)}%"></span></div>${Math.round(v/total*100)}%</td></tr>`).join('')}</table>`:'No records';
  $('maturityReport').innerHTML=ds.length?`<table><tr><th>Bank</th><th>Owner</th><th>Type</th><th>Maturity</th><th>Principal</th><th>Status</th></tr>${[...ds].sort((a,b)=>a.maturity.localeCompare(b.maturity)).map(x=>`<tr><td>${esc(x.bank)}</td><td>${esc(memberName(x.owner))}</td><td>${x.type}</td><td>${fmtDate(x.maturity)}</td><td>${money(principal(x))}</td><td>${status(x)}</td></tr>`).join('')}</table>`:'No records';
}
function log(action,detail){data.activity.push({id:uid(),action,detail,date:todayISO()});if(data.activity.length>120)data.activity=data.activity.slice(-120)}

function pushHistory(accId,type,amount,detail,relatedId){
  let a=accountById(accId);if(!a)return;
  if(!a.history)a.history=[];
  a.history.push({id:uid(),date:todayISO(),type,amount:Number(amount),detail,relatedId:relatedId||null});
}

function viewAllHistory(){
  const entries=[];
  (data.activity||[]).forEach(h=>entries.push({
    date:h.date||'',category:'Activity',account:'—',action:h.action||'Activity',
    detail:h.detail||'',amount:null
  }));
  (data.accounts||[]).forEach(a=>(a.history||[]).forEach(h=>entries.push({
    date:h.date||'',category:'Account transaction',account:accountLabel(a),
    action:h.type||'Account history',detail:h.detail||'',
    amount:Number(h.amount||0)
  })));
  entries.sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  $('allHistoryBody').innerHTML=entries.length?`<p class="muted">${entries.length} total entries · newest first</p>
    ${entries.map(h=>`<div class="history-row"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>${esc(h.action)}</b><span class="muted">${fmtDate(h.date)}</span></div>
    <div class="muted" style="font-size:12px">${esc(h.category)} · ${esc(h.account)}</div>
    ${h.amount!==null?`<div><b>${h.amount>=0?'+':'−'}${money(Math.abs(h.amount))}</b></div>`:''}
    <div style="white-space:pre-wrap">${esc(h.detail||'—')}</div></div>`).join('')}`:
    '<div class="empty">No history entries found.</div>';
  openDialog('allHistoryDialog','read');
}

/** Returns the key for a password, or throws if it does not open the stored records. */
async function keyFor(password){
  const k=await derive(password,un64(localStorage.getItem(SALT)));
  await decryptJSON(JSON.parse(localStorage.getItem(STORE)),k);
  return k;
}

$('viewAllHistoryBtn').onclick=viewAllHistory;
$('clearAllHistoryBtn').onclick=async()=>{
  const password=await ask('Enter your current app password to permanently delete ALL app data:',{input:'password'});
  if(password===null)return;
  try{await keyFor(password)}catch{return showMessage('Incorrect password. No data was deleted.')}
  const typed=await ask('This will permanently delete EVERY FD/RD, bank account, family profile, document record, transaction, activity log and history entry. Your app password will remain unchanged.\n\nType DELETE ALL to continue:',{input:'text',ok:'Delete everything'});
  if(typed!=='DELETE ALL')return;
  data=emptyData();localStorage.removeItem(REM);
  await saveAndRender('deleted','All data deleted','Your app password stays the same.');
  go('dashboard');
};

function resetDeposit(){
  $('depForm').reset();$('depId').value='';$('depFormTitle').textContent='Add FD / RD';
  $('opened').value=todayISO();
  $('owner').innerHTML=memberOptions(data.members[0]?.id);
  $('accountId').innerHTML='<option value="">— None —</option>'+accountOptions('');
  additions=[];drawAdditions();updateType();updateEstimate();
  pendingPhoto=null;$('photoPreview').classList.add('hidden');$('photoPreview').src='';$('clearPhoto').classList.add('hidden');$('receiptPhoto').value='';
}
function updateType(){
  let rd=$('type').value==='RD';
  $('rdInfo').classList.toggle('hidden',!rd);
  $('amountLabel').textContent=rd?'Amount kept / monthly instalment (₹) *':'Amount kept (₹) *';
  $('frequencyLabel').textContent=rd?'RD compounding convention':'Compounding frequency';
  syncFrequencyUI();
}
function drawAdditions(){$('additions').innerHTML=additions.map((a,i)=>`<div class="deposit"><div class="field"><label for="addDate${i}">Added date</label><input id="addDate${i}" type="date" value="${esc(a.date)}" data-row="${i}" data-field="date"></div><div class="field"><label for="addAmount${i}">Amount (₹)</label><input id="addAmount${i}" type="number" min="0" step=".01" value="${esc(a.amount)}" data-row="${i}" data-field="amount"></div><button type="button" class="danger small" data-remove="${i}">Remove</button></div>`).join('')}
$('additions').addEventListener('input',e=>{const {row,field}=e.target.dataset;if(field){additions[row][field]=e.target.value;updateEstimate()}});
$('additions').addEventListener('click',e=>{const i=e.target.dataset.remove;if(i!==undefined){additions.splice(i,1);drawAdditions();updateEstimate()}});
function getFrequencyValue(){
  const v=$('frequency').value;
  if(v==='custom'){
    const c=Number($('customFrequency').value);
    return c>0?c:4;
  }
  return Number(v)||4;
}
function syncFrequencyUI(){
  const isCustom=$('frequency').value==='custom';
  $('customFreqWrap').classList.toggle('hidden',!isCustom);
  if(isCustom&&!$('customFrequency').value)$('customFrequency').value='4';
}
function formObj(){return {id:$('depId').value||uid(),type:$('type').value,bank:$('bank').value.trim(),owner:$('owner').value,accountId:$('accountId').value||null,scheme:$('scheme').value,receiptNo:$('receiptNo').value,accountNo:$('accountNo').value,opened:$('opened').value,amount:Number($('amount').value),rate:Number($('rate').value),maturity:$('maturity').value,maturityValue:$('maturityValue').value?Number($('maturityValue').value):null,frequency:getFrequencyValue(),payout:$('payout').value,rdInstallment:Number($('amount').value)||0,notes:$('notes').value,additions:additions.filter(a=>a.date&&Number(a.amount)>0).map(a=>({date:a.date,amount:Number(a.amount)})),receiptPhoto:pendingPhoto,status:undefined}}
function updateEstimate(){
  let x=formObj();
  if(!x.opened||!x.maturity||!(x.amount>0)||!(x.rate>=0)){$('estimate').textContent='Enter amount kept, dates and rate';return}
  const mv=estimate(x);
  const tenure=tenureLabel(x);
  const interest=mv-principal(x);
  $('estimate').innerHTML=`${money(mv)}<div style="font-size:12px;font-weight:500;color:var(--muted);margin-top:4px">Tenure: ${esc(tenure)} · Interest ≈ ${money(interest)} · on amount kept ${money(principal(x))} @ ${Number(x.rate).toFixed(2)}%</div>`;
}
function openDeposit(){resetDeposit();openDialog('depositDialog','create')}
function editDeposit(id){
  let x=data.deposits.find(v=>v.id===id);if(!x)return;
  resetDeposit();$('depFormTitle').textContent='Edit deposit';$('depId').value=x.id;
  ['type','bank','owner','scheme','opened','amount','rate','maturity','maturityValue','payout','notes'].forEach(k=>{if($(k))$(k).value=x[k]??''});
  $('receiptNo').value=x.receiptNo||x.receipt||'';
  $('accountNo').value=x.accountNo||'';
  // Frequency: map saved number to preset or custom
  const freq=Number(x.frequency)||4;
  const presets=['1','2','4','12'];
  if(presets.includes(String(freq))){
    $('frequency').value=String(freq);
    $('customFrequency').value='';
  }else{
    $('frequency').value='custom';
    $('customFrequency').value=String(freq);
  }
  $('accountId').innerHTML='<option value="">— None —</option>'+accountOptions(x.accountId);
  additions=structuredClone(x.additions||[]);drawAdditions();updateType();updateEstimate();
  pendingPhoto=x.receiptPhoto||null;
  if(pendingPhoto){$('photoPreview').src=pendingPhoto;$('photoPreview').classList.remove('hidden');$('clearPhoto').classList.remove('hidden')}
  openDialog('depositDialog','update');
}
function details(id){
  const x=data.deposits.find(v=>v.id===id);if(!x)return;
  const acc=x.accountId?accountById(x.accountId):null,b=x.breakInfo,t=x.transferInfo;
  const facts=[['Status',status(x)],['Owner',memberName(x.owner)],['Scheme',x.scheme],['Receipt no.',x.receiptNo||x.receipt],['Account no.',x.accountNo],['Linked account',acc&&accountLabel(acc)],
    ['Opening',fmtDate(x.opened)],['Maturity',fmtDate(x.maturity)],['Tenure',tenureLabel(x)],['Rate',`${x.rate}% p.a.`],['Interest / payout',x.payout],['Amount kept',money(principal(x))],
    ['Calculated maturity',money(estimate(x))],['Bank maturity value',x.maturityValue?money(x.maturityValue):'Not entered'],['Notes',x.notes]];
  if(b)facts.push(['Broken on',fmtDate(b.date)],['Break amount',money(b.amount)],['Reason',b.reason],['Break notes',b.notes]);
  if(t)facts.push(['Transferred on',fmtDate(t.date)],['From account',t.fromAccountNo],['To account',t.toAccountNo],['Transfer amount',money(t.amount)],['Transfer notes',t.notes]);
  $('depDetailTitle').textContent=`${x.bank} · ${x.type}`;
  $('depDetailBody').innerHTML=facts.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'—')}</dd></div>`).join('');
  openDialog('depositDetailDialog','read');
}
function viewPhoto(id){const x=data.deposits.find(v=>v.id===id);if(!x?.receiptPhoto)return;$('photoFull').src=x.receiptPhoto;openDialog('photoDialog','read')}
async function removeDeposit(id){
  const x=data.deposits.find(v=>v.id===id);
  if(!x||!await ask('Delete this deposit record?',{ok:'Delete'}))return;
  // An open deposit was added to its account, so take it out again. Breaking one already did that.
  if(x.accountId&&isOpenDeposit(x))pushHistory(x.accountId,'FD deleted',-principal(x),`Deleted ${x.bank} ${x.type} · Receipt ${x.receiptNo||'—'}`,x.id);
  data.deposits=data.deposits.filter(v=>v.id!==id);log('Deleted deposit',x.bank);
  await saveAndRender('deleted','Deposit deleted',`${x.bank} ${x.type} · ${money(principal(x))}`);
}

$('depForm').onsubmit=async e=>{
  e.preventDefault();
  try{
    let x=formObj();
    if(!x.bank){showMessage('Enter bank / institution name.');return}
    if(!x.owner){showMessage('Select owner / family member.');return}
    if(!(x.amount>0)){showMessage('Enter amount kept (must be greater than 0).');return}
    if(!(x.rate>=0)){showMessage('Enter interest rate.');return}
    if(!x.opened||!x.maturity){showMessage('Enter opening and maturity dates.');return}
    if(x.maturity<x.opened){showMessage('Maturity must be after opening date.');return}
    let i=data.deposits.findIndex(v=>v.id===x.id);
    let prev=i>=0?data.deposits[i]:null;
    if(prev){
      x.status=prev.status;
      x.breakInfo=prev.breakInfo;
      x.transferInfo=prev.transferInfo;
      x.transferHistory=prev.transferHistory;
    }
    let newPrin=principal(x);
    let oldPrin=prev?principal(prev):0;
    let oldAcc=prev?.accountId||null;
    let newAcc=x.accountId||null;
    let isActive=isOpenDeposit(x);

    if(i>=0){
      if(oldAcc&&isOpenDeposit(prev)){
        pushHistory(oldAcc,'FD unlinked / adjusted',-oldPrin,`Adjusted/removed principal of ${prev.bank} ${prev.type} (${prev.receiptNo||prev.id.slice(0,8)})`,prev.id);
      }
      data.deposits[i]=x;
    }else{
      data.deposits.push(x);
    }
    if(newAcc&&isActive){
      pushHistory(newAcc,'FD linked / principal added',newPrin,`Added ${x.bank} ${x.type} · Receipt ${x.receiptNo||'—'} · Amount kept ${money(newPrin)}`,x.id);
    }
    log(i>=0?'Updated deposit':'Added deposit',x.bank+' '+x.type);
    await persist();
    closeDialog('depositDialog');
    renderAll();
    checkReminders();
    banner(prev?'updated':'created',prev?'Deposit updated':'Deposit added',`${x.bank} ${x.type} · ${money(newPrin)}`);
  }catch(err){
    console.error(err);
    await reloadSaved();renderAll();
    showMessage('Could not save FD: '+(err.message||err));
  }
};

$('type').onchange=()=>{updateType();updateEstimate()};
$('frequency').onchange=()=>{syncFrequencyUI();updateEstimate()};
$('customFrequency').addEventListener('input',updateEstimate);
['amount','rate','opened','maturity'].forEach(k=>$(k).addEventListener('input',updateEstimate));
$('addAddition').onclick=()=>{additions.push({date:todayISO(),amount:''});drawAdditions()};
$('addDepositBtn').onclick=$('quickAdd').onclick=openDeposit;
['depSearch','depType','depStatus','depHolder','depBank','depAccount'].forEach(k=>{if($(k))$(k).addEventListener(k==='depSearch'?'input':'change',renderDeposits)});
if($('accSearch'))$('accSearch').addEventListener('input',renderAccounts);
if($('accBankFilter'))$('accBankFilter').addEventListener('change',renderAccounts);

// Photo handling — compress to keep localStorage reasonable
$('receiptPhoto').onchange=async e=>{
  let f=e.target.files[0];if(!f)return;
  if(f.size>12*1024*1024){showMessage('Please choose an image under 12 MB.');e.target.value='';return}
  try{
    // Stronger compression so localStorage can hold the record
    pendingPhoto=await compressImage(f,0.55,1024);
    if(pendingPhoto.length>900000){
      pendingPhoto=await compressImage(f,0.4,800);
    }
    if(pendingPhoto.length>1200000){
      showMessage('Photo is still too large after compression. Try a smaller image or skip the photo.');
      pendingPhoto=null;e.target.value='';return;
    }
    $('photoPreview').src=pendingPhoto;$('photoPreview').classList.remove('hidden');$('clearPhoto').classList.remove('hidden');
  }catch{showMessage('Could not process image');e.target.value='';pendingPhoto=null}
};
$('clearPhoto').onclick=()=>{pendingPhoto=null;$('photoPreview').src='';$('photoPreview').classList.add('hidden');$('clearPhoto').classList.add('hidden');$('receiptPhoto').value=''};
function compressImage(file,quality,maxW){
  return new Promise((resolve,reject)=>{
    let img=new Image();
    let url=URL.createObjectURL(file);
    img.onload=()=>{
      try{
        let w=img.width,h=img.height;
        if(w>maxW){h=Math.round(h*maxW/w);w=maxW}
        if(h>maxW){w=Math.round(w*maxW/h);h=maxW}
        let c=document.createElement('canvas');c.width=w;c.height=h;
        c.getContext('2d').drawImage(img,0,0,w,h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg',quality));
      }catch(err){URL.revokeObjectURL(url);reject(err)}
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Invalid image'))};
    img.src=url;
  });
}

// Accounts
function openAccount(){
  $('accountForm').reset();$('accId').value='';$('accFormTitle').textContent='Add account';
  $('accHolder').innerHTML=memberOptions(data.members[0]?.id);
  $('accSeed').value='0';
  openDialog('accountDialog','create');
}
function editAccount(id){
  let a=accountById(id);if(!a)return;
  $('accFormTitle').textContent='Edit account';$('accId').value=a.id;
  $('accNumber').value=a.accountNo;$('accBank').value=a.bank;
  $('accHolder').innerHTML=memberOptions(a.holder);
  $('accSeed').value=a.seedBalance||0;$('accNotes').value=a.notes||'';
  openDialog('accountDialog','update');
}
$('addAccountBtn').onclick=openAccount;
$('accountForm').onsubmit=async e=>{
  e.preventDefault();
  try{
    let id=$('accId').value||uid();
    let obj={id,accountNo:$('accNumber').value.trim(),bank:$('accBank').value.trim(),holder:$('accHolder').value,seedBalance:Number($('accSeed').value)||0,notes:$('accNotes').value,history:[]};
    if(!obj.accountNo||!obj.bank){showMessage('Enter account number and bank name.');return}
    if(!obj.holder){showMessage('Select account holder.');return}
    let i=data.accounts.findIndex(a=>a.id===id);
    if(i>=0){
      obj.history=data.accounts[i].history||[];
      data.accounts[i]=obj;
      log('Updated account',obj.accountNo);
    }else{
      data.accounts.push(obj);
      log('Added account',obj.accountNo);
    }
    await persist();
    closeDialog('accountDialog');
    renderAll();
    banner(i>=0?'updated':'created',i>=0?'Account updated':'Account added',`${obj.accountNo} · ${obj.bank}`);
  }catch(err){
    console.error(err);
    await reloadSaved();renderAll();
    showMessage('Could not save account: '+(err.message||err));
  }
};
async function deleteAccount(id){
  if(data.deposits.some(d=>d.accountId===id)){showMessage('Unlink or reassign deposits linked to this account first.');return}
  if(!await ask('Delete this account and its history?',{ok:'Delete'}))return;
  data.accounts=data.accounts.filter(a=>a.id!==id);
  await saveAndRender('deleted','Account deleted');
}

// Break FD
function openBreak(id){
  let x=data.deposits.find(d=>d.id===id);if(!x)return;
  $('breakDepId').value=id;
  $('breakDate').value=todayISO();
  $('breakAmount').value=principal(x);
  $('breakReason').value='';$('breakNotes').value='';
  openDialog('breakDialog','remove');
}
$('breakForm').onsubmit=async e=>{
  e.preventDefault();
  let id=$('breakDepId').value;
  let x=data.deposits.find(d=>d.id===id);if(!x)return;
  if(!isOpenDeposit(x)){showMessage('This deposit is already broken/closed.');return}
  let amt=Number($('breakAmount').value);
  let reason=$('breakReason').value;
  let notes=$('breakNotes').value;
  let date=$('breakDate').value;
  x.status='Broken';
  x.breakInfo={date,amount:amt,reason,notes};
  if(x.accountId){
    pushHistory(x.accountId,'FD broken / withdrawn',-amt,`Broke ${x.bank} ${x.type} · Receipt ${x.receiptNo||'—'} · Reason: ${reason}`,x.id);
  }
  log('Broke deposit',`${x.bank} ${x.type} · ${money(amt)}`);
  closeDialog('breakDialog');await saveAndRender('disabled','Deposit broken',`${x.bank} ${x.type} · ${money(amt)} received`);
};

// Transfer FD
function openTransfer(id){
  let x=data.deposits.find(d=>d.id===id);if(!x)return;
  if(!data.accounts.length){showMessage('Add at least one account first.');return}
  $('transferDepId').value=id;
  $('transferDate').value=todayISO();
  $('transferAmount').value=principal(x);
  $('transferNotes').value='';
  $('transferToAccount').innerHTML=accountOptions('',x.accountId);
  if(!$('transferToAccount').options.length){showMessage('Add another account to transfer to.');return}
  openDialog('transferDialog','update');
}
$('transferForm').onsubmit=async e=>{
  e.preventDefault();
  try{
    let id=$('transferDepId').value;
    let x=data.deposits.find(d=>d.id===id);if(!x)return;
    if(!isOpenDeposit(x)){showMessage('This deposit is broken/closed.');return}
    let toId=$('transferToAccount').value;
    let toAcc=accountById(toId);if(!toAcc)return;
    if(toId===x.accountId){showMessage('Choose a different destination account.');return}
    let amt=Number($('transferAmount').value);
    if(!(amt>0)){showMessage('Enter a valid transfer amount.');return}
    let date=$('transferDate').value;
    let notes=$('transferNotes').value;
    let fromAcc=x.accountId?accountById(x.accountId):null;
    let fromNo=fromAcc?fromAcc.accountNo:'(unlinked)';
    if(fromAcc){
      pushHistory(fromAcc.id,'FD transferred out',-amt,`Transferred to ${toAcc.accountNo} · ${x.bank} ${x.type} · Receipt ${x.receiptNo||'—'}`,x.id);
    }
    pushHistory(toId,'FD transferred in',amt,`From ${fromNo} · ${x.bank} ${x.type} · Receipt ${x.receiptNo||'—'}`,x.id);
    // Keep FD active — only move the linked account
    if(x.status==='Transferred') x.status=undefined;
    if(!x.transferHistory) x.transferHistory=[];
    const info={date,amount:amt,fromAccountId:x.accountId||null,fromAccountNo:fromNo,toAccountId:toId,toAccountNo:toAcc.accountNo,notes};
    x.transferHistory.push(info);
    x.transferInfo=info; // latest transfer snapshot
    x.accountId=toId;
    log('Transferred deposit',`${x.bank} ${x.type} → ${toAcc.accountNo}`);
    await persist();
    closeDialog('transferDialog');
    renderAll();
    banner('updated','Deposit transferred',`Now linked to ${toAcc.accountNo}. It still counts in your totals.`);
  }catch(err){
    console.error(err);
    await reloadSaved();renderAll();
    showMessage('Transfer failed: '+(err.message||err));
  }
};

$('addMember').onclick=()=>{$('memberForm').reset();openDialog('memberDialog','create')};
$('memberForm').onsubmit=async e=>{e.preventDefault();data.members.push({id:uid(),name:$('memberName').value.trim(),relation:$('memberRelation').value.trim()});log('Added family member',$('memberName').value);closeDialog('memberDialog');await saveAndRender('created','Family member added',$('memberName').value)};
async function renameMember(id){const m=data.members.find(x=>x.id===id),n=await ask('Family member name',{input:'text',value:m.name,ok:'Save'});if(n?.trim()){m.name=n.trim();await saveAndRender('updated','Family member updated',m.name)}}
async function deleteMember(id){if(data.deposits.some(x=>x.owner===id)||data.documents.some(x=>x.owner===id)||data.accounts.some(x=>x.holder===id)){showMessage('Reassign or delete this member’s linked records/accounts first.');return}if(await ask('Delete family member?',{ok:'Delete'})){data.members=data.members.filter(x=>x.id!==id);await saveAndRender('deleted','Family member deleted')}}
$('addDocument').onclick=()=>{$('docForm').reset();$('docOwner').innerHTML='<option value="">Unassigned</option>'+memberOptions('');openDialog('docDialog','create')};
$('docForm').onsubmit=async e=>{e.preventDefault();data.documents.push({id:uid(),title:$('docTitle').value,category:$('docCategory').value,owner:$('docOwner').value,ref:$('docRef').value,notes:$('docNotes').value});log('Added document record',$('docTitle').value);closeDialog('docDialog');await saveAndRender('created','Document record added',$('docTitle').value)};
async function deleteDoc(id){if(await ask('Delete document record?',{ok:'Delete'})){data.documents=data.documents.filter(x=>x.id!==id);await saveAndRender('deleted','Document record deleted')}}

async function exportBackup(){await persist();let blob=new Blob([JSON.stringify({app:'FD Manager Pro',version:3,encrypted:true,salt:localStorage.getItem(SALT),payload:JSON.parse(localStorage.getItem(STORE)),exportedAt:new Date().toISOString()},null,2)],{type:'application/json'});let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='fd-manager-encrypted-backup-'+todayISO()+'.json';a.click();URL.revokeObjectURL(a.href);banner('done','Backup exported','Keep the file and its password safe.')}
$('exportBtn').onclick=$('quickBackup').onclick=exportBackup;$('restoreBtn').onclick=()=>$('backupFile').click();
$('backupFile').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';
  if(!file)return;
  try{
    const b=JSON.parse(await file.text());
    if(!b.encrypted||!b.salt||!b.payload)throw Error('Unsupported backup format');
    const password=await ask('Enter the app password used to create this backup',{input:'password'});
    if(!password)return;
    const k=await derive(password,un64(b.salt));
    let incoming;
    try{incoming=await decryptJSON(b.payload,k)}catch{throw Error('Incorrect password, or the backup file is damaged.')}
    incoming=normalise(incoming);
    if(!await ask('Restore backup and replace the current records on this device?\n\nAfter this, unlock the app with the password of the backup.',{ok:'Restore'}))return;
    await replaceVault(incoming,k,b.salt);
    renderAll();banner('updated','Backup restored',`${data.deposits.length} deposits and ${data.accounts.length} accounts`);
  }catch(err){showMessage('Restore failed: '+err.message)}
};
/** Change records, key and salt together. The old ones come back if saving fails, so records are never left unreadable. */
async function replaceVault(newData,newKey,salt){
  const old=[data,key];
  [data,key]=[newData,newKey];
  try{await persist();localStorage.setItem(SALT,salt)}
  catch(err){[data,key]=old;await persist();throw err}
  await stayUnlocked();
}

let installPromptEvent=null;
if('serviceWorker' in navigator){
  // The first install also takes control; only later versions need a reload
  let controlled=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(controlled)location.reload();controlled=true});
  navigator.serviceWorker.register('./sw.js').then(reg=>{
    const offer=()=>{
      if(!reg.waiting||!navigator.serviceWorker.controller)return;
      // While locked nothing can be lost, so update at once. Otherwise let the user choose when.
      if(!key&&!$('password').value)reg.waiting.postMessage('skipWaiting');
      else $('updateBtn').classList.remove('hidden');
    };
    $('updateBtn').onclick=()=>reg.waiting?.postMessage('skipWaiting');
    // The new version may already be installing by the time this runs
    const watch=()=>{offer();reg.installing?.addEventListener('statechange',offer)};
    reg.addEventListener('updatefound',watch);
    watch();
  }).catch(err=>console.warn('Service worker registration failed',err));
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPromptEvent=e});
$('installAppBtn').onclick=async()=>{
  if(!installPromptEvent){showMessage('Open your browser menu and choose “Install app” or “Add to Home screen”. On an iPhone, use the Share button in Safari.');return;}
  installPromptEvent.prompt();await installPromptEvent.userChoice;installPromptEvent=null;
};
function updateNotifStatus(){
  const el=$('notifStatus');$('remindersSwitch').checked=remindersOn();
  if(!('Notification'in window)){el.textContent='This browser does not support web notifications. Dashboard alerts remain available.';return;}
  const p=Notification.permission;
  if(location.protocol!=='https:' && location.hostname!=='localhost'){
    el.textContent='Not installed from a secure HTTPS website. Browser background/push notifications require HTTPS.';
  }else if(p==='granted'&&!remindersOn()){
    el.textContent='Notifications are off. Dashboard alerts still appear.';
  }else if(p==='granted'){
    el.textContent='Permission granted. Notifications can be shown while this page is active; fully closed-app reminders need a configured push server.';
  }else if(p==='denied'){
    el.textContent='Notifications are blocked in browser settings. Allow notifications for this website to continue.';
  }else{
    el.textContent='Notifications are not enabled. Turn on the switch and allow the browser prompt.';
  }
}
$('remindersSwitch').onchange=async e=>{
  if(!e.target.checked){
    localStorage.setItem(REM_OFF,'1');
    banner('disabled','Notifications disabled','Reminders still appear on the dashboard.');
  }else if(!('Notification'in window)){
    showMessage('This browser does not support notifications.');
  }else{
    try{
      if(await Notification.requestPermission()==='granted'){
        localStorage.removeItem(REM_OFF);
        banner('enabled','Notifications enabled','You will be reminded 5, 3 and 2 days before, and on the day.');
        checkReminders();
      }else showMessage('Notifications are blocked for this site. Allow them in your browser settings, then try again.');
    }catch(err){showMessage('Could not enable notifications: '+(err.message||err))}
  }
  updateNotifStatus();
};

updateNotifStatus();
function urlBase64ToUint8Array(base64String){
  const padding='='.repeat((4-base64String.length%4)%4);
  const raw=atob((base64String+padding).replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)));
}
$('registerPushBtn').onclick=async()=>{
  const publicKey=$('pushPublicKey').value.trim();
  const endpoint=$('pushEndpoint').value.trim();
  const status=$('pushStatus');
  if(!publicKey||!endpoint){status.textContent='Enter the VAPID public key and HTTPS subscription endpoint supplied by your push server.';return;}
  if(!/^https:\/\//i.test(endpoint)){status.textContent='The push subscription endpoint must use HTTPS.';return;}
  if(!('serviceWorker'in navigator)||!('PushManager'in window)){status.textContent='This browser does not support Web Push.';return;}
  try{
    if(Notification.permission!=='granted'){
      const permission=await Notification.requestPermission();
      if(permission!=='granted')throw Error('Notification permission was not granted.');
    }
    const reg=await navigator.serviceWorker.ready;
    let subscription=await reg.pushManager.getSubscription();
    if(!subscription){
      subscription=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(publicKey)});
    }
    const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({subscription:subscription.toJSON(),app:'FD Manager Pro'})});
    if(!response.ok)throw Error('Server returned HTTP '+response.status);
    status.textContent='This device is registered with the push server. The server must now schedule and send maturity reminders.';
    banner('enabled','Push notifications enabled');
  }catch(err){
    status.textContent='Push registration failed: '+(err.message||err);
  }
};
function checkReminders(){
  if(!remindersOn())return;
  let sent=JSON.parse(localStorage.getItem(REM)||'{}'),today=todayISO();
  const reminderDays=[5,3,2,0];
  data.deposits.forEach(x=>{
    if(!isOpenDeposit(x))return;
    let d=days(x.maturity);if(!reminderDays.includes(d))return;
    let k=x.id+'_'+d+'_'+today;if(sent[k])return;
    const when=d===0?'today':('in '+d+' day'+(d===1?'':'s'));
    const title=`${x.type} maturity reminder: ${x.bank}`;
    const options={body:`${memberName(x.owner)}: ${money(principal(x))} matures ${when} (${fmtDate(x.maturity)}).`,tag:'fdm-'+k,data:{url:'./index.html'}};
    // Phones only allow notifications through the service worker
    navigator.serviceWorker?.ready.then(reg=>reg.showNotification(title,options)).catch(err=>console.warn('Reminder not shown',err));
    sent[k]=1;
  });
  localStorage.setItem(REM,JSON.stringify(sent));
}
$('lockBtn').onclick=lock;
$('changePassword').onclick=async()=>{
  const old=await ask('Enter current password',{input:'password'});
  if(!old)return;
  try{await keyFor(old)}catch{return showMessage('Incorrect password')}
  const first=await ask('Enter new password (at least 8 characters)',{input:'password'});
  if(first===null)return;
  if(first.length<8)return showMessage('New password must have at least 8 characters');
  if(await ask('Enter the new password again',{input:'password'})!==first)return showMessage('Passwords do not match. Your password was not changed.');
  try{const salt=newSalt();await replaceVault(data,await derive(first,salt),b64(salt));banner('updated','Password changed')}
  catch(err){showMessage(err.message)}
};
$('csvBtn').onclick=()=>{let rows=[['Type','Bank','Owner','Scheme','Receipt no.','Account no.','Linked account','Opened','Amount kept','Rate','Maturity','Tenure','Bank maturity value','Calculated maturity','Status'],...data.deposits.map(x=>{let acc=x.accountId?accountById(x.accountId):null;return [x.type,x.bank,memberName(x.owner),x.scheme,x.receiptNo||x.receipt||'',x.accountNo||'',acc?acc.accountNo:'',x.opened,principal(x),x.rate,x.maturity,tenureLabel(x),x.maturityValue||'',estimate(x),status(x)]})];let csv=rows.map(r=>r.map(csvCell).join(',')).join('\n');let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv'}));a.download='fd-manager-report.csv';a.click();URL.revokeObjectURL(a.href);banner('done','Report exported',a.download)};


$('sampleBtn').onclick=async()=>{
  const at=n=>{const d=new Date();d.setDate(d.getDate()+n);return todayISO(d)};
  const history=(amount,detail)=>[{id:uid(),date:at(-300),type:'FD linked / principal added',amount,detail,relatedId:null}];
  const [spouse,a1,a2]=[uid(),uid(),uid()];
  const deposit=(o)=>({id:uid(),frequency:4,payout:'Cumulative / reinvested',additions:[],maturityValue:null,receiptPhoto:null,notes:'Sample record',scheme:'Regular',accountNo:'',...o});
  data.members.push({id:spouse,name:'Asha (sample)',relation:'Spouse'});
  data.accounts.push({id:a1,accountNo:'SAMPLE-001',bank:'Example Bank',holder:'self',seedBalance:25000,notes:'',history:history(200000,'Added Example Bank FD')},{id:a2,accountNo:'SAMPLE-002',bank:'Demo Co-operative Bank',holder:spouse,seedBalance:10000,notes:'',history:history(150000,'Added Demo Co-operative Bank FD')});
  data.deposits.push(
    deposit({type:'FD',bank:'Example Bank',owner:'self',accountId:a1,receiptNo:'S-101',opened:at(-362),maturity:at(3),amount:200000,rate:7.1}),
    deposit({type:'FD',bank:'Demo Co-operative Bank',owner:spouse,accountId:a2,receiptNo:'S-102',opened:at(-300),maturity:at(430),amount:150000,rate:7.5}),
    deposit({type:'RD',bank:'Example Bank',owner:'self',accountId:null,receiptNo:'S-103',opened:at(-100),maturity:at(265),amount:5000,rate:6.8}));
  log('Loaded sample data','3 deposits');
  await saveAndRender('created','Sample data loaded','Remove it any time from Backup & settings.');
};

// Buttons drawn from records carry data-action and data-id, so the page needs no inline scripts
const actions={viewPhoto,openBreak,openTransfer,editDeposit,details,removeDeposit,viewAccount,editAccount,deleteAccount,renameMember,deleteMember,deleteDoc};
document.addEventListener('click',e=>{
  if(e.target.closest('[data-hide-banner]'))return hideBanner();
  const button=e.target.closest('[data-action],[data-close],[data-go]');
  if(!button)return;
  if(button.dataset.go){
    if(button.dataset.status!==undefined){for(const id of ['depSearch','depType','depHolder','depBank','depAccount'])$(id).value='';$('depStatus').value=button.dataset.status;renderDeposits()}
    go(button.dataset.go);scrollTo(0,0);return;
  }
  if(button.dataset.close)closeDialog(button.dataset.close);
  else actions[button.dataset.action]?.(button.dataset.id);
});

// Lock after 10 minutes without activity. Checked by the clock, because timers pause while a phone sleeps.
let lastActive=Date.now();
const lockIfIdle=()=>{if(key&&Date.now()-lastActive>IDLE_LIMIT)lock()};
for(const type of ['pointerdown','keydown','input'])document.addEventListener(type,()=>{if(!key)return;if(Date.now()-lastActive>IDLE_LIMIT)return lock();lastActive=Date.now();markActive()},true);
document.addEventListener('visibilitychange',lockIfIdle);
setInterval(lockIfIdle,15000);

// Another tab saved newer records. Load them, so this tab cannot overwrite them. A changed password locks it.
window.addEventListener('storage',e=>{if(key&&(e.key===STORE||e.key===null))location.reload()});

resume();
