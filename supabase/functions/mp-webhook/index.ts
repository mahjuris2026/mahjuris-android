// Mahjuris · recebe o aviso do Mercado Pago e libera o plano quando o pagamento é aprovado.
// Publicar com "Verify JWT" DESLIGADO (o Mercado Pago não manda login do Supabase).
// Segurança: o aviso só traz o número do pagamento; a função confere o pagamento direto na API do Mercado Pago
// e confere se o valor pago bate com o preço do plano.
// Segredos: MP_ACCESS_TOKEN e os mesmos PRECO_* do mp-checkout.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const PLANOS: Record<string, { env: string; padrao: number; nivel: number; plano: string | null }> = {
  premium: { env: "PRECO_PREMIUM", padrao: 19.9, nivel: 1, plano: null },
  premium_plus: { env: "PRECO_PLUS", padrao: 39.9, nivel: 2, plano: "plus" },
  turma: { env: "PRECO_TURMA", padrao: 99.9, nivel: 3, plano: "turma" },
};
const DIA = 864e5;

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    let id = url.searchParams.get("data.id") ?? url.searchParams.get("id");
    let topic = url.searchParams.get("type") ?? url.searchParams.get("topic");
    if (req.method === "POST") {
      const b = await req.json().catch(() => ({}));
      id = b?.data?.id ?? id; topic = b?.type ?? b?.topic ?? topic;
    }
    if (!id || (topic && topic !== "payment")) return new Response("ignorado", { status: 200 });
    const r = await fetch("https://api.mercadopago.com/v1/payments/" + encodeURIComponent(String(id)), {
      headers: { Authorization: "Bearer " + Deno.env.get("MP_ACCESS_TOKEN") },
    });
    if (!r.ok) return new Response("pagamento não encontrado", { status: 200 });
    const p = await r.json();
    const [uid, plano, cupom] = String(p.external_reference ?? "").split("|");
    const cfg = PLANOS[plano ?? "premium"] ?? PLANOS.premium;
    // com cupom, o valor esperado é o que o mp-checkout gravou no pagamento (metadata, criada pelo servidor)
    const cheio = Number(Deno.env.get(cfg.env) ?? cfg.padrao);
    const comCupom = cupom && p.metadata && Number(p.metadata.valor) > 0 ? Number(p.metadata.valor) : NaN;
    const preco = cupom && !isNaN(comCupom) ? comCupom : cheio;
    if (p.status !== "approved" || p.currency_id !== "BRL" || Number(p.transaction_amount) + 0.001 < preco || !uid) {
      return new Response("não aprovado", { status: 200 });
    }
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: prof } = await admin.from("profiles").select("*").eq("id", uid).maybeSingle();
    if (!prof) return new Response("conta não encontrada", { status: 200 });
    const ref = "mp:" + p.id;
    if (prof.premium_ref === ref) return new Response("já liberado", { status: 200 });
    if (prof.admin === true || prof.premium_source === "mestre") return new Response("conta mestra", { status: 200 });

    const agora = Date.now();
    const soma = (atual: string | null) => new Date(Math.max(agora, atual ? Date.parse(atual) : 0) + 365 * DIA).toISOString();
    const upd: Record<string, unknown> = { premium: true, premium_source: "mercadopago", premium_ref: ref, premium_until: soma(prof.premium_until) };
    if (prof.premium && !prof.premium_until) delete upd.premium_until; // já é Premium sem prazo
    if (cfg.plano) {
      const ativo = prof.plano && prof.plano_until && Date.parse(prof.plano_until) > agora;
      const nivelAtual = ativo ? (prof.plano === "turma" ? 3 : prof.plano === "plus" ? 2 : 1) : 0;
      if (nivelAtual > cfg.nivel) {
        // não rebaixa um Turma ativo para Plus: estende o Turma
        upd.plano_until = soma(prof.plano_until);
      } else {
        upd.plano = cfg.plano;
        upd.plano_until = soma(ativo && prof.plano === cfg.plano ? prof.plano_until : null);
      }
    }
    const { error } = await admin.from("profiles").update(upd).eq("id", uid);
    if (error) return new Response("erro ao gravar: " + error.message, { status: 500 });
    if (cupom) await admin.rpc("coupon_mark_used", { p_code: cupom, p_user: uid, p_ref: String(p.id) });
    return new Response("ok", { status: 200 });
  } catch (e) {
    return new Response("erro: " + String(e), { status: 500 });
  }
});
