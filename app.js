const DB = 'share-inbox', STORE = 'items';
const $ = id => document.getElementById(id);
const uuid = () => crypto.randomUUID();
function openDB() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, {keyPath:'id'});
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function transact(mode, operation) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = operation(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req?.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error || Error('IndexedDB')); };
  });
}
const all = () => transact('readonly', s => s.getAll());
const put = item => transact('readwrite', s => s.put(item));
const categories = ['Лични','Работа','NIKO AltelElectric','Свободен пазар','Документи','Видео','Други'];
const statuses = ['new','reviewed','action','done','ignored'];
const labels = {new:'Ново',reviewed:'Прегледано',action:'За действие',done:'Готово',ignored:'Игнорирано'};
function safeUrl(value) {
  try { const u = new URL(value); return ['https:','http:'].includes(u.protocol) ? u.href : ''; }
  catch { return ''; }
}
function sourceOf(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    for (const [domain,name] of [['facebook.com','Facebook'],['fb.com','Facebook'],['youtube.com','YouTube'],['youtu.be','YouTube'],['instagram.com','Instagram'],['tiktok.com','TikTok'],['viber.com','Viber'],['invite.viber.com','Viber']])
      if (h === domain || h.endsWith('.'+domain)) return name;
    return h;
  } catch { return 'Ръчно'; }
}
// Suggestions use only the supplied text. Deadlines require explicit human review.
function classify(item) {
  const text = [item.title,item.text,item.url,item.source].join(' ').toLowerCase();
  const rules = [
    ['NIKO AltelElectric', /altel|никo|нико|електро/],
    ['Свободен пазар', /свободен пазар|обява|продавам|купувам/],
    ['Работа', /работа|смяна|клиент|сервиз|ремонт/],
    ['Документи', /договор|фактура|документ|\.pdf/],
    ['Видео', /youtube|youtu\.be|tiktok|видео/],
    ['Лични', /семейство|лично|домът/]
  ];
  return {category:rules.find(([,re])=>re.test(text))?.[0] || 'Други',
    tags:[], suggestedAction: /търся|продавам|срок|до утре|обади|изпрати|трябва/.test(text) ? 'Прегледай за действие' : ''};
}
function normalize(raw) {
  const now = Date.now();
  const url = safeUrl(raw.url || (String(raw.text||'').match(/https?:\/\/[^\s]+/)||[])[0] || '');
  const item = {id:typeof raw.id==='string' && raw.id ? raw.id : uuid(),
    title:String(raw.title||''),text:String(raw.text||''),url,
    source:(!raw.source||raw.source==='Споделено')?sourceOf(url):String(raw.source),fileName:String(raw.fileName||''),
    image:typeof raw.image==='string' && /^data:image\/(png|jpeg|webp|gif);base64,/i.test(raw.image) ? raw.image : '',
    files:Array.isArray(raw.files) ? raw.files.filter(f=>f && typeof f.data==='string' && /^data:[^,]*;base64,/i.test(f.data)).map(f=>({name:String(f.name||'file'),type:String(f.type||''),data:f.data})) : [],
    createdAt:Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt:Number.isFinite(raw.updatedAt) ? raw.updatedAt : (Number.isFinite(raw.createdAt) ? raw.createdAt : now),
    status:statuses.includes(raw.status) ? raw.status : 'new',
    category:categories.includes(raw.category) ? raw.category : '',
    tags:Array.isArray(raw.tags) ? raw.tags.filter(t=>typeof t==='string').slice(0,20) : [],
    reactionDeadline:typeof raw.reactionDeadline==='string' ? raw.reactionDeadline : '',
    suggestedAction:String(raw.suggestedAction||''),
    history:Array.isArray(raw.history) ? raw.history.slice(-50) : [],
    deleted:raw.deleted===true,needsReview:raw.needsReview===true};
  return item;
}
async function saveNew(raw) {
  const item = normalize(raw);
  if (!item.category) Object.assign(item, classify(item));
  const key = canonical(item.url);
  if (key) {
    const existing = (await all()).map(normalize).find(x => !x.deleted && canonical(x.url) === key);
    if (existing) {
      const merged = {...existing,
        title: existing.title || item.title,
        text: [...new Set([existing.text, item.text].filter(Boolean))].join('\n\n'),
        source: existing.source === 'Ръчно' ? item.source : existing.source,
        files: [...existing.files, ...item.files],
        image: existing.image || item.image,
        updatedAt: Date.now(),
        history: [...existing.history, {at: Date.now(), event: 'shared-again', source: item.source}].slice(-50)};
      await put(merged);
      return merged;
    }
  }
  await put(item);
  return item;
}
function element(tag, text, cls) {
  const el=document.createElement(tag);
  if(text!==undefined) el.textContent=text;
  if(cls) el.className=cls;
  return el;
}
function button(text, fn) {
  const b=element('button',text); b.type='button';
  b.onclick=()=>run(fn); return b;
}
function notice(message) { $('notice').textContent=message;if($('dashDialog')?.open)$('dashNotice').textContent=message; }
async function run(fn) {
  try { await fn(); } catch(e) { notice('Грешка: '+e.message); }
}
function select(values, current, onChange, display=x=>x) {
  const s=element('select');
  for(const v of values) { const o=element('option',display(v)); o.value=v; s.append(o); }
  s.value=current; s.onchange=()=>run(()=>onChange(s.value)); return s;
}
async function update(item, patch) {
  const next={...item,...patch,updatedAt:Date.now(),history:[...item.history,{at:Date.now(),status:patch.status||item.status}].slice(-50)};
  await put(next); await render();
}
let view='all';
window.clearInboxFilters=()=>{
  view='all';$('view').value='all';$('query').value='';$('sourceFilter').value='';$('categoryFilter').value='';
};
function canonical(url) {
  try {
    const u=new URL(url);u.hash='';
    for(const k of [...u.searchParams.keys()]) if(k.startsWith('utm_')||['fbclid','gclid'].includes(k)) u.searchParams.delete(k);
    u.searchParams.sort();return u.href;
  } catch {return '';}
}
function period(time) {
  const start=new Date();start.setHours(0,0,0,0);
  return time>=start.getTime()?'Днес':time>=start.getTime()-6*86400000?'Последните 7 дни':'По-стари';
}
async function mergeDuplicate(keep, other) {
  if(!confirm('Да се обединят ли двата записа с еднакъв линк?'))return;
  const files=[...keep.files,...other.files];
  if(other.image && other.image!==keep.image) files.push({name:'shared-image',type:'image/png',data:other.image});
  await put({...keep,title:keep.title||other.title,text:[...new Set([keep.text,other.text].filter(Boolean))].join('\n\n'),
    files,tags:[...new Set([...keep.tags,...other.tags])],reactionDeadline:keep.reactionDeadline||other.reactionDeadline,
    history:[...keep.history,{at:Date.now(),mergedFrom:other.id,source:other.source}],updatedAt:Date.now()});
  await put({...other,deleted:true,title:'',text:'',url:'',image:'',files:[],updatedAt:Date.now()});
  await render();
}
async function render() {
  const items=(await all()).map(normalize).filter(i=>!i.deleted).sort((a,b)=>b.createdAt-a.createdAt);
  const source=$('sourceFilter'), prev=source.value;
  source.replaceChildren(element('option','Всички източници')); source.firstChild.value='';
  for(const s of [...new Set(items.map(i=>i.source))]) {const o=element('option',s);o.value=s;source.append(o);}
  source.value=[...source.options].some(o=>o.value===prev)?prev:'';
  $('counts').textContent=items.length+' записа · '+items.filter(i=>i.status==='new').length+' нови · '+items.filter(i=>i.status==='action').length+' за действие';
  const q=$('query').value.toLowerCase(), cat=$('categoryFilter').value;
  const selected=window.MuseDashboard.render(items);
  const shown=items.filter(i=>(!selected||window.MuseDashboard.matches(i,selected))&&(view==='all'||i.status===view)&&(!source.value||i.source===source.value)&&(!cat||i.category===cat)&&[i.title,i.text,i.url,i.source,i.category,...i.tags].join(' ').toLowerCase().includes(q));
  const list=$('list'); list.replaceChildren();
  if(!shown.length) list.append(element('p','Няма записи за този филтър.','muted'));
  const group=$('group').value, groups=new Map();
  for(const i of shown) {
    const key=group==='source'?i.source:group==='category'?(i.category||'Без категория'):group==='status'?labels[i.status]:group==='age'?period(i.createdAt):'';
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(i);
  }
  const ordered=[...groups].flatMap(([key,entries])=>entries.map((i,n)=>({i,heading:n===0?key:''})));
  for(const {i,heading} of ordered) {
    if(heading) list.append(element('h2',heading));
    const card=element('article',undefined,'card');
    card.append(element('div',[i.source,new Date(i.createdAt).toLocaleString('bg-BG'),labels[i.status]].join(' · '),'muted'));
    card.append(element('h3',i.title||i.url||i.fileName||'Бележка'));
    if(i.text) card.append(element('p',i.text,'bodytext'));
    if(i.url) {const a=element('a','Отвори оригиналния източник');a.href=i.url;a.target='_blank';a.rel='noopener noreferrer';card.append(a);}
    if(i.image) {const img=element('img');img.src=i.image;img.alt='Споделена снимка';card.append(img);}
    for(const f of i.files) {
      const a=element('a','Изтегли: '+f.name); a.href=f.data;a.download=f.name;card.append(element('p'));card.lastChild.append(a);
    }
    if(i.suggestedAction) card.append(element('p','Предложение: '+i.suggestedAction,'muted'));
    if(i.reactionDeadline) card.append(element('p','Срок за реакция: '+i.reactionDeadline,'muted'));
    const controls=element('div',undefined,'actions');
    controls.append(select(statuses,i.status,v=>update(i,{status:v}),v=>labels[v]));
    controls.append(select(['',...categories],i.category,v=>update(i,{category:v}),v=>v||'Категория'));
    controls.append(button('Редактирай',()=>{
      $('editId').value=i.id; $('editTitle').value=i.title; $('editText').value=i.text;
      $('editTags').value=i.tags.join(', '); $('editDeadline').value=i.reactionDeadline;
      $('editor').showModal();
    }));
    controls.append(button('Копирай',async()=>{await navigator.clipboard.writeText([i.title,i.text,i.url].filter(Boolean).join('\n'));notice('Копирано.');}));
    controls.append(button('Изтрий',async()=>{if(confirm('Изтриване на записа? При синхронизация изтриването ще се пренесе и в буфера.')) await update(i,{deleted:true,files:[],image:'',text:'',title:'',url:''});}));
    const key=canonical(i.url), duplicate=key && items.find(x=>x.id!==i.id&&canonical(x.url)===key);
    if(duplicate) controls.append(button('Обедини дубликат',()=>mergeDuplicate(i,duplicate)));
    card.append(controls);list.append(card);
  }
}
async function importItems(data) {
  if(!Array.isArray(data)) throw Error('Очаква се JSON масив.');
  const existing=new Map((await all()).map(i=>[i.id,i]));
  let count=0;
  for(const raw of data) {
    if(!raw || typeof raw!=='object' || !raw.id) continue;
    const old=existing.get(raw.id);
    // Muse exports omit attachments. Keep them when importing an updated review.
    const item=normalize({...old,...raw});
    if(!old || item.updatedAt>normalize(old).updatedAt) {await put(item);existing.set(item.id,item);count++;}
  }
  await render(); return count;
}
function downloadJSON(data,name) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  const a=element('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
const CFG='share-inbox-sync';
const ITEMS_AUTO='muse-items-auto-v1';
const BUFFER_DEFAULT={owner:'xrefresh52-svg',repo:'lichna-kutiya-private'};
function settings() { try{return {...BUFFER_DEFAULT,...JSON.parse(localStorage.getItem(CFG)||'{}')};}catch{return {...BUFFER_DEFAULT};} }
async function verifyPrivateRepo(base,headers) {
  const r=await fetch(base,{headers,cache:'no-store'});
  if(r.status===401)throw Error('GitHub не приема ключа. Провери дали е валиден и неизтекъл.');
  if(r.status===404)throw Error('Ключът няма достъп до това хранилище. Избери Only select repositories → '+settings().repo+' и Contents: Read and write.');
  if(!r.ok)throw Error('GitHub отказа достъп (HTTP '+r.status+'). Провери правата на ключа.');
  if(!(await r.json()).private)throw Error('Хранилището е публично. Избери частно хранилище.');
}
async function pullItems() {
  const cfg=settings();
  if(!cfg.owner||!cfg.repo||!cfg.token||!/^[a-zA-Z0-9-]+$/.test(cfg.owner)||!/^[a-zA-Z0-9_.-]+$/.test(cfg.repo)) throw Error('Настрой частния GitHub буфер.');
  const base='https://api.github.com/repos/'+cfg.owner+'/'+cfg.repo;
  const headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+cfg.token,'X-GitHub-Api-Version':'2022-11-28'};
  await verifyPrivateRepo(base,headers);
  const r=await fetch(base+'/contents/items.json',{headers,cache:'no-store'});
  if(r.status===404)return 0;
  if(!r.ok)throw Error('GitHub GET '+r.status);
  const f=await r.json(),bytes=Uint8Array.from(atob(f.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
  return await importItems(JSON.parse(new TextDecoder().decode(bytes)));
}
async function sync() {
  const cfg=settings();
  if(!cfg.owner||!cfg.repo||!cfg.token) throw Error('Липсват GitHub настройки.');
  if(!/^[a-zA-Z0-9-]+$/.test(cfg.owner)||!/^[a-zA-Z0-9_.-]+$/.test(cfg.repo)) throw Error('Невалидно хранилище.');
  const endpoint='https://api.github.com/repos/'+cfg.owner+'/'+cfg.repo+'/contents/items.json';
  const headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+cfg.token,'X-GitHub-Api-Version':'2022-11-28'};
  // Verify privacy before transferring content.
  await verifyPrivateRepo('https://api.github.com/repos/'+cfg.owner+'/'+cfg.repo,headers);
  for(let attempt=0;attempt<3;attempt++) {
    const r=await fetch(endpoint,{headers,cache:'no-store'}); let sha,remote=[];
    if(r.ok) {
      const file=await r.json();sha=file.sha;
      const bytes=Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
      remote=JSON.parse(new TextDecoder().decode(bytes));
      await importItems(remote);
    } else if(r.status!==404) throw Error('GitHub GET '+r.status);
    const merged=(await all()).map(normalize);
    const bytes=new TextEncoder().encode(JSON.stringify(merged,null,2));
    if(bytes.length>800000) throw Error('Буферът е твърде голям за този GitHub обмен. Експортирай файловете локално.');
    let binary=''; for(const b of bytes) binary+=String.fromCharCode(b);
    const body={message:'Синхронизация на Лична кутия',content:btoa(binary)};if(sha) body.sha=sha;
    const p=await fetch(endpoint,{method:'PUT',headers,body:JSON.stringify(body)});
    if(p.status===409 || p.status===422) continue;
    if(!p.ok) throw Error('GitHub PUT '+p.status);
    notice('Синхронизирани '+merged.length+' записа.');return;
  }
  throw Error('Конфликт в GitHub. Опитай отново.');
}
function tokenExpiryWarning() {
  const cfg = settings();
  if (!cfg.tokenExpires) return;
  const days = Math.ceil((new Date(cfg.tokenExpires).getTime() - Date.now()) / 86400000);
  if (days < 0) notice('Token-ът е изтекъл. Създай нов и го въведи в настройките на буфера.');
  else if (days <= 7) notice('Token-ът изтича след ' + days + ' дни. Създай нов навреме, за да не спре синхронизацията.');
}
let syncing = false;
async function autoSync() {
  const cfg = settings();
  if (syncing || !cfg.token) return;
  syncing = true;
  try { await sync(); } catch(e) { notice('Автоматичната синхронизация не мина: ' + e.message); }
  syncing = false;
}
function init() {
  window.MuseDashboard.init();
  for(const c of categories) {const o=element('option',c);o.value=c;$('categoryFilter').append(o);}
  $('query').oninput=$('sourceFilter').onchange=$('categoryFilter').onchange=()=>run(render);
  $('group').onchange=()=>run(render);
  $('view').onchange=e=>{view=e.target.value;run(render);};
  $('addForm').onsubmit=e=>{e.preventDefault();run(async()=>{await saveNew(Object.fromEntries(new FormData(e.target)));e.target.reset();await render();notice('Записано.');await autoSync();});};
  $('export').onclick=()=>run(async()=>downloadJSON(await all(),'lichna-kutiya.json'));
  $('museExport').onclick=()=>run(async()=>downloadJSON((await all()).filter(i=>!i.deleted).map(({image,files,...i})=>i),'muse-review.json'));
  $('musePrompt').onclick=()=>run(async()=>{
    await navigator.clipboard.writeText('Прегледай приложения muse-review.json. Върни само JSON масив със същите id и съдържание. За всеки запис предложи category от: Лични, Работа, NIKO AltelElectric, Свободен пазар, Документи, Видео, Други. Използвай status new, reviewed, action, done или ignored. Добави tags като масив от текст и suggestedAction като кратко предложение. reactionDeadline попълвай само при изрично посочен срок. За променените записи задай updatedAt като текущ Unix timestamp в милисекунди, по-голям от предишния. Не изпращай, публикувай или изпълнявай действия.');
    notice('Инструкцията за Muse е копирана.');
  });
  $('import').onchange=e=>run(async()=>{const f=e.target.files[0];if(!f)return;const data=JSON.parse(await f.text());if(confirm('Да се обединят ли записите от този JSON файл?')) {notice('Обновени: '+await importItems(data));}e.target.value='';});
  $('triage').onclick=()=>run(async()=>{
    let n=0;for(const raw of await all()) {const i=normalize(raw);if(i.deleted||i.status!=='new')continue;
      await put({...i,...classify(i),tags:i.tags,status:'reviewed',updatedAt:Date.now(),history:[...i.history,{at:Date.now(),status:'reviewed',by:'local-rules'}].slice(-50)});n++;
    }await render();notice('Локално прегледани: '+n+'. Провери предложенията.');});
  $('editForm').onsubmit=e=>{e.preventDefault();run(async()=>{
    const i=(await all()).find(x=>x.id===$('editId').value);if(!i)throw Error('Записът липсва.');
    await update(normalize(i),{title:$('editTitle').value,text:$('editText').value,tags:$('editTags').value.split(',').map(s=>s.trim()).filter(Boolean),reactionDeadline:$('editDeadline').value});$('editor').close();
  });};
  $('cancelEdit').onclick=()=>$('editor').close();
  const cfg=settings();for(const k of ['owner','repo','token','tokenExpires']) $('syncForm').elements[k].value=cfg[k]||'';
  $('syncForm').onsubmit=e=>{e.preventDefault();run(async()=>{
    const cfg=Object.fromEntries(new FormData(e.target));localStorage.setItem(CFG,JSON.stringify(cfg));
    if($('connectAuto').checked) {
      localStorage.setItem(ITEMS_AUTO,'1');localStorage.setItem('muse-dashboard-auto-v1','1');$('itemsAuto').checked=true;
    }
    notice('Настройките са запазени. Провери връзката с „Получавай записи сега“.');
  });};
  $('reviewKoda').onclick=()=>run(async()=>{
    let n=0;
    for(const raw of await all()) {const i=normalize(raw);
      if(i.deleted||i.status!=='new'||i.needsReview) continue;
      await put({...i,needsReview:true,updatedAt:Date.now(),history:[...i.history,{at:Date.now(),event:'sent-for-review'}].slice(-50)});n++;
    }
    await render();
    notice(n ? 'Маркирани за преглед от Koda: '+n+'. Синхронизирам…' : 'Няма нови записи за преглед.');
    if(n) await autoSync();
  });
  $('sync').onclick=()=>run(async()=>{if(confirm('Да се изпратят ли записите към настроеното частно GitHub хранилище?')) await sync();});
  $('pullItems').onclick=()=>run(async()=>notice('Получени или обновени записи: '+await pullItems()));
  $('itemsAuto').checked=localStorage.getItem(ITEMS_AUTO)==='1';
  $('itemsAuto').onchange=e=>localStorage.setItem(ITEMS_AUTO,e.target.checked?'1':'0');
  $('forget').onclick=()=>{localStorage.removeItem(CFG);localStorage.removeItem(ITEMS_AUTO);localStorage.removeItem('muse-dashboard-auto-v1');localStorage.removeItem('muse-dashboard-remote-v1');$('itemsAuto').checked=false;$('syncForm').reset();$('syncForm').elements.owner.value=BUFFER_DEFAULT.owner;$('syncForm').elements.repo.value=BUFFER_DEFAULT.repo;notice('Настройките са премахнати от устройството.');};
  const p=new URLSearchParams(location.search);
  run(async()=>{
    if(p.has('title')||p.has('text')||p.has('url')) {await saveNew(Object.fromEntries(p));history.replaceState({},'',location.pathname);}
    else if(p.has('shared')) history.replaceState({},'',location.pathname);
    await render();
    if('serviceWorker' in navigator) await navigator.serviceWorker.register('./sw.js');
    tokenExpiryWarning();
    if(settings().token) await autoSync();
    await render();
  });
}
window.renderInbox=render;
init();
