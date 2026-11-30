/* Mahjuris · limites da versão Free e convite para o Premium.
   Os números ficam em config.js (MJ_CONFIG.free) para dar para ajustar sem mexer no jogo. */
(function(){
"use strict";
const CFG=window.MJ_CONFIG||{}, F=Object.assign({jogadasPorDia:5,baralhosProprios:2,cartasPorBaralho:100},CFG.free||{});
const PRICE=CFG.premiumPreco||"";
const KEY="mahjuris.plan.v1"; // contador de jogadas do dia (sincroniza com a conta)
const IS_ANDROID=!!window.MJAndroid;
let PLAY_INFO=null; // preenchido por window.mjPlayTokenReady quando a Play confirma uma assinatura ativa
function playToken(){ if(PLAY_INFO&&PLAY_INFO.purchaseToken) return PLAY_INFO.purchaseToken; try{ return (window.MJAndroid&&MJAndroid.playPremiumToken&&String(MJAndroid.playPremiumToken()||""))||""; }catch(e){ return ""; } }
function playProduct(){ if(PLAY_INFO&&PLAY_INFO.productId) return PLAY_INFO.productId; try{ const j=window.MJAndroid&&MJAndroid.playPremium&&String(MJAndroid.playPremium()||""); return (j&&JSON.parse(j).productId)||"premium"; }catch(e){ return "premium"; } }
/* conta sem nenhum plano pago ou liberado (ignora limitesAtivos: serve para o convite no fim da partida) */
function freeAccount(){ if(window.MJSync&&MJSync.isPremium&&MJSync.isPremium()) return false; return !playToken(); }
/* compra de um plano pela Play: "premium", "premium_plus" ou "turma" */
function buyPlan(productId){
  if(!IS_ANDROID) return false;
  const id=window.MJSync&&MJSync.user&&MJSync.user.id||"";
  try{ if(window.MJAndroid.buyPlan){ window.MJAndroid.buyPlan(productId||"premium",id); return true; }
    if((productId||"premium")==="premium"&&window.MJAndroid.buyPremium){ id?window.MJAndroid.buyPremium(id):window.MJAndroid.buyPremium(); return true; } }catch(e){}
  return false;
}
function planPrice(productId){ try{ return (window.MJAndroid&&MJAndroid.planPrice&&String(MJAndroid.planPrice(productId)||""))||""; }catch(e){ return ""; } }
function premium(){
  if(CFG.limitesAtivos===false) return true; /* sem limites enquanto não há compra no app */
  if(window.MJSync&&MJSync.isPremium&&MJSync.isPremium()) return true;
  return !!playToken(); /* reserva: a Play diz que a assinatura está ativa neste aparelho */
}
function today(){ const d=new Date(); return d.getFullYear()+"-"+(d.getMonth()+1)+"-"+d.getDate(); }
function read(){ try{const v=JSON.parse(localStorage.getItem(KEY)||"null"); if(v&&v.day===today()) return v}catch(e){} return {day:today(),plays:0}; }
function write(v){ try{localStorage.setItem(KEY,JSON.stringify(v))}catch(e){} }
function ownDecks(){ try{const v=JSON.parse(localStorage.getItem("mahjuris.decks.v1")||"[]"); return Array.isArray(v)?v.filter(x=>x&&!x.gift):[]}catch(e){return []} } // presentes não contam no limite do Free
let freeIds=null;
function freeBuiltin(){ // amostra grátis: o 1º assunto de cada matéria
  if(freeIds) return freeIds; freeIds=new Set(); const seen=new Set();
  (window.MJ_FREE_IDS||[]).forEach(id=>freeIds.add(id));
  (window.MJ_BUILTIN||[]).forEach(d=>{ const g=d.group||""; if(!seen.has(g)){ seen.add(g); freeIds.add(d.id); } });
  return freeIds;
}
function baseId(d){ return d&&(d.statId||d.id); }
function deckOk(d){
  if(premium()||!d) return true;
  const id=baseId(d);
  if(id==="exemplo-direito") return true;
  if((window.MJ_BUILTIN||[]).some(x=>x.id===id)) return freeBuiltin().has(id);
  const own=ownDecks(), i=own.findIndex(x=>x.id===id);
  return i<0||i<F.baralhosProprios;
}
function left(){ return Math.max(0,F.jogadasPorDia-read().plays); }
function allowPlay(d){
  if(premium()) return true;
  if(!deckOk(d)){ upsell("deck"); return false; }
  const v=read(); if(v.plays>=F.jogadasPorDia){ upsell("plays"); return false; }
  v.plays++; write(v); return true;
}
function canAddDecks(n){ return premium()||ownDecks().length+(n||1)<=F.baralhosProprios; }
function maxCards(){ return premium()?Infinity:F.cartasPorBaralho; }
function el(tag,cls,text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
function upsell(reason){
  const old=document.getElementById("mj-up"); if(old) old.remove();
  const G={turma:Object.assign({nome:"Premium Docente",preco:"R$ 99,90 por ano",grupos:20,pessoas:40},(CFG.planosGrupo||{}).turma||{})};
  const o=el("div"); o.id="mj-up"; o.style.cssText="position:fixed;inset:0;z-index:96;background:rgba(10,20,24,.55);display:flex;align-items:center;justify-content:center;padding:16px";
  const b=el("div","box"); b.setAttribute("role","dialog"); b.setAttribute("aria-modal","true"); b.setAttribute("aria-labelledby","mj-up-t");
  b.style.cssText="background:var(--panel,#f6f9f8);color:var(--fg,#15242a);border:1px solid var(--line,#c3cfcf);border-radius:16px;padding:20px;max-width:460px;width:100%;max-height:calc(100vh - 32px);overflow:auto;display:flex;flex-direction:column;gap:12px;font-family:var(--f-body,system-ui)";
  const why={plays:"Você usou as "+F.jogadasPorDia+" jogadas grátis de hoje. Amanhã tem mais, ou libere tudo agora.",
    deck:"Este baralho pronto não está liberado na versão Free. Com o Premium, você cria e importa quantos baralhos quiser.",
    own:"Na versão Free dá para ter até "+F.baralhosProprios+" baralhos seus, com até "+F.cartasPorBaralho+" cartas cada.",
    cards:"Na versão Free cada baralho seu pode ter até "+F.cartasPorBaralho+" cartas."}[reason]||"Escolha o plano que combina com o seu estudo. Todos valem por 1 ano, no app e no site, com a mesma conta.";
  const t=el("h2",null,"Planos do Mahjuris"); t.id="mj-up-t"; t.style.cssText="margin:0;font-family:var(--f-display,system-ui);font-size:1.35rem";
  b.append(t,el("p",null,why));
  const note=el("p",null,""); note.style.cssText="margin:0;font-size:.86rem;color:var(--muted,#56696e)"; note.setAttribute("aria-live","polite");
  const btnCss=(pri)=>"font:600 1rem var(--f-body,system-ui);border-radius:8px;padding:11px 14px;cursor:pointer;border:1px solid var(--ink,#1d4f7a);"+(pri?"background:var(--ink,#1d4f7a);color:var(--panel,#fff)":"background:var(--panel,#f6f9f8);color:var(--ink,#1d4f7a)");
  const premiumItens=["Crie quantos baralhos quiser, com quantas cartas quiser","Importe as suas questões de planilhas do Excel, CSV e do Anki (.apkg)","Jogadas ilimitadas em todos os modos, inclusive o avançado","Revisão espaçada: as cartas que você errou voltam no dia certo","Estatísticas por matéria e por artigo, e diário com o seu tempo de estudo","Ranking com nickname e grupos de estudo pelo código de convite","Mesma conta no app e no site, com tudo sincronizado e funcionando sem internet"];
  const planos=[
    {id:"premium",nome:"Premium",preco:PRICE||"R$ 19,90 por ano",para:"Para quem estuda para concurso e quer montar o próprio material.",itens:premiumItens},
    {id:"turma",nome:G.turma.nome,preco:G.turma.preco,para:"Para professores, mentores e cursinhos.",itens:["Tudo do Premium","Crie até "+G.turma.grupos+" grupos (turmas) de até "+G.turma.pessoas+" alunos cada","Ranking de cada turma, por pontos ou por tempo de estudo","Convite por código, e você decide quem fica no grupo","Acompanhe quem está estudando de verdade, todos os dias"]}];
  let first=null;
  planos.forEach((pl,i)=>{
    const c=el("div"); c.style.cssText="border:1px solid "+(i===0?"var(--ink,#1d4f7a)":"var(--line,#c3cfcf)")+";border-radius:12px;padding:14px;display:flex;flex-direction:column;gap:8px";
    const hd=el("div"); hd.style.cssText="display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap";
    const nm=el("strong",null,pl.nome); nm.style.fontSize="1.1rem";
    let price=pl.preco; if(IS_ANDROID){ const pp=planPrice(pl.id)||(pl.id==="premium"&&window.MJAndroid.premiumPrice&&String(window.MJAndroid.premiumPrice()||""))||""; if(pp) price=pp+" por ano"; }
    const pr=el("span",null,price); pr.style.cssText="font-weight:600;color:var(--ink,#1d4f7a)";
    hd.append(nm,pr);
    const pa=el("p",null,pl.para); pa.style.cssText="margin:0;font-size:.88rem;color:var(--muted,#56696e)";
    const ul=el("ul"); ul.style.cssText="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:3px;font-size:.92rem";
    pl.itens.forEach(x=>ul.append(el("li",null,x)));
    const buy=el("button",null,"Assinar o "+pl.nome); buy.type="button"; buy.style.cssText=btnCss(i===0);
    buy.addEventListener("click",()=>{
      if(IS_ANDROID){ if(buyPlan(pl.id)) o.remove(); else note.textContent="A compra deste plano chega na próxima atualização do app."; }
      else location.href="premium.html"+(pl.id==="premium"?"":"?plano="+pl.id); // site: premium.html cuida do pagamento
    });
    c.append(hd,pa,ul,buy); b.append(c); if(!first) first=buy;
  });
  const close=el("button",null,reason==="plays"?"Agora não":"Voltar"); close.type="button";
  close.style.cssText="font:600 .95rem var(--f-body,system-ui);border-radius:8px;padding:10px 14px;cursor:pointer;border:1px solid var(--line,#c3cfcf);background:var(--panel,#f6f9f8);color:var(--fg,#15242a)";
  close.addEventListener("click",()=>o.remove());
  o.addEventListener("click",e=>{ if(e.target===o) o.remove(); });
  // cupom (de acesso ou de desconto)
  const cw=el("details"); const cs=el("summary",null,"Tenho um cupom"); cs.style.cssText="cursor:pointer;font-weight:600;color:var(--ink,#1d4f7a)";
  const cf=el("form"); cf.style.cssText="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap";
  const ci=el("input"); ci.id="mj-cupom"; ci.type="text"; ci.maxLength=30; ci.autocomplete="off"; ci.placeholder="Código do cupom"; ci.setAttribute("aria-label","Código do cupom");
  ci.style.cssText="flex:1;min-width:140px;font:inherit;text-transform:uppercase;padding:10px 12px;border-radius:8px;border:1px solid var(--line,#c3cfcf);background:var(--bg,#fff);color:var(--fg,#15242a)";
  const cb=el("button",null,"Usar"); cb.type="submit"; cb.style.cssText=btnCss(false);
  const cm=el("p",null,""); cm.style.cssText="margin:6px 0 0;font-size:.88rem"; cm.setAttribute("aria-live","polite");
  cf.append(ci,cb); cw.append(cs,cf,cm);
  cf.addEventListener("submit",async ev=>{ ev.preventDefault(); const code=ci.value.trim().toUpperCase(); if(!code) return;
    const cl=window.MJSync&&MJSync.client; if(!cl||!MJSync.user||!MJSync.user.id){ cm.textContent="Entre na sua conta para usar um cupom."; return; }
    cb.disabled=true; cm.style.color=""; cm.textContent="Conferindo…";
    try{ const {data,error}=await cl.rpc("redeem_coupon",{p_code:code}); if(error) throw error;
      if(data.tipo==="acesso"){ cm.style.color="var(--ok,#2c7a4d)"; cm.textContent="Cupom aplicado: "+(data.plano==="turma"?G.turma.nome:"Premium")+" liberado por "+data.dias+" dias. Abrindo de novo…";
        try{ await MJSync.loadProfile(); }catch(e){} setTimeout(()=>location.reload(),1800); return; }
      cm.style.color="";
      cm.textContent=IS_ANDROID?"Este é um cupom de "+data.percent+"% de desconto. Ele não vale para compras pela Google Play.":"Cupom de "+data.percent+"% de desconto. Abrindo a compra…";
      if(!IS_ANDROID) setTimeout(()=>{ location.href="premium.html?"+(data.plano?"plano="+data.plano+"&":"")+"cupom="+encodeURIComponent(data.code); },1200);
    }catch(e){ const m=(e&&e.message)||""; cm.style.color="var(--err,#b3261e)";
      cm.textContent=/cupom_ja_usado/.test(m)?"Você já usou este cupom.":/cupom_vencido/.test(m)?"Este cupom já venceu.":/cupom_esgotado/.test(m)?"Este cupom já foi usado o máximo de vezes.":
        /conta_mestra/.test(m)?"A conta mestra já tem tudo liberado.":/cupom_invalido/.test(m)?"Não achei esse cupom. Confira as letras e números.":/Failed to fetch|network/i.test(m)?"Sem conexão com a internet agora.":"Não deu certo: "+m; }
    cb.disabled=false; });
  const loja=el("p",null,"Os baralhos prontos de legislação serão vendidos à parte, na loja do Mahjuris."); loja.style.cssText="margin:0;font-size:.86rem;color:var(--muted,#56696e)";
  b.append(loja,cw,note,close); o.append(b); document.body.append(o); first&&first.focus();
}
/* o app Android avisa aqui quando a compra pela Play terminar */
/* confere a compra da Play no servidor e grava o Premium na conta (vale também no site) */
async function verifyPlay(token,productId){
  const cl=window.MJSync&&MJSync.client; if(!cl||!token||!MJSync.user||!MJSync.user.email) return false;
  try{ const {data,error}=await cl.functions.invoke("play-verify",{body:{purchaseToken:token,productId:productId||playProduct()}}); if(error) return false; await MJSync.loadProfile(); return !!(data&&data.premium); }catch(e){ return false; }
}
/* o app Android chama isto quando a compra pela Play termina */
window.mjPremiumChanged=async function(info){ const t=(info&&info.purchaseToken)||playToken(); if(t) await verifyPlay(t,(info&&info.productId)||playProduct()); else if(window.MJSync&&MJSync.loadProfile) await MJSync.loadProfile(); location.reload(); };
/* ao abrir: se a Play tem assinatura ativa e a conta ainda não sabe, confere (uma vez por dia) */
function dailyCheck(){ const t=playToken(); if(!t||!window.MJSync||!MJSync.user||(MJSync.isPremium&&MJSync.isPremium())) return;
  const k="mjsync.playcheck", d=new Date().toDateString(); try{ if(localStorage.getItem(k)===d) return; localStorage.setItem(k,d); }catch(e){}
  verifyPlay(t); }
/* o app avisa (sem recarregar) quando a Play confirma uma assinatura ativa, alguns segundos depois de abrir */
window.mjPlayTokenReady=function(info){ if(info&&info.purchaseToken){ PLAY_INFO=info; dailyCheck(); } };
setTimeout(dailyCheck,8000); setTimeout(dailyCheck,30000);
/* convite para o Premium no fim da partida (só para contas Free). Devolve um elemento para pôr no diálogo, ou null. */
function promoEl(){
  if(CFG.conviteFimPartida===false||!freeAccount()) return null;
  const w=el("div"); w.className="mj-promo";
  w.style.cssText="border:1px solid var(--ink,#1d4f7a);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;background:color-mix(in srgb,var(--ink,#1d4f7a) 7%,transparent)";
  const t=el("strong",null,"Estude sem limites com o Premium");
  let price=PRICE; if(IS_ANDROID){ price=planPrice("premium")||(window.MJAndroid.premiumPrice&&String(window.MJAndroid.premiumPrice()||""))||""; if(price&&!/ano/.test(price)) price+=" por ano"; }
  const p=el("p",null,"Baralhos e cartas sem limite, jogadas ilimitadas, revisão das cartas que você errou e estatísticas, no app e no site."+(price?" "+price+".":""));
  p.style.cssText="margin:0;font-size:.9rem";
  const b=el("button","btn primary","Ver os planos"); b.type="button";
  b.addEventListener("click",()=>upsell("planos"));
  const r=el("div"); r.style.cssText="display:flex;gap:8px;flex-wrap:wrap;align-items:center";
  const n=el("button","btn","Agora não"); n.type="button"; n.addEventListener("click",()=>w.remove());
  r.append(b,n); w.append(t,p,r); return w;
}
window.MJPlan={deckOk,allowPlay,canAddDecks,maxCards,upsell,left,premium,limits:F,buyPlan,planPrice,freeAccount,promoEl};
})();
