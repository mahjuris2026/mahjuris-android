// Mahjuris · cria o pagamento no Mercado Pago (Pix ou cartão) para a pessoa logada.
// POST { plano: "premium" | "premium_plus" | "turma" }  (com a sessão do usuário)
// Segredos (Supabase > Edge Functions > Secrets):
//   MP_ACCESS_TOKEN = Access Token de produção do Mercado Pago (Suas integrações > Credenciais)
//   SITE_URL        = https://mahjuris2026.github.io/mahjuris-android
//   PRECO_PREMIUM / PRECO_PLUS / PRECO_TURMA (opcionais; padrão 19.90 / 39.90 / 99.90)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PLANOS: Record<string, { titulo: string; env: string; padrao: number }> = {
  premium: { titulo: "Mahjuris Premium (1 ano)", env: "PRECO_PREMIUM", padrao: 19.9 },
  premium_plus: { titulo: "Mahjuris Premium Plus (1 ano)", env: "PRECO_PLUS", padrao: 39.9 },
  turma: { titulo: "Mahjuris Premium Docente (1 ano)", env: "PRECO_TURMA", padrao: 99.9 },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "faça login" }, 401);
    const body = await req.json().catch(() => ({}));
    const plano = PLANOS[body?.plano] ? body.plano : "premium";
    const p = PLANOS[plano];
    let preco = Number(Deno.env.get(p.env) ?? p.padrao);
    // cupom de desconto (supabase/desenvolvedor.sql): a função do banco confere validade, limite e plano
    const cupom = typeof body?.cupom === "string" ? body.cupom.trim().toUpperCase().slice(0, 30) : "";
    let pct = 0;
    if (cupom) {
      const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data, error } = await admin.rpc("coupon_discount", { p_code: cupom, p_user: user.id, p_plano: plano });
      if (error) return json({ error: (error.message.match(/cupom_[a-z_]+/) ?? ["cupom_invalido"])[0] }, 400);
      pct = Math.max(0, Math.min(100, Number(data) || 0));
      if (pct >= 100) return json({ error: "cupom_gratis" }, 400);
      preco = Math.max(1, Math.round(preco * (100 - pct)) / 100);
    }
    const site = (Deno.env.get("SITE_URL") ?? "").replace(/\/+$/, "");
    const pref = {
      items: [{ id: "mahjuris-" + plano, title: p.titulo + (pct ? ` (cupom ${pct}%)` : ""), quantity: 1, currency_id: "BRL", unit_price: preco }],
      payer: { email: user.email },
      external_reference: user.id + "|" + plano + (cupom ? "|" + cupom : ""),
      metadata: { valor: preco, cupom: cupom || null, percent: pct },
      notification_url: Deno.env.get("SUPABASE_URL")!.replace(/\/+$/, "") + "/functions/v1/mp-webhook",
      back_urls: { success: site + "/premium.html?ok=1", pending: site + "/premium.html?pendente=1", failure: site + "/premium.html?erro=1" },
      auto_return: "approved",
      statement_descriptor: "MAHJURIS",
    };
    const r = await fetch("https://api.mercadopago.com/checkout/preferences", {
      method: "POST",
      headers: { Authorization: "Bearer " + Deno.env.get("MP_ACCESS_TOKEN"), "Content-Type": "application/json" },
      body: JSON.stringify(pref),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: "mercadopago", detail: j }, 502);
    return json({ url: j.init_point });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
