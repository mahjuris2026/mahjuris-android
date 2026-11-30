// Mahjuris · confere a assinatura comprada na Google Play e grava o plano na conta.
// Produtos: "premium" (Premium), "premium_plus" (Premium + grupos Plus) e "turma" (Premium + grupos Turma).
// Chamada pelo app (plan.js) com a sessão do usuário: POST { purchaseToken, productId }.
// Segredos (Supabase > Edge Functions > Secrets):
//   GOOGLE_SERVICE_ACCOUNT_JSON = conteúdo inteiro do arquivo .json da conta de serviço do Google Cloud
//                                 (ligada ao Play Console com permissão de ver dados financeiros/pedidos)
//   PLAY_PACKAGE                = app.mahjuris (opcional; é o padrão)
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const b64url = (b: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ""; bytes.forEach((x) => (s += String.fromCharCode(x)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function googleToken(sa: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + b64url(sig) }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("google auth: " + JSON.stringify(j));
  return j.access_token as string;
}

async function sha(s: string) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))).slice(0, 32); }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return json({ error: "faça login" }, 401);
    const { purchaseToken, productId } = await req.json().catch(() => ({}));
    if (!purchaseToken || typeof purchaseToken !== "string") return json({ error: "sem token" }, 400);
    const PLANO: Record<string, string | null> = { premium: null, premium_plus: "plus", turma: "turma" };
    const pid = String(productId ?? "premium");
    if (!(pid in PLANO)) return json({ error: "produto desconhecido" }, 400);

    const sa = JSON.parse(Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON") ?? "{}");
    const pkg = Deno.env.get("PLAY_PACKAGE") ?? "app.mahjuris";
    const at = await googleToken(sa);
    const r = await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, { headers: { Authorization: "Bearer " + at } });
    const sub = await r.json();
    if (!r.ok) return json({ error: "play", detail: sub }, 502);

    const ok = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"].includes(sub.subscriptionState);
    const items = (sub.lineItems ?? []).filter((li: { productId: string }) => li.productId === pid);
    const expiry = items.map((li: { expiryTime: string }) => Date.parse(li.expiryTime)).filter((n: number) => !isNaN(n)).sort().pop();
    if (!ok || !expiry || expiry < Date.now()) return json({ premium: false, state: sub.subscriptionState });

    // um token da Play vale para uma conta só
    const ref = "play:" + (await sha(sub.latestOrderId ? String(sub.linkedPurchaseToken ?? purchaseToken) : purchaseToken));
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: other } = await admin.from("profiles").select("id").eq("premium_ref", ref).neq("id", user.id).limit(1);
    if (other && other.length) return json({ premium: false, error: "esta compra já está ligada a outra conta" }, 409);

    const { data: prof } = await admin.from("profiles").select("premium,premium_until,premium_source,plano,plano_until,admin").eq("id", user.id).maybeSingle();
    if (prof?.admin || prof?.premium_source === "mestre") return json({ premium: true, until: null }); // conta mestra: não mexe
    const plano = PLANO[pid];
    const upd: Record<string, unknown> = {};
    if (!(prof?.premium && !prof.premium_until)) { // Premium sem prazo (liberado à mão) fica como está
      const cur = prof?.premium_until ? Date.parse(prof.premium_until) : 0;
      Object.assign(upd, { premium: true, premium_until: new Date(Math.max(cur, expiry)).toISOString(), premium_source: "google_play", premium_ref: ref });
    }
    if (plano) {
      const ativo = prof?.plano && (!prof.plano_until || Date.parse(prof.plano_until) > Date.now());
      const maior = prof?.plano === "turma" && plano === "plus" && ativo; // não rebaixa um Turma ativo para Plus
      if (!maior) Object.assign(upd, { plano, plano_until: new Date(expiry).toISOString() });
    }
    if (Object.keys(upd).length) await admin.from("profiles").update(upd).eq("id", user.id);
    const until = (upd.premium_until as string) ?? prof?.premium_until ?? null;
    if (sub.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {
      await fetch(`https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/purchases/subscriptions/${pid}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, { method: "POST", headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: "{}" });
    }
    return json({ premium: true, until, plano });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
