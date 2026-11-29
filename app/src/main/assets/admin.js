/* Mahjuris · painel da conta mestra: liberar acesso grátis (Premium, Premium Plus, Plano Turma),
   tirar a liberação e colocar pessoas direto num grupo seu.
   Aparece só na Conta de quem tem admin = true no servidor. Quem decide é o servidor
   (supabase/conta-mestra.sql): este arquivo só mostra os botões. */
(function(){
"use strict";
const TIPOS={premium:"Premium",plus:"Premium Plus",turma:"Plano Turma"};
const PRAZOS=[["30","30 dias"],["90","90 dias"],["180","6 meses"],["365","1 ano"],["","Sem prazo"]];
const SIT={ativa:"ativa",aguardando:"esperando a pessoa criar a conta",vencida:"vencida",pagante:"já paga o Premium"};
const MSG={so_admin:"Só a conta mestra pode fazer isso.",email_invalido:"Confira o e-mail.",tipo_invalido:"Escolha o tipo de acesso.",prazo_invalido:"Escolha o prazo.",
  conta_mestra:"Essa já é uma conta mestra.",sem_liberacao:"Esse e-mail não tem liberação.",sem_conta:"Não existe conta com esse e-mail. Peça para a pessoa criar a conta no app ou no site primeiro.",
  so_o_dono:"Esse grupo não é seu.",grupo_cheio:"Esse grupo já está cheio."};
const OKKEY="mjadmin.ok"; // fora do prefixo mahjuris.: não sincroniza
const cl=()=>window.MJSync&&MJSync.client;
const usr=()=>window.MJSync&&MJSync.user;
function el(tag,cls,text){ const e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
function btn(label,cls,fn){ const b=el("button",cls,label); b.type="button"; b.addEventListener("click",fn); return b; }
function errMsg(e){ const m=(e&&(e.message||e.details||e.hint))||String(e||"");
  for(const k of Object.keys(MSG)) if(m.indexOf(k)>=0) return MSG[k];
  if(/Could not find the function|PGRST202|does not exist/i.test(m)) return "A conta mestra ainda não foi ativada no servidor.";
  if(/Failed to fetch|NetworkError|network|timeout/i.test(m)) return "Sem conexão com a internet agora.";
  return "Não deu certo: "+m; }
async function rpc(name,args){ const r=await Promise.race([cl().rpc(name,args||{}),new Promise((_,x)=>setTimeout(()=>x(new Error("timeout")),20000))]); if(r.error) throw r.error; return r.data; }
function okKey(){ const u=usr(); return u&&u.id?OKKEY+"."+u.id:null; }
function cached(){ const k=okKey(); try{ return !!k&&localStorage.getItem(k)==="1"; }catch(e){ return false; } }
async function check(){
  const k=okKey(); if(!k||!cl()) return false;
  try{ const a=!!(await rpc("is_admin")); try{ a?localStorage.setItem(k,"1"):localStorage.removeItem(k); }catch(e){} return a; }
  catch(e){ return cached(); }
}
function dia(d){ return d?new Date(d).toLocaleDateString("pt-BR"):"sem prazo"; }

/* botão na tela da Conta (chamado por sync.js) */
function mount(box,closeAcc){
  const slot=el("div"); slot.style.cssText="display:flex;flex-direction:column;gap:8px";
  const before=[...box.children].find(c=>c.tagName==="BUTTON"&&/Sair da conta/.test(c.textContent));
  before?box.insertBefore(slot,before):box.appendChild(slot);
  const add=()=>{ if(slot.childElementCount) return;
    slot.append(el("p","mjs-n","Esta é a conta mestra: Premium e grupos sem prazo."),
      btn("Liberar acesso grátis","mjs-b",()=>{ closeAcc&&closeAcc(); open(); })); };
  if(cached()) add();
  check().then(a=>{ if(a) add(); else slot.replaceChildren(); });
}

/* painel */
let busy=false;
async function open(){
  const old=document.getElementById("mj-adm"); if(old) old.remove();
  const box=el("div","box"); box.setAttribute("role","dialog"); box.setAttribute("aria-modal","true"); box.setAttribute("aria-labelledby","mja-t");
  box.style.maxWidth="520px"; box.style.maxHeight="calc(100vh - 32px)"; box.style.overflow="auto";
  const o=el("div"); o.id="mj-acc"; o.dataset.adm="1"; o.append(box);
  o.addEventListener("click",e=>{ if(e.target===o) o.remove(); });
  const prev=document.getElementById("mj-acc"); if(prev) prev.remove();
  document.body.appendChild(o);
  await render(box,o);
}
async function render(box,o){
  box.replaceChildren();
  const t=el("h2",null,"Conta mestra"); t.id="mja-t"; box.append(t);
  box.append(el("p","mjs-n","Libere o acesso de graça para quem você quiser, pelo e-mail. Se a pessoa ainda não tem conta, vale assim que ela criar a conta com esse e-mail, no app ou no site."));
  const msg=el("p","mjs-m"); msg.setAttribute("aria-live","polite");

  // formulário de liberação
  const f=el("form"); f.style.cssText="display:flex;flex-direction:column;gap:10px";
  const em=el("input"); em.type="email"; em.id="mja-email"; em.required=true; em.autocomplete="off"; em.setAttribute("inputmode","email"); em.placeholder="pessoa@exemplo.com";
  const tp=el("select"); tp.id="mja-tipo"; Object.entries(TIPOS).forEach(([v,n])=>{ const op=el("option",null,n); op.value=v; tp.append(op); });
  const pz=el("select"); pz.id="mja-prazo"; PRAZOS.forEach(([v,n])=>{ const op=el("option",null,n); op.value=v; pz.append(op); }); pz.value="365";
  [tp,pz].forEach(s=>s.style.cssText="font:inherit;padding:10px 12px;border-radius:8px;border:1px solid var(--line,#c3cfcf);background:var(--bg,#fff);color:var(--fg,#15242a)");
  const fld=(id,label,inp)=>{ const d=el("div","mjs-f"); const l=el("label",null,label); l.htmlFor=id; d.append(l,inp); return d; };
  const row=el("div"); row.style.cssText="display:grid;grid-template-columns:1fr 1fr;gap:10px";
  row.append(fld("mja-tipo","Acesso",tp),fld("mja-prazo","Prazo",pz));
  const go=el("button","mjs-b pri","Liberar"); go.type="submit";
  f.append(fld("mja-email","E-mail da pessoa",em),row,el("p","mjs-n","Premium Plus também cria até 5 grupos de até 10 pessoas. Plano Turma cria até 20 grupos de até 40."),go,msg);
  f.addEventListener("submit",async ev=>{ ev.preventDefault(); if(busy) return;
    const e=em.value.trim(); if(!e) return;
    busy=true; go.disabled=true; msg.className="mjs-m"; msg.textContent="Liberando…";
    try{ const r=await rpc("admin_grant",{p_email:e,p_tipo:tp.value,p_dias:pz.value?+pz.value:null});
      busy=false; await render(box,o);
      const m=box.querySelector(".mjs-m"); m.className="mjs-m ok";
      m.textContent=TIPOS[r.tipo]+" liberado para "+r.email+" ("+dia(r.until)+")."+(r.conta?" Já está valendo: a pessoa só precisa abrir o app de novo.":" Vale assim que a pessoa criar a conta.");
    }catch(err){ msg.className="mjs-m err"; msg.textContent=errMsg(err); }
    busy=false; go.disabled=false;
  });
  box.append(f);

  // lista
  box.append(el("h3",null,"Acessos liberados"));
  const list=el("div"); list.style.cssText="display:flex;flex-direction:column;gap:8px"; box.append(list);
  let rows=null;
  try{ rows=await rpc("admin_list")||[]; }catch(e){ list.append(el("p","mjs-m err",errMsg(e))); }
  if(rows&&!rows.length) list.append(el("p","mjs-n","Ninguém ainda."));
  (rows||[]).forEach(r=>{
    const it=el("div"); it.style.cssText="border:1px solid var(--line,#c3cfcf);border-radius:10px;padding:10px;display:flex;flex-direction:column;gap:6px";
    const a=el("p","mjs-m",r.email+(r.nickname?" ("+r.nickname+")":"")); a.style.wordBreak="break-all";
    it.append(a,el("p","mjs-n",TIPOS[r.tipo]+" · "+(r.until?"até "+dia(r.until):"sem prazo")+" · "+(SIT[r.situacao]||r.situacao)));
    const rm=btn("Tirar acesso","mjs-b dan",async()=>{
      if(rm.dataset.arm!=="1"){ rm.dataset.arm="1"; rm.textContent="Confirmar: tirar o acesso de "+r.email; setTimeout(()=>{ if(rm.isConnected){ rm.dataset.arm=""; rm.textContent="Tirar acesso"; } },5000); return; }
      rm.disabled=true;
      try{ await rpc("admin_revoke",{p_email:r.email}); await render(box,o); const m=box.querySelector(".mjs-m"); m.className="mjs-m ok"; m.textContent="Acesso de "+r.email+" retirado."+(r.situacao==="pagante"?" O Premium pago continua.":""); }
      catch(e){ rm.disabled=false; rm.textContent=errMsg(e); }
    });
    rm.style.alignSelf="flex-start"; it.append(rm); list.append(it);
  });

  // colocar pessoa num grupo
  let gs=[]; try{ gs=(await rpc("my_groups")||[]).filter(g=>g.owner); }catch(e){}
  box.append(el("h3",null,"Colocar pessoa num grupo seu"));
  if(!gs.length) box.append(el("p","mjs-n","Crie um grupo na aba do Ranking primeiro. Depois volte aqui para colocar as pessoas pelo e-mail."));
  else {
    const gf=el("form"); gf.style.cssText="display:flex;flex-direction:column;gap:10px";
    const gsel=el("select"); gsel.id="mja-grupo"; gsel.style.cssText=tp.style.cssText;
    gs.forEach(g=>{ const op=el("option",null,g.name+" ("+g.members+"/"+g.max_members+")"); op.value=g.id; gsel.append(op); });
    const ge=el("input"); ge.type="email"; ge.id="mja-gemail"; ge.required=true; ge.autocomplete="off"; ge.setAttribute("inputmode","email"); ge.placeholder="pessoa@exemplo.com";
    const gm=el("p","mjs-m"); gm.setAttribute("aria-live","polite");
    const gb=el("button","mjs-b","Colocar no grupo"); gb.type="submit";
    gf.append(fld("mja-grupo","Grupo",gsel),fld("mja-gemail","E-mail da conta da pessoa",ge),el("p","mjs-n","A pessoa precisa já ter conta. Ela aparece no ranking do grupo depois de escolher um nickname."),gb,gm);
    gf.addEventListener("submit",async ev=>{ ev.preventDefault(); const e=ge.value.trim(); if(!e) return; gb.disabled=true; gm.className="mjs-m"; gm.textContent="Colocando…";
      try{ const r=await rpc("admin_add_to_group",{p_group:gsel.value,p_email:e}); gm.className="mjs-m ok";
        gm.textContent=r.ja?"Essa pessoa já está no grupo.":"Pronto: "+(r.nickname||e)+" entrou no grupo."+(r.nickname?"":" Ela aparece no ranking quando escolher um nickname."); ge.value=""; }
      catch(err){ gm.className="mjs-m err"; gm.textContent=errMsg(err); }
      gb.disabled=false; });
    box.append(gf);
  }
  box.append(btn("Fechar","mjs-b",()=>o.remove()));
  box.querySelectorAll("h3").forEach(h=>h.style.cssText="margin:8px 0 0;font-family:var(--f-display,system-ui);font-size:1.05rem");
}
window.MJAdmin={mount,open,check};
})();
