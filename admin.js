/* Mahjuris · aba Desenvolvedor (só a conta mestra) e presentes recebidos.
   - Conta mestra: dar acesso grátis por e-mail, dar pacotes de cartas, criar cupons, colocar pessoas num grupo.
   - Qualquer conta: recebe os pacotes de cartas que a conta mestra mandou para o e-mail dela.
   Quem decide é o servidor (supabase/conta-mestra.sql e supabase/desenvolvedor.sql): este arquivo só mostra as telas. */
(function(){
"use strict";
const CFG=window.MJ_CONFIG||{};
const DOC=Object.assign({nome:"Premium Docente"},(CFG.planosGrupo||{}).turma||{});
const TIPOS={premium:"Premium",turma:DOC.nome,plus:"Premium Plus (antigo)"};
const PLANO_CUPOM={premium:"Premium",premium_plus:"Premium Plus (antigo)",turma:DOC.nome};
const PRAZOS=[["30","30 dias"],["90","90 dias"],["180","6 meses"],["365","1 ano"],["","Sem prazo"]];
const SIT={ativa:"ativa",aguardando:"esperando a pessoa criar a conta",vencida:"vencida",pagante:"já paga o Premium"};
const MSG={so_admin:"Só a conta mestra pode fazer isso.",email_invalido:"Confira o e-mail.",tipo_invalido:"Escolha o tipo de acesso.",prazo_invalido:"Escolha o prazo.",
  conta_mestra:"Essa já é uma conta mestra.",sem_liberacao:"Esse e-mail não tem liberação.",sem_conta:"Não existe conta com esse e-mail. Peça para a pessoa criar a conta no app ou no site primeiro.",
  so_o_dono:"Esse grupo não é seu.",grupo_cheio:"Esse grupo já está cheio.",sem_baralho:"Marque pelo menos um baralho.",titulo_invalido:"Dê um nome ao pacote (até 80 letras).",
  ja_aberto:"A pessoa já recebeu esse pacote.",codigo_invalido:"O código do cupom precisa ter de 3 a 30 letras, números, - ou _ (sem espaço nem acento).",
  falta_plano_dias:"Escolha o plano e quantos dias o cupom dá.",falta_percent:"Diga a porcentagem de desconto.",
  value_too_long:"O pacote ficou grande demais. Mande menos baralhos de uma vez.",check_constraint:"Algum valor está fora do permitido. Confira os campos."};
const OKKEY="mjadmin.ok"; // fora do prefixo mahjuris.: não sincroniza
const cl=()=>window.MJSync&&MJSync.client;
const usr=()=>window.MJSync&&MJSync.user;
const logged=()=>!!(cl()&&usr()&&usr().id&&usr().email!=="(sem internet)");
function el(tag,cls,text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
function btn(label,cls,fn){ const b=el("button",cls,label); b.type="button"; b.addEventListener("click",fn); return b; }
function toast(t){ try{ const o=document.getElementById("mj-toast"); if(o) o.remove(); const e=el("div",null,t); e.id="mj-toast"; e.setAttribute("role","status"); document.body.appendChild(e); setTimeout(()=>e.remove(),4500); }catch(e){} }
function errMsg(e){ const m=(e&&(e.message||e.details||e.hint))||String(e||"");
  for(const k of Object.keys(MSG)) if(m.indexOf(k)>=0) return MSG[k];
  if(/Could not find the function|PGRST202|does not exist/i.test(m)) return "Esta parte ainda não foi ativada no servidor (falta rodar o SQL no Supabase).";
  if(/Failed to fetch|NetworkError|network|timeout/i.test(m)) return "Sem conexão com a internet agora.";
  return "Não deu certo: "+m; }
async function rpc(name,args){ const r=await Promise.race([cl().rpc(name,args||{}),new Promise((_,x)=>setTimeout(()=>x(new Error("timeout")),30000))]); if(r.error) throw r.error; return r.data; }
function okKey(){ const u=usr(); return u&&u.id?OKKEY+"."+u.id:null; }
function cached(){ const k=okKey(); try{ return !!k&&localStorage.getItem(k)==="1"; }catch(e){ return false; } }
async function check(){
  const k=okKey(); if(!k||!cl()) return false;
  try{ const a=!!(await rpc("is_admin")); try{ a?localStorage.setItem(k,"1"):localStorage.removeItem(k); }catch(e){} return a; }
  catch(e){ return cached(); }
}
function dia(d){ return d?new Date(d).toLocaleDateString("pt-BR"):"sem prazo"; }
function showTab(on){ if(window.MJDecks&&MJDecks.show) MJDecks.show(on); }
function openTab(){ const b=document.getElementById("tab-dev"); if(b){ b.hidden=false; b.click(); } }

/* ---------- presentes recebidos (qualquer conta) ---------- */
let giftsBusy=false;
async function receiveGifts(){
  if(giftsBusy||!logged()||!window.MJDecks) return; giftsBusy=true;
  try{
    const list=await rpc("my_gifts")||[];
    for(const g of list){
      const n=MJDecks.addGift(g.id,Array.isArray(g.decks)?g.decks:[]);
      try{ await rpc("claim_gift",{p_id:g.id}); }catch(e){}
      if(n) toast("Você ganhou o pacote “"+g.title+"”: "+n+(n===1?" baralho novo":" baralhos novos")+" na aba Baralhos.");
    }
  }catch(e){} // sem a função no servidor ou sem internet: tenta de novo na próxima abertura
  giftsBusy=false;
}
/* chamado pelo jogo quando termina de abrir (depois do login) */
function started(){
  if(cached()) showTab(true);
  check().then(a=>showTab(a));
  receiveGifts();
}

/* ---------- botão na tela da Conta (chamado por sync.js) ---------- */
function mount(box,closeAcc){
  const slot=el("div"); slot.style.cssText="display:flex;flex-direction:column;gap:8px";
  const before=[...box.children].find(c=>c.tagName==="BUTTON"&&/Sair da conta/.test(c.textContent));
  before?box.insertBefore(slot,before):box.appendChild(slot);
  const add=()=>{ if(slot.childElementCount) return;
    slot.append(el("p","mjs-n","Esta é a conta mestra: tudo liberado, sem prazo."),
      btn("Abrir a aba Desenvolvedor","mjs-b",()=>{ closeAcc&&closeAcc(); openTab(); })); };
  if(cached()) add();
  check().then(a=>{ showTab(a); if(a) add(); else slot.replaceChildren(); });
}

/* ---------- aba Desenvolvedor ---------- */
const UI={open:"quem"};
function fld(id,label,inp){ const d=el("div","field"); const l=el("label",null,label); l.htmlFor=id; d.append(l,inp); return d; }
function input(id,type,ph){ const i=el("input"); i.id=id; i.type=type||"text"; if(ph) i.placeholder=ph; i.autocomplete="off"; return i; }
function select(id,opts,val){ const s=el("select"); s.id=id; opts.forEach(([v,n])=>{ const o=el("option",null,n); o.value=v; s.append(o); }); if(val!=null) s.value=val; return s; }
function msgEl(){ const m=el("p","note"); m.setAttribute("aria-live","polite"); m.style.minHeight="1.2em"; return m; }
function say(m,t,ok){ m.textContent=t; m.style.color=ok===true?"var(--ok)":ok===false?"var(--err)":""; }
function card(){ const c=el("div"); c.style.cssText="border:1px solid var(--line);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px;min-width:0"; return c; }
function armed(label,confirm,fn){ const b=btn(label,"btn small",async()=>{
  if(b.dataset.arm!=="1"){ b.dataset.arm="1"; b.textContent=confirm; setTimeout(()=>{ if(b.isConnected){ b.dataset.arm=""; b.textContent=label; } },5000); return; }
  b.disabled=true; await fn(); }); return b; }
function section(box,key,title,desc,build){
  const d=el("details"); d.open=UI.open===key; d.style.cssText="border-top:1px solid var(--line);padding-top:10px";
  const s=el("summary",null,title); s.style.cssText="cursor:pointer;font:700 1.05rem var(--f-display,system-ui)";
  d.append(s); const body=el("div"); body.style.cssText="display:flex;flex-direction:column;gap:10px;margin-top:10px";
  if(desc) body.append(el("p","note",desc));
  d.append(body); box.append(d);
  let built=false; const go=()=>{ if(d.open&&!built){ built=true; build(body); } };
  d.addEventListener("toggle",()=>{ if(d.open) UI.open=key; go(); }); go();
}

async function renderTab(box){
  if(!box) return; box.replaceChildren();
  box.append(el("h3",null,"Desenvolvedor"));
  if(!logged()){ box.append(el("p","note","Entre na sua conta para usar esta aba.")); return; }
  const a=await check(); showTab(a);
  if(!a){ box.append(el("p","note","Esta aba é só da conta mestra.")); return; }
  box.append(el("p","note","Só você vê esta aba. Tudo aqui é conferido no servidor."));
  section(box,"quem","Quem usa","Contas que entraram pelo site ou pelo app, da mais recente para a mais antiga. Toque em Dar Premium para liberar 1 ano de graça.",buildQuem);
  section(box,"acesso","Dar acesso grátis","Libere o Premium ou o "+DOC.nome+" de graça pelo e-mail. Se a pessoa ainda não tem conta, vale assim que ela criar a conta com esse e-mail, no app ou no site.",buildAcesso);
  section(box,"pacote","Dar pacote de cartas","Mande baralhos de presente para uma ou mais pessoas. Eles aparecem na aba Baralhos da pessoa na próxima vez que ela abrir o app ou o site, e ficam liberados mesmo no Free.",buildPacote);
  section(box,"cupom","Cupons","Cupom de acesso: a pessoa digita o código na tela de planos e ganha o plano por alguns dias. Cupom de desconto: vale na compra pelo site (a Google Play não aceita desconto próprio; no app, use os códigos promocionais do Play Console).",buildCupom);
  section(box,"grupo","Colocar pessoa num grupo seu",null,buildGrupo);
}

async function buildAcesso(body){
  const em=input("dev-email","email","pessoa@exemplo.com"); em.setAttribute("inputmode","email");
  const tp=select("dev-tipo",[["premium",TIPOS.premium],["turma",TIPOS.turma]]);
  const pz=select("dev-prazo",PRAZOS,"365");
  const m=msgEl(), go=el("button","btn primary","Liberar"); go.type="submit";
  const f=el("form","dy-row"); f.append(fld("dev-email","E-mail da pessoa",em),fld("dev-tipo","Acesso",tp),fld("dev-prazo","Prazo",pz),go);
  const list=el("div"); list.style.cssText="display:flex;flex-direction:column;gap:8px";
  body.append(f,m,el("strong",null,"Acessos liberados"),list);
  async function load(){
    list.replaceChildren(el("p","note","Carregando…"));
    let rows; try{ rows=await rpc("admin_list")||[]; }catch(e){ list.replaceChildren(el("p","note",errMsg(e))); return; }
    list.replaceChildren(); if(!rows.length) list.append(el("p","note","Ninguém ainda."));
    rows.forEach(r=>{ const c=card(); const t=el("strong",null,r.email+(r.nickname?" ("+r.nickname+")":"")); t.style.wordBreak="break-all";
      c.append(t,el("p","note",(TIPOS[r.tipo]||r.tipo)+" · "+(r.until?"até "+dia(r.until):"sem prazo")+" · "+(SIT[r.situacao]||r.situacao)));
      const rm=armed("Tirar acesso","Confirmar: tirar o acesso",async()=>{ try{ await rpc("admin_revoke",{p_email:r.email}); say(m,"Acesso de "+r.email+" retirado."+(r.situacao==="pagante"?" O Premium pago continua.":""),true); }catch(e){ say(m,errMsg(e),false); } load(); });
      rm.style.alignSelf="flex-start"; c.append(rm); list.append(c); });
  }
  f.addEventListener("submit",async ev=>{ ev.preventDefault(); const e=em.value.trim(); if(!e) return; go.disabled=true; say(m,"Liberando…");
    try{ const r=await rpc("admin_grant",{p_email:e,p_tipo:tp.value,p_dias:pz.value?+pz.value:null});
      say(m,TIPOS[r.tipo]+" liberado para "+r.email+" ("+dia(r.until)+")."+(r.conta?" Já está valendo: a pessoa só precisa abrir o app de novo.":" Vale assim que a pessoa criar a conta."),true); em.value=""; load(); }
    catch(err){ say(m,errMsg(err),false); } go.disabled=false; });
  load();
}

function quando(d){ if(!d) return "—"; const t=new Date(d), h=(Date.now()-t.getTime())/36e5;
  return h<24?"hoje "+t.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"}):t.toLocaleDateString("pt-BR"); }
function planoDe(r){ if(r.plano) return TIPOS[r.plano]||r.plano; if(r.premium) return "Premium"+(r.premium_until?" até "+dia(r.premium_until):" sem prazo")+(r.premium_source==="cortesia"?" (grátis)":""); return "Free"; }
async function buildQuem(body){
  const onde=select("dev-onde",[["site","Usou pelo site"],["so_site","Só pelo site (nunca pelo app)"],["app","Usou pelo app"],["todos","Todos"]],"site");
  const free=el("input"); free.type="checkbox"; free.id="dev-sofree"; free.checked=true;
  const lf=el("label",null," Só quem está no Free"); lf.prepend(free); lf.style.cssText="display:flex;align-items:center;gap:6px";
  const busca=input("dev-busca","search","e-mail ou nickname");
  const m=msgEl(), info=el("p","note"), list=el("div"); list.style.cssText="display:flex;flex-direction:column;gap:8px";
  const copiar=btn("Copiar os e-mails","btn small",async()=>{ const t=rows.map(r=>r.email).join("\n"); if(!t) return;
    try{ await navigator.clipboard.writeText(t); say(m,rows.length+" e-mails copiados.",true); }catch(e){ say(m,"Não deu para copiar neste aparelho.",false); } });
  copiar.style.alignSelf="flex-start";
  const f=el("div","dy-row"); f.append(fld("dev-onde","Onde",onde),fld("dev-busca","Procurar",busca));
  body.append(f,lf,el("p","note","\"Site\" conta quem criou a conta no site ou abriu o site depois desta versão."),info,copiar,m,list);
  let rows=[], timer=0;
  async function load(){
    list.replaceChildren(el("p","note","Carregando…")); info.textContent="";
    try{ rows=await rpc("admin_users",{p_onde:onde.value,p_so_free:free.checked,p_busca:busca.value.trim()||null})||[]; }
    catch(e){ rows=[]; list.replaceChildren(el("p","note",/admin_users|function/i.test(errMsg(e))?"Falta rodar o arquivo supabase/usuarios.sql no Supabase (SQL Editor).":errMsg(e))); return; }
    info.textContent=rows.length+(rows.length===1?" conta.":" contas.")+(rows.length>=1000?" Mostrando as 1.000 mais recentes.":"");
    list.replaceChildren(); if(!rows.length) list.append(el("p","note","Ninguém com esse filtro."));
    rows.forEach(r=>{ const c=card(); const t=el("strong",null,r.email+(r.nickname?" ("+r.nickname+")":"")); t.style.wordBreak="break-all";
      const ondes=[(r.site_em||r.origem==="web")&&"site",(r.app_em||r.origem==="android")&&"app"].filter(Boolean).join(" e ")||"—";
      c.append(t,el("p","note",planoDe(r)+" · usa: "+ondes+" · último acesso "+quando(r.ultimo_acesso)+" · conta desde "+dia(r.criada_em)));
      if(!r.premium&&!r.plano){ const g=armed("Dar Premium 1 ano","Confirmar: dar Premium",async()=>{
        try{ await rpc("admin_grant",{p_email:r.email,p_tipo:"premium",p_dias:365}); say(m,"Premium liberado para "+r.email+" até "+dia(Date.now()+365*864e5)+".",true); }
        catch(e){ say(m,errMsg(e),false); } load(); }); g.style.alignSelf="flex-start"; c.append(g); }
      list.append(c); });
  }
  onde.addEventListener("change",load); free.addEventListener("change",load);
  busca.addEventListener("input",()=>{ clearTimeout(timer); timer=setTimeout(load,400); });
  load();
}

async function buildPacote(body){
  const all=(window.MJDecks&&MJDecks.list())||[];
  if(!all.length){ body.append(el("p","note","Não achei baralhos neste aparelho.")); return; }
  const groups=[...new Set(all.map(d=>d.group))];
  const gs=select("dev-pgrupo",groups.map(g=>[g,g]));
  const box=el("div"); box.style.cssText="display:flex;flex-direction:column;gap:4px;max-height:260px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:8px";
  const chosen=new Set(); const total=el("p","note");
  function upd(){ const ds=all.filter(d=>chosen.has(d.id)); total.textContent=ds.length?ds.length+(ds.length===1?" baralho marcado, ":" baralhos marcados, ")+ds.reduce((a,d)=>a+d.n,0)+" cartas.":"Nenhum baralho marcado."; }
  function fill(){ box.replaceChildren();
    const ds=all.filter(d=>d.group===gs.value);
    const allB=btn("Marcar todos deste grupo","btn small",()=>{ ds.forEach(d=>chosen.add(d.id)); fill(); }); allB.style.alignSelf="flex-start"; box.append(allB);
    ds.forEach(d=>{ const l=el("label"); l.style.cssText="display:flex;gap:8px;align-items:flex-start;font-size:.9rem";
      const c=el("input"); c.type="checkbox"; c.checked=chosen.has(d.id); c.addEventListener("change",()=>{ c.checked?chosen.add(d.id):chosen.delete(d.id); upd(); });
      l.append(c,el("span",null,d.name+" ("+d.n+")"+(d.own?"":" · de fábrica"))); box.append(l); });
    upd(); }
  gs.addEventListener("change",fill);
  const title=input("dev-ptitulo","text","Ex.: Pacote Direito Constitucional"); title.maxLength=80;
  const emails=el("textarea"); emails.id="dev-pemails"; emails.rows=3; emails.placeholder="um ou mais e-mails, separados por vírgula ou um por linha";
  emails.style.cssText="font:inherit;padding:8px 10px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--fg);resize:vertical";
  const m=msgEl(), go=btn("Mandar o pacote","btn primary",send); go.style.alignSelf="flex-start";
  const list=el("div"); list.style.cssText="display:flex;flex-direction:column;gap:8px";
  body.append(fld("dev-pgrupo","Grupo de baralhos",gs),box,total,fld("dev-ptitulo","Nome do pacote",title),fld("dev-pemails","Para quem",emails),go,m,el("strong",null,"Pacotes enviados"),list);
  fill();
  async function send(){
    const ds=all.filter(d=>chosen.has(d.id)).map(d=>MJDecks.get(d.id)).filter(Boolean);
    if(!ds.length){ say(m,MSG.sem_baralho,false); return; }
    const t=title.value.trim()||(ds.length===1?ds[0].name:gs.value);
    if(!emails.value.trim()){ say(m,"Digite pelo menos um e-mail.",false); return; }
    go.disabled=true; say(m,"Mandando…");
    try{ const r=await rpc("admin_gift_decks",{p_emails:emails.value,p_title:t,p_decks:ds});
      say(m,"Pacote “"+t+"” mandado para "+r.enviados+(r.enviados===1?" pessoa.":" pessoas.")+(r.invalidos&&r.invalidos.length?" E-mails ignorados (inválidos): "+r.invalidos.join(", ")+".":""),true);
      emails.value=""; chosen.clear(); fill(); load(); }
    catch(e){ say(m,errMsg(e),false); }
    go.disabled=false;
  }
  async function load(){
    list.replaceChildren(el("p","note","Carregando…"));
    let rows; try{ rows=await rpc("admin_gift_list")||[]; }catch(e){ list.replaceChildren(el("p","note",errMsg(e))); return; }
    list.replaceChildren(); if(!rows.length) list.append(el("p","note","Nenhum pacote ainda."));
    rows.forEach(r=>{ const c=card(); const t=el("strong",null,r.title+" → "+r.email); t.style.wordBreak="break-all";
      c.append(t,el("p","note",r.baralhos+(r.baralhos===1?" baralho, ":" baralhos, ")+r.cartas+" cartas · mandado em "+dia(r.created_at)+" · "+(r.claimed_at?"recebido em "+dia(r.claimed_at):r.conta?"ainda não abriu o app":"a pessoa ainda não tem conta")));
      if(!r.claimed_at){ const x=armed("Cancelar","Confirmar: cancelar",async()=>{ try{ await rpc("admin_gift_cancel",{p_id:r.id}); }catch(e){ say(m,errMsg(e),false); } load(); }); x.style.alignSelf="flex-start"; c.append(x); }
      list.append(c); });
  }
  load();
}

async function buildCupom(body){
  const code=input("dev-ccode","text","EX.: AMIGO30"); code.maxLength=30; code.style.textTransform="uppercase";
  const tipo=select("dev-ctipo",[["acesso","Acesso grátis"],["desconto","Desconto no site"]]);
  const plano=select("dev-cplano",[["premium","Premium"],["turma",DOC.nome]]);
  const planoD=select("dev-cplanod",[["","Qualquer plano"],["premium","Só Premium"],["turma","Só "+DOC.nome]]);
  const dias=select("dev-cdias",[["7","7 dias"],["15","15 dias"],["30","30 dias"],["60","60 dias"],["90","90 dias"],["180","6 meses"],["365","1 ano"]],"30");
  const pct=input("dev-cpct","number","10"); pct.min="1"; pct.max="100";
  const max=input("dev-cmax","number","sem limite"); max.min="1";
  const ate=input("dev-cate","date");
  const nota=input("dev-cnota","text","para quem é (só você vê)"); nota.maxLength=120;
  const fA=fld("dev-cplano","Plano",plano), fA2=fld("dev-cdias","Quanto tempo",dias), fD=fld("dev-cpct","Desconto (%)",pct), fD2=fld("dev-cplanod","Vale para",planoD);
  function sync(){ const a=tipo.value==="acesso"; fA.hidden=fA2.hidden=!a; fD.hidden=fD2.hidden=a; }
  tipo.addEventListener("change",sync);
  const r1=el("div","dy-row"); r1.append(fld("dev-ccode","Código",code),fld("dev-ctipo","Tipo",tipo));
  const r2=el("div","dy-row"); r2.append(fA,fA2,fD,fD2);
  const r3=el("div","dy-row"); r3.append(fld("dev-cmax","Quantas pessoas podem usar",max),fld("dev-cate","Vale até (opcional)",ate));
  const m=msgEl(), go=btn("Criar cupom","btn primary",save); go.style.alignSelf="flex-start";
  const list=el("div"); list.style.cssText="display:flex;flex-direction:column;gap:8px";
  body.append(r1,r2,r3,fld("dev-cnota","Anotação",nota),go,m,el("strong",null,"Seus cupons"),list);
  sync();
  async function save(){
    const c=code.value.trim().toUpperCase(); if(!/^[A-Z0-9_-]{3,30}$/.test(c)){ say(m,MSG.codigo_invalido,false); return; }
    const a=tipo.value==="acesso";
    if(!a&&!(+pct.value>=1&&+pct.value<=100)){ say(m,"O desconto vai de 1% a 100%.",false); return; }
    go.disabled=true; say(m,"Salvando…");
    try{ await rpc("admin_coupon_save",{p_code:c,p_tipo:tipo.value,p_plano:a?plano.value:(planoD.value||null),p_dias:a?+dias.value:null,p_percent:a?null:Math.round(+pct.value),
        p_max_usos:max.value?Math.max(1,Math.round(+max.value)):null,p_valid_until:ate.value?new Date(ate.value+"T23:59:59-03:00").toISOString():null,p_nota:nota.value.trim()||null});
      say(m,"Cupom "+c+" criado. Passe o código para as pessoas: elas digitam em Conta > Conhecer os planos > Tenho um cupom.",true);
      code.value=""; nota.value=""; load(); }
    catch(e){ say(m,errMsg(e),false); }
    go.disabled=false;
  }
  async function load(){
    list.replaceChildren(el("p","note","Carregando…"));
    let rows; try{ rows=await rpc("admin_coupon_list")||[]; }catch(e){ list.replaceChildren(el("p","note",errMsg(e))); return; }
    list.replaceChildren(); if(!rows.length) list.append(el("p","note","Nenhum cupom ainda."));
    rows.forEach(k=>{ const c=card();
      const t=el("strong",null,k.code+(k.ativo?"":" (desligado)"));
      const what=k.tipo==="acesso"?(PLANO_CUPOM[k.plano]||k.plano)+" grátis por "+k.dias+" dias":k.percent+"% de desconto no site"+(k.plano?" ("+(PLANO_CUPOM[k.plano]||k.plano)+")":"");
      c.append(t,el("p","note",what+" · usado "+k.usos+(k.max_usos?" de "+k.max_usos:"")+(k.usos===1&&!k.max_usos?" vez":" vezes")+(k.valid_until?" · até "+dia(k.valid_until):"")+(k.nota?" · "+k.nota:"")));
      const row=el("div","dy-row");
      row.append(btn("Copiar código","btn small",()=>{ try{ if(window.MJAndroid&&MJAndroid.copyText){ MJAndroid.copyText(k.code); toast("Código copiado."); return; } navigator.clipboard.writeText(k.code).then(()=>toast("Código copiado.")); }catch(e){} }),
        btn(k.ativo?"Desligar":"Ligar de novo","btn small",async()=>{ try{ await rpc("admin_coupon_active",{p_code:k.code,p_ativo:!k.ativo}); }catch(e){ say(m,errMsg(e),false); } load(); }));
      c.append(row); list.append(c); });
  }
  load();
}

async function buildGrupo(body){
  let gs=[]; try{ gs=(await rpc("my_groups")||[]).filter(g=>g.owner); }catch(e){}
  if(!gs.length){ body.append(el("p","note","Crie um grupo na aba Ranking primeiro. Depois volte aqui para colocar as pessoas pelo e-mail.")); return; }
  const gsel=select("dev-grupo",gs.map(g=>[g.id,g.name+" ("+g.members+"/"+g.max_members+")"]));
  const ge=input("dev-gemail","email","pessoa@exemplo.com"); ge.setAttribute("inputmode","email");
  const m=msgEl(), gb=el("button","btn primary","Colocar no grupo"); gb.type="submit";
  const f=el("form","dy-row"); f.append(fld("dev-grupo","Grupo",gsel),fld("dev-gemail","E-mail da conta da pessoa",ge),gb);
  body.append(f,el("p","note","A pessoa precisa já ter conta. Ela aparece no ranking do grupo depois de escolher um nickname."),m);
  f.addEventListener("submit",async ev=>{ ev.preventDefault(); const e=ge.value.trim(); if(!e) return; gb.disabled=true; say(m,"Colocando…");
    try{ const r=await rpc("admin_add_to_group",{p_group:gsel.value,p_email:e});
      say(m,r.ja?"Essa pessoa já está no grupo.":"Pronto: "+(r.nickname||e)+" entrou no grupo."+(r.nickname?"":" Ela aparece no ranking quando escolher um nickname."),true); ge.value=""; }
    catch(err){ say(m,errMsg(err),false); } gb.disabled=false; });
}

window.MJAdmin={mount,check,started,renderTab,receiveGifts,open:openTab};
})();
