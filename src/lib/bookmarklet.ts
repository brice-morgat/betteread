import { APPSYNC_URL } from "./goodreadsApi";

/**
 * Favori «Synchroniser», à lancer sur une page goodreads.com (où l'utilisateur est déjà connecté):
 *  1. redemande à Goodreads la page ouverte et envoie ce HTML frais à BetterRead, qui l'analyse (lecture). Le contenu
 *     de l'onglet n'est pas envoyé: ses données datent de son chargement et pourraient annuler un changement plus récent;
 *  2. si l'utilisateur a activé l'écriture, exécute dans le navigateur les changements en attente (écriture).
 *
 * Sécurité: aucun cookie, mot de passe ni jeton Goodreads n'est envoyé à BetterRead (les jetons que contient le HTML
 * d'une page sont retirés par le favori avant l'envoi). Pour écrire, le favori ne peut
 * appeler QUE l'adresse de l'API Goodreads codée en dur ci-dessous: même un serveur BetterRead compromis ne pourrait
 * pas lui faire envoyer le jeton de session ailleurs. Toute la logique métier reste côté serveur.
 */
/**
 * Cœur commun au favori et au script automatique: définit `brSync({ingest})`, qui renvoie `{ok, lines}`.
 * Une seule version de cette logique: le favori et le script ne peuvent pas diverger.
 */
function syncCore(appOrigin: string, token: string): string {
  return `const A=${JSON.stringify(appOrigin)},T=${JSON.stringify(token)},E=${JSON.stringify(APPSYNC_URL)};
const L={book:"fiche livre",shelf:"étagère",review:"avis",edit:"formulaire d'avis",other:"autre page"};
const H={"Content-Type":"application/json","Authorization":"Bearer "+T};
const post=(p,b)=>fetch(A+p,{method:"POST",headers:H,body:JSON.stringify(b)});
const C=h=>h.replace(/("[\\w-]*(?:token|jwt|secret|password|api[-_]?key)[\\w-]*"\\s*:\\s*")[^"]*(")/gi,"$1REDACTED$2");
async function brSync(P){
const say=[];let ok=true;
try{
if(P.ingest){
const f=await fetch(location.href,{credentials:"include",cache:"no-store"});
if(!f.ok){ok=false;say.push("Page non relue (code "+f.status+"): rechargez-la et réessayez.")}
else{
const r=await post("/api/sync/goodreads/ingest",{kind:"page",url:f.url,html:C(await f.text())});
const j=await r.json().catch(()=>({}));
if(r.status===401)return{ok:false,lines:["Jeton refusé. Réglages → Goodreads, puis recréez le favori ou le script."]};
say.push(r.ok?"Page reçue ("+(L[j.pageKind]||"autre")+")"+(j.message?": "+j.message:""):"Page non analysée: "+(j.error||"code "+r.status))
}
}
let o={needPages:[],requests:[],jwtPage:null};
for(let i=0;i<3;i++){
const g=await fetch(A+"/api/sync/goodreads/ops",{headers:H});
if(g.status===401)return{ok:false,lines:["Jeton refusé. Réglages → Goodreads, puis recréez le favori ou le script."]};
o=await g.json();
if(!o.needPages||!o.needPages.length||i===2)break;
for(const u of o.needPages){
if(!/^https:\\/\\/www\\.goodreads\\.com\\//.test(u))continue;
try{const p=await fetch(u,{credentials:"include",cache:"no-store"});const h=await p.text();await post("/api/sync/goodreads/ingest",{kind:"page",url:p.url,html:C(h)})}catch(e){}
}
}
if(o.requests&&o.requests.length&&o.jwtPage&&/^https:\\/\\/www\\.goodreads\\.com\\//.test(o.jwtPage)){
const jp=await(await fetch(o.jwtPage,{credentials:"include"})).text();
const m=jp.match(/"jwtToken":"([^"]+)"/);
if(!m){ok=false;say.push("Session Goodreads introuvable: rechargez Goodreads et réessayez.")}
else{
let waf=null;
try{if(window.AwsWafIntegration&&window.AwsWafIntegration.getToken)waf=await window.AwsWafIntegration.getToken()}catch(e){}
const results=[];
for(const q of o.requests){
if(q.url!==E)continue;
let status=0,text="";
try{
const hd={"content-type":"application/json","accept":"application/json","authorization":m[1],"x-waf-evaluate":"true"};
if(waf)hd["x-aws-waf-token"]=waf;
const x=await fetch(E,{method:"POST",headers:hd,body:JSON.stringify(q.body)});
status=x.status;text=(await x.text()).slice(0,6000)
}catch(e){text=String(e)}
results.push({id:q.id,status:status,body:text})
}
const rr=await post("/api/sync/goodreads/ops/result",{results:results});
const s=await rr.json().catch(()=>({}));
if(s.failed||s.retry)ok=false;
say.push("Modifications: "+(s.done||0)+" appliquée(s)"+(s.failed?", "+s.failed+" refusée(s)":"")+(s.retry?", "+s.retry+" à réessayer":""))
}
}
if(P.full&&o.listUrl&&/^https:\\/\\/www\\.goodreads\\.com\\//.test(o.listUrl)){
let total=0,got=0,created=0,upd=0;
for(let n=1;n<=30;n++){
let j={};
try{
const p=await fetch(o.listUrl+"&page="+n,{credentials:"include",cache:"no-store"});
const h=await p.text();
const r=await post("/api/sync/goodreads/ingest",{kind:"page",url:p.url,html:C(h),own:true});
j=await r.json().catch(()=>({}));
if(!r.ok||!j.stats){ok=false;say.push("Bibliothèque non lue: "+(j.error||"page inattendue"));break}
}catch(e){ok=false;say.push("Bibliothèque illisible.");break}
if(n===1)total=j.stats.totalBooks||0;
got+=j.stats.rows;created+=j.stats.created;upd+=j.stats.statusUpdated;
if(!j.stats.rows||(total&&got>=total))break;
await new Promise(f=>setTimeout(f,400))
}
say.push("Bibliothèque lue: "+got+(total?" sur "+total:"")+" livre(s), "+created+" ajouté(s), "+upd+" statut(s) mis à jour")
}
return{ok:ok,lines:say}
}catch(e){return{ok:false,lines:["Envoi impossible. Goodreads bloque peut-être les envois vers un autre site, ou BetterRead n'est pas joignable depuis cet appareil."]}}
}`;
}

/** Favori «Synchroniser»: un clic sur une page goodreads.com. */
export function buildBookmarklet(appOrigin: string, token: string): string {
  const code = `(async()=>{
if(!/(^|\\.)goodreads\\.com$/.test(location.hostname)){alert("BetterRead: ouvrez d'abord une page goodreads.com, puis relancez ce favori.");return}
${syncCore(appOrigin, token)}
const R=await brSync({ingest:true});
alert("BetterRead\\n"+R.lines.join("\\n"))
})()`;
  return "javascript:" + encodeURIComponent(code.replace(/\n/g, ""));
}

/**
 * Script automatique (Tampermonkey, Violentmonkey, app «Userscripts» sur iPhone…): même cœur que le favori, mais
 * déclenché tout seul. Il s'exécute:
 *  - quand BetterRead ouvre une fenêtre Goodreads (nom «brsync»): il envoie les changements en attente puis ferme la
 *    fenêtre. Avec «#brsync-full» (bouton Synchroniser), il relit aussi toute la bibliothèque Goodreads;
 *  - à chaque fiche livre ou étagère ouverte (lecture), et toutes les minutes tant qu'un onglet Goodreads est visible
 *    (écriture des changements en attente). Les autres pages ne sont jamais envoyées.
 */
export function buildUserscript(appOrigin: string, token: string): string {
  return `// ==UserScript==
// @name         BetterRead – synchronisation Goodreads
// @namespace    betterread
// @version      1.3
// @description  Envoie vos changements BetterRead vers Goodreads et lit vos livres, avec votre session. Contient votre jeton personnel: ne le partagez pas.
// @match        https://www.goodreads.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==
(function(){
${syncCore(appOrigin, token)}
const popup=window.name==="brsync"||location.hash.indexOf("#brsync")===0;
const full=location.hash==="#brsync-full";
const ingestable=/^\\/book\\/show\\//.test(location.pathname)||/^\\/review\\/list(\\/|$)/.test(location.pathname);
let box=null,busy=false,hide=0;
const show=t=>{if(!document.body)return;if(!box){box=document.createElement("div");box.style.cssText="position:fixed;z-index:2147483647;left:0;right:0;top:0;padding:14px;background:#1c1917;color:#fff;font:14px sans-serif;text-align:center";box.onclick=()=>{box.remove();box=null}}if(!box.isConnected)document.body.appendChild(box);box.textContent=t;clearTimeout(hide);if(!popup)hide=setTimeout(()=>{if(box)box.remove()},8000)};
async function go(first){
if(busy)return;busy=true;
try{
const loud=popup||(first&&ingestable);
if(loud)show("BetterRead synchronise…");
const R=await brSync({ingest:first&&ingestable,full:first&&full});
if(loud||(R.ok&&R.lines.length))show("BetterRead: "+(R.lines.join(" · ")||"rien à envoyer"));
if(popup&&R.ok)setTimeout(()=>window.close(),1500)
}finally{busy=false}
}
go(true);
setInterval(()=>{if(document.visibilityState==="visible")go(false)},60000)
})();
`;
}

/**
 * Enregistreur (outil de développement): note les appels réseau que Goodreads fait quand vous agissez
 * (changer d'étagère, noter…), pour que BetterRead sache comment écrire sur votre compte.
 * 1er clic: démarre. Faites l'action. 2e clic: envoie la liste. Chaque action est aussi envoyée dès son départ, car
 * un formulaire qui recharge la page efface l'enregistreur. Le seul en-tête retenu est «next-action» (nom de l'action
 * appelée), jamais les cookies ni les jetons.
 */
export function buildRecorder(appOrigin: string, token: string): string {
  const code = `(async()=>{
const A=${JSON.stringify(appOrigin)},T=${JSON.stringify(token)};
if(!/(^|\\.)goodreads\\.com$/.test(location.hostname)){alert("BetterRead: ouvrez d'abord une page goodreads.com.");return}
const S=window.__brRec;
if(S){
document.removeEventListener("submit",S.h,true);HTMLFormElement.prototype.submit=S.fs;
window.fetch=S.f;XMLHttpRequest.prototype.open=S.o;XMLHttpRequest.prototype.send=S.s;navigator.sendBeacon=S.b;delete window.__brRec;
const res=performance.getEntriesByType("resource").filter(e=>e.startTime>=S.t0&&/^(fetch|xmlhttprequest|beacon|other)$/.test(e.initiatorType)&&e.name.indexOf(A)!==0&&!/\\.(js|css|png|jpe?g|gif|svg|webp|woff2?|ico)(\\?|$)/i.test(e.name)).slice(0,100).map(e=>({url:e.name.slice(0,1000),type:e.initiatorType,status:e.responseStatus||undefined,at:Math.round(e.startTime-S.t0)}));
try{
const r=await fetch(A+"/api/sync/goodreads/ingest",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+T},body:JSON.stringify({kind:"recording",url:location.href,calls:S.calls.slice(0,150),resources:res})});
const j=await r.json().catch(()=>({}));
alert(r.ok?"BetterRead: "+S.calls.length+" appel(s) envoyé(s) ✓\\n"+(j.message||""):"BetterRead: refusé (code "+r.status+"). "+(j.error||""))
}catch(e){alert("BetterRead: envoi impossible.")}
return}
const calls=[],f=window.fetch,o=XMLHttpRequest.prototype.open,s=XMLHttpRequest.prototype.send;
const keep=(m,u)=>u.indexOf(A)!==0&&(m!=="GET"||/graphql|appsync/i.test(u));
const str=b=>{if(b==null)return undefined;if(typeof b==="string")return b.slice(0,8000);try{if(b instanceof URLSearchParams)return b.toString().slice(0,8000);if(b instanceof FormData)return Array.from(b.entries()).map(e=>e[0]+"="+(typeof e[1]==="string"?e[1]:"[fichier]")).join("&").slice(0,8000)}catch(e){}return"[corps non texte]"};
const noise=/\\/(logging|report_metric|metrics_logging)|unagi\\.amazon|awswaf/i;
const now=c=>{if(noise.test(c.url)||c.url.indexOf(A)===0)return;try{f.call(window,A+"/api/sync/goodreads/ingest",{method:"POST",keepalive:true,headers:{"Content-Type":"application/json","Authorization":"Bearer "+T},body:JSON.stringify({kind:"recording",url:location.href,calls:[c]})}).catch(()=>{})}catch(e){}};
const abs=u=>{try{return new URL(u,location.href).href}catch(e){return String(u)}};
const form=x=>{if(x&&String(x.method).toUpperCase()==="POST"){const c={method:"FORM",url:abs(x.getAttribute("action")||location.href),body:str(new FormData(x))};calls.push(c);now(c)}};
const h=e=>form(e.target),fs=HTMLFormElement.prototype.submit;
document.addEventListener("submit",h,true);
HTMLFormElement.prototype.submit=function(){form(this);return fs.apply(this,arguments)};
window.fetch=async function(i,n){
const u=String(typeof i==="string"?i:(i&&i.url)||i),m=String((n&&n.method)||(i&&i.method)||"GET").toUpperCase();
let a;try{a=new Headers((n&&n.headers)||(i&&i.headers)||{}).get("next-action")||undefined}catch(e){}
if(keep(m,u))now({method:m,url:abs(u),body:str(n&&n.body),action:a});
const res=await f.apply(this,arguments);
if(keep(m,u)){const c={method:m,url:u,body:str(n&&n.body),action:a,status:res.status};try{c.response=(await res.clone().text()).slice(0,3000)}catch(e){}calls.push(c)}
return res};
XMLHttpRequest.prototype.open=function(m,u){this.__br={method:String(m).toUpperCase(),url:String(u)};return o.apply(this,arguments)};
XMLHttpRequest.prototype.send=function(b){const x=this,i=x.__br;
if(i&&keep(i.method,i.url))now({method:i.method,url:abs(i.url),body:str(b)});
if(i&&keep(i.method,i.url)){x.addEventListener("loadend",function(){const c={method:i.method,url:i.url,body:str(b),status:x.status};try{c.response=String(x.responseText).slice(0,3000)}catch(e){}calls.push(c)})}
return s.apply(this,arguments)};
const b=navigator.sendBeacon;
if(b){navigator.sendBeacon=function(u,d){const url=String(u);if(url.indexOf(A)!==0)calls.push({method:"BEACON",url,body:str(d)});return b.apply(this,arguments)}}
window.__brRec={calls,f,o,s,b,h,fs,t0:performance.now()};
alert("BetterRead: enregistrement démarré.\\nFaites maintenant l'action sur Goodreads. Elle est envoyée au fur et à mesure. Si la page ne change pas, recliquez ce favori pour terminer; si elle se recharge, c'est déjà fini.")
})()`;
  return "javascript:" + encodeURIComponent(code.replace(/\n/g, ""));
}
