const CACHE='lichna-kutiya-muse-v12';
const ASSETS=['./','./index.html','./app.js','./dashboard.js','./style.css','./manifest.webmanifest','./icons/icon.svg','./icons/icon-192.png','./icons/icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS.map(a=>new Request(a,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('lichna-kutiya-muse-')||k==='share-inbox-v2').filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
function readFile(f){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(r.error);r.readAsDataURL(f);});}
function store(item){return new Promise((resolve,reject)=>{
 const r=indexedDB.open('share-inbox',2);
 r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('items'))r.result.createObjectStore('items',{keyPath:'id'});};
 r.onerror=()=>reject(r.error);
 r.onsuccess=()=>{const db=r.result,tx=db.transaction('items','readwrite');tx.objectStore('items').put(item);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=tx.onabort=()=>{db.close();reject(tx.error);};};
});}
function source(url){try{const h=new URL(url).hostname.toLowerCase();for(const [d,n] of [['facebook.com','Facebook'],['youtube.com','YouTube'],['youtu.be','YouTube'],['instagram.com','Instagram'],['tiktok.com','TikTok'],['viber.com','Viber']])if(h===d||h.endsWith('.'+d))return n;return h;}catch{return 'Ръчно';}}
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(u.origin!==self.location.origin)return;
 if(e.request.method==='POST'&&u.pathname.endsWith('/share-target')){
  e.respondWith((async()=>{
   try{
    const f=await e.request.formData(),title=String(f.get('title')||''),text=String(f.get('text')||'');
    const url=String(f.get('url')||((text.match(/https?:\/\/[^\s]+/)||[])[0])||'');
    const files=[];let total=0;
    for(const file of f.getAll('files')) {
     if(!(file instanceof File)||!file.size)continue;
     total+=file.size;if(total>15*1024*1024)throw Error('Файловете надвишават 15 MB. Сподели по-малък файл.');
     files.push({name:file.name,type:file.type,data:await readFile(file)});
    }
    const now=Date.now();
    await store({id:crypto.randomUUID(),title,text,url,source:source(url),fileName:files.map(f=>f.name).join(', '),files,image:'',createdAt:now,updatedAt:now,status:'new',category:'',tags:[],history:[],needsReview:false,deleted:false,reactionDeadline:'',suggestedAction:''});
    return Response.redirect(new URL('./index.html?shared=1',self.registration.scope).href,303);
   }catch(err){
    return new Response('Неуспешно запазване. '+String(err.message||'')+' Върни се и опитай отново.',{status:500,headers:{'Content-Type':'text/plain; charset=utf-8'}});
   }
  })());return;
 }
 if(e.request.method==='GET'){
  e.respondWith(caches.open(CACHE).then(async c=>{
   if(e.request.mode==='navigate'){try{return await fetch(e.request);}catch{return (await c.match('./index.html'))||Response.error();}}
   return (await c.match(e.request))||fetch(e.request);
  }));
 }
});
