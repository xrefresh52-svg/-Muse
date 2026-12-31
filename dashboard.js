// Declarative dashboard. Imported configurations never execute code.
window.MuseDashboard = (() => {
  const KEY='muse-dashboard-v1', AUTO='muse-dashboard-auto-v1', REMOTE='muse-dashboard-remote-v1';
  const colors=['red','orange','blue','green','purple','gray'];
  const colorNames={red:'Червено',orange:'Оранжево',blue:'Синьо',green:'Зелено',purple:'Лилаво',gray:'Сиво'};
  const dues=['any','today','overdue','week','none'];
  const dueNames={any:'Всеки срок',today:'Днес',overdue:'Просрочени',week:'Следващи 7 дни',none:'Без срок'};
  const make=(title,color,status='all',category='')=>({id:uuid(),title,color,status,category,source:'',due:'any',visible:true});
  const defaults=()=>({version:1,title:'Моето табло',columns:2,updatedAt:Date.now(),widgets:[
    make('За действие','red','action'),make('Нови записи','orange','new'),
    make('Работа','blue','all','Работа'),make('НИКО Алтелектрик','green','all','NIKO AltelElectric'),
    make('Свободен пазар','purple','all','Свободен пазар'),make('Готово','gray','done')
  ]});
  const clone=x=>JSON.parse(JSON.stringify(x));
  function validate(raw) {
    if(!raw||raw.version!==1||!Array.isArray(raw.widgets)||raw.widgets.length>30||!raw.widgets.length)
      throw Error('Невалидна конфигурация на таблото.');
    if(typeof raw.title!=='string'||!raw.title.trim()||![1,2,3].includes(raw.columns)) throw Error('Невалидно заглавие или колони.');
    const ids=new Set();
    const widgets=raw.widgets.map(w=>{
      if(!w||typeof w.title!=='string'||!w.title.trim()||!colors.includes(w.color)||
        !['all',...statuses].includes(w.status)||!['',...categories].includes(w.category||'')||!dues.includes(w.due||'any'))
        throw Error('Невалидни настройки на карта.');
      const id=typeof w.id==='string'&&w.id.length<=80&&!ids.has(w.id)?w.id:uuid();ids.add(id);
      return {id,title:w.title.trim().slice(0,60),color:w.color,status:w.status,category:w.category||'',
        source:typeof w.source==='string'?w.source.trim().slice(0,80):'',due:w.due||'any',visible:w.visible!==false};
    });
    if(!widgets.some(w=>w.visible)) throw Error('Остави поне една видима карта.');
    return {version:1,title:raw.title.trim().slice(0,60),columns:raw.columns,widgets,
      updatedAt:Number.isSafeInteger(raw.updatedAt)&&raw.updatedAt>0?raw.updatedAt:Date.now()};
  }
  function read() {
    try {const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved?.config)return {config:validate(saved.config),history:(saved.history||[]).slice(0,20)};}
    catch {}
    return {config:defaults(),history:[]};
  }
  let state=null,draft=null,active=null,pending=null;
  const same=(a,b)=>JSON.stringify({...a,updatedAt:0})===JSON.stringify({...b,updatedAt:0});
  function save(raw) {
    const config=validate({...raw,updatedAt:Math.max(Date.now(),state.config.updatedAt+1)});
    if(!same(config,state.config)) {
      const next={config,history:[state.config,...state.history].slice(0,20)};
      localStorage.setItem(KEY,JSON.stringify(next));state=next;
    }
    active=null;pending=null;$('dashProposal').hidden=true;
  }
  function matches(i,w) {
    if(w.status!=='all'&&i.status!==w.status)return false;
    if(w.category&&i.category!==w.category)return false;
    if(w.source&&i.source.toLowerCase()!==w.source.toLowerCase())return false;
    if(w.due==='any')return true;
    const date=/^\d{4}-\d{2}-\d{2}$/.test(i.reactionDeadline)?new Date(i.reactionDeadline+'T00:00:00'):null;
    if(w.due==='none')return !date||isNaN(date.getTime());
    if(!date||isNaN(date.getTime()))return false;
    const today=new Date();today.setHours(0,0,0,0);
    const end=new Date(today);end.setDate(end.getDate()+7);
    return w.due==='today'?+date===+today:w.due==='overdue'?date<today:w.due==='week'?date>=today&&date<end:false;
  }
  function render(items) {
    $('dashTitle').textContent=state.config.title;
    const grid=$('dashCards');grid.replaceChildren();grid.dataset.columns=state.config.columns;
    for(const w of state.config.widgets.filter(w=>w.visible)) {
      const found=items.filter(i=>matches(i,w)).sort((a,b)=>b.createdAt-a.createdAt);
      const b=button('',async()=>{
        active=active===w.id?null:w.id;
        if(active)window.clearInboxFilters();
        await renderApp();if(active)$('list').scrollIntoView({behavior:'smooth',block:'start'});
      });
      b.className='dash-card';b.dataset.color=w.color;b.setAttribute('aria-pressed',String(active===w.id));
      b.append(element('strong',w.title),element('span',String(found.length),'dash-count'));
      for(const i of found.slice(0,2))b.append(element('span',i.title||i.url||i.fileName||'Бележка','dash-preview'));
      if(!found.length)b.append(element('span','Няма записи','dash-preview'));
      grid.append(b);
    }
    const selected=state.config.widgets.find(w=>w.id===active&&w.visible);
    if(!selected)active=null;
    $('dashFilter').hidden=!selected;$('dashFilterText').textContent=selected?'Филтър · '+selected.title:'';
    return selected||null;
  }
  async function renderApp(){await window.renderInbox();}
  function open(config) {
    draft=clone(config||state.config);
    $('dashName').value=draft.title;$('dashCols').value=String(draft.columns);
    drawEditor();drawHistory();$('dashAuto').checked=localStorage.getItem(AUTO)==='1';
    if(!$('dashDialog').open)$('dashDialog').showModal();
  }
  function field(label,control) {const l=element('label',label);l.append(control);return l;}
  function drawEditor() {
    const root=$('widgetEditor');root.replaceChildren();
    draft.widgets.forEach((w,index)=>{
      const row=element('section',undefined,'widget-edit');
      const title=element('input');title.value=w.title;title.maxLength=60;title.required=true;title.oninput=()=>w.title=title.value;
      row.append(field('Име на картата',title));
      row.append(field('Статус',select(['all',...statuses],w.status,v=>w.status=v,v=>v==='all'?'Всички':labels[v])));
      row.append(field('Категория',select(['',...categories],w.category,v=>w.category=v,v=>v||'Всички')));
      row.append(field('Цвят',select(colors,w.color,v=>w.color=v,v=>colorNames[v])));
      row.append(field('Срок',select(dues,w.due,v=>w.due=v,v=>dueNames[v])));
      const source=element('input');source.value=w.source;source.maxLength=80;source.oninput=()=>w.source=source.value;row.append(field('Източник (празно за всички)',source));
      const visible=element('input');visible.type='checkbox';visible.checked=w.visible;visible.onchange=()=>w.visible=visible.checked;
      const check=field('Видима',visible);check.className='check';row.append(check);
      const actions=element('div',undefined,'actions');
      const move=delta=>{const to=index+delta;if(to<0||to>=draft.widgets.length)return;[draft.widgets[index],draft.widgets[to]]=[draft.widgets[to],draft.widgets[index]];drawEditor();};
      const up=button('Нагоре',()=>move(-1)),down=button('Надолу',()=>move(1));up.disabled=index===0;down.disabled=index===draft.widgets.length-1;
      actions.append(up,down,button('Премахни',()=>{if(draft.widgets.length>1){draft.widgets.splice(index,1);drawEditor();}}));
      row.append(actions);root.append(row);
    });
  }
  function drawHistory() {
    const root=$('dashHistory');root.replaceChildren(element('h3','Предишни изгледи'));
    if(!state.history.length)root.append(element('p','Няма запазена история.','muted'));
    for(const h of state.history) {
      try {const v=validate(h);root.append(button(new Date(v.updatedAt).toLocaleString('bg-BG')+' · '+v.title,()=>open(v)));}catch{}
    }
  }
  function banner(config) {
    pending=config;$('dashProposal').hidden=false;
  }
  async function github(method,config) {
    const cfg=settings();
    if(!cfg.owner||!cfg.repo||!cfg.token||!/^[a-zA-Z0-9-]+$/.test(cfg.owner)||!/^[a-zA-Z0-9_.-]+$/.test(cfg.repo)) throw Error('Настрой първо частния GitHub буфер.');
    const base='https://api.github.com/repos/'+cfg.owner+'/'+cfg.repo;
    const headers={'Accept':'application/vnd.github+json','Authorization':'Bearer '+cfg.token,'X-GitHub-Api-Version':'2022-11-28'};
    const repo=await fetch(base,{headers,cache:'no-store'});
    if(!repo.ok||!(await repo.json()).private)throw Error('Нужно е частно хранилище.');
    const url=base+'/contents/dashboard.json',r=await fetch(url,{headers,cache:'no-store'});
    let sha,remote;
    if(r.ok) {
      const f=await r.json();sha=f.sha;
      const bytes=Uint8Array.from(atob(f.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
      remote=validate(JSON.parse(new TextDecoder().decode(bytes)));
    }else if(r.status!==404)throw Error('GitHub GET '+r.status);
    if(method==='read')return remote;
    const bytes=new TextEncoder().encode(JSON.stringify(validate(config),null,2));
    let binary='';for(const b of bytes)binary+=String.fromCharCode(b);
    const body={message:'Обновяване на таблото Muse',content:btoa(binary)};if(sha)body.sha=sha;
    const p=await fetch(url,{method:'PUT',headers,body:JSON.stringify(body)});
    if(!p.ok)throw Error('GitHub PUT '+p.status+'. Провери актуалния изглед преди повторение.');
  }
  function init() {
    state=read();
    $('dashEdit').onclick=()=>open();
    $('dashClear').onclick=()=>{active=null;run(renderApp);};
    $('dashCancel').onclick=()=>$('dashDialog').close();
    $('dashForm').onsubmit=e=>{e.preventDefault();run(async()=>{
      draft.title=$('dashName').value;draft.columns=Number($('dashCols').value);
      save(draft);$('dashDialog').close();notice('Изгледът е запазен.');await renderApp();
    });};
    $('addWidget').onclick=()=>{if(draft.widgets.length>=30)return;draft.widgets.push(make('Нова карта','blue'));drawEditor();};
    $('dashExport').onclick=()=>run(()=>{
      draft.title=$('dashName').value;draft.columns=Number($('dashCols').value);
      downloadJSON(validate(draft),'dashboard.json');
    });
    $('dashPrompt').onclick=()=>run(async()=>{
      const instruction='Промени приложения dashboard.json според моето указание. Ако имаш изрично разрешен достъп до частния буфер, можеш да предложиш промяна на dashboard.json за потвърждение. Иначе върни само валиден JSON със същата схема version 1. Позволени columns 1, 2, 3. Карта: id, title, color (red/orange/blue/green/purple/gray), status (all/new/reviewed/action/done/ignored), category (празно или съществуваща категория), source (празно или източник), due (any/today/overdue/week/none), visible (boolean). Подреждай масива по желания ред. Запази id на съществуващите карти. Не добавяй код. Не променяй записите в кутията.';
      await navigator.clipboard.writeText(instruction);notice('Инструкцията е копирана.');
    });
    $('dashImport').onchange=e=>run(async()=>{const f=e.target.files[0];if(!f)return;const config=validate(JSON.parse(await f.text()));open(config);e.target.value='';notice('Предложението е заредено за преглед. Запази, за да го приложиш.');});
    $('dashPull').onclick=()=>run(async()=>{const c=await github('read');if(!c){notice('Няма dashboard.json в хранилището.');return;}open(c);notice('Прегледай предложения изглед и запази.');});
    $('dashPush').onclick=()=>run(async()=>{if(confirm('Да кача ли текущия запазен изглед в частното хранилище? Това заменя dashboard.json.')){await github('write',state.config);localStorage.setItem(REMOTE,JSON.stringify({...state.config,updatedAt:0}));notice('Изгледът е качен.');}});
    $('dashAuto').onchange=e=>{localStorage.setItem(AUTO,e.target.checked?'1':'0');};
    $('dashReview').onclick=()=>{if(pending)open(pending);};
    if(localStorage.getItem(AUTO)==='1')run(async()=>{
      const c=await github('read');
      if(!c)return;
      const fingerprint=JSON.stringify({...c,updatedAt:0});
      if(localStorage.getItem(REMOTE)===fingerprint)return;
      if(!same(c,state.config)) {
        save(c);await renderApp();notice('Получен е новият изглед от GitHub. Предишният е в историята.');
      }
      localStorage.setItem(REMOTE,fingerprint);
    });
  }
  return {init,render,matches,validate,getConfig:()=>clone(state.config)};
})();
