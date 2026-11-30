package app.mahjuris;

import android.app.Activity;
import android.webkit.WebView;
import android.widget.Toast;

import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;

import org.json.JSONObject;

import java.util.Collections;
import java.util.List;

/**
 * Assinaturas pela Google Play (Play Billing Library): "premium" (R$ 19,90/ano),
 * "premium_plus" (R$ 39,90/ano) e "turma" (R$ 99,90/ano).
 * O jogo chama MJAndroid.buyPlan(productId, conta); quando a Play confirma uma assinatura ativa,
 * avisamos a página com window.mjPremiumChanged({source:"play", productId, purchaseToken, ...}).
 * A validação definitiva (premium_until na conta) é feita no servidor com o purchaseToken.
 */
class PlayBilling implements PurchasesUpdatedListener {
    static final String PRODUCT_ID = "premium";
    /** do menor para o maior: se a pessoa tiver mais de uma, vale a maior */
    static final String[] PRODUCTS = {"premium", "premium_plus", "turma"};

    final Activity act;
    final WebView web;
    final BillingClient client;
    final java.util.Map<String, ProductDetails> details = new java.util.concurrent.ConcurrentHashMap<>();
    volatile String activeProduct = "";
    volatile String activeToken = "";
    volatile String activeJson = "";
    volatile boolean ready;

    PlayBilling(Activity act, WebView web) {
        this.act = act;
        this.web = web;
        client = BillingClient.newBuilder(act)
            .setListener(this)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
        connect();
    }

    void connect() {
        client.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult r) {
                if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
                ready = true;
                loadDetails();
                refresh();
            }
            @Override public void onBillingServiceDisconnected() { ready = false; }
        });
    }

    void loadDetails() {
        java.util.ArrayList<QueryProductDetailsParams.Product> ps = new java.util.ArrayList<>();
        for (String id : PRODUCTS) ps.add(QueryProductDetailsParams.Product.newBuilder()
            .setProductId(id).setProductType(BillingClient.ProductType.SUBS).build());
        QueryProductDetailsParams p = QueryProductDetailsParams.newBuilder().setProductList(ps).build();
        client.queryProductDetailsAsync(p, (r, result) -> {
            List<ProductDetails> list = result.getProductDetailsList();
            if (r.getResponseCode() == BillingClient.BillingResponseCode.OK && list != null)
                for (ProductDetails d : list) details.put(d.getProductId(), d);
        });
    }

    /** Preço formatado do plano (ex.: "R$ 19,90"), ou "" se a Play ainda não respondeu. */
    String price() { return price(PRODUCT_ID); }
    String price(String productId) {
        ProductDetails d = productId == null ? null : details.get(productId);
        if (d == null || d.getSubscriptionOfferDetails() == null || d.getSubscriptionOfferDetails().isEmpty()) return "";
        List<ProductDetails.PricingPhase> ph = d.getSubscriptionOfferDetails().get(0).getPricingPhases().getPricingPhaseList();
        return ph.isEmpty() ? "" : ph.get(ph.size() - 1).getFormattedPrice();
    }

    static boolean known(String id) { for (String x : PRODUCTS) if (x.equals(id)) return true; return false; }
    static int rank(String id) { for (int i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i].equals(id)) return i; return -1; }
    static String productOf(Purchase p) { String best = ""; for (String id : p.getProducts()) if (rank(id) > rank(best)) best = id; return best; }

    void buy(String accountId) { buy(PRODUCT_ID, accountId); }
    void buy(String productId, String accountId) {
        if (!known(productId)) productId = PRODUCT_ID;
        ProductDetails d = details.get(productId);
        if (!ready || d == null || d.getSubscriptionOfferDetails() == null || d.getSubscriptionOfferDetails().isEmpty()) {
            toast("A assinatura ainda não está disponível. Confira a internet e tente de novo.");
            if (ready) loadDetails(); else connect();
            return;
        }
        // Usa a oferta de menor preço que a Play liberar para esta conta (o plano básico anual, ou uma promoção).
        ProductDetails.SubscriptionOfferDetails best = d.getSubscriptionOfferDetails().get(0);
        BillingFlowParams.ProductDetailsParams pdp = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(d)
            .setOfferToken(best.getOfferToken())
            .build();
        BillingFlowParams.Builder b = BillingFlowParams.newBuilder().setProductDetailsParamsList(Collections.singletonList(pdp));
        if (accountId != null && !accountId.isEmpty()) b.setObfuscatedAccountId(accountId);
        client.launchBillingFlow(act, b.build());
    }

    @Override
    public void onPurchasesUpdated(BillingResult r, List<Purchase> purchases) {
        int code = r.getResponseCode();
        if (code == BillingClient.BillingResponseCode.OK && purchases != null) {
            for (Purchase p : purchases) handle(p, true);
        } else if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            refresh();
        } else if (code != BillingClient.BillingResponseCode.USER_CANCELED) {
            toast("A compra não foi concluída. Tente de novo em instantes.");
        }
    }

    /** Consulta as assinaturas da conta Google (ao abrir e ao voltar para o app). */
    void refresh() {
        if (!ready) return;
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.SUBS).build(), (r, list) -> {
            if (r.getResponseCode() != BillingClient.BillingResponseCode.OK) return;
            Purchase best = null;
            for (Purchase p : list) {
                if (p.getPurchaseState() == Purchase.PurchaseState.PURCHASED && rank(productOf(p)) >= 0
                    && (best == null || rank(productOf(p)) > rank(productOf(best)))) best = p;
            }
            if (best == null) { activeToken = ""; activeJson = ""; activeProduct = ""; }
            else { activeToken = ""; activeProduct = ""; handle(best, false); }
        });
    }

    /** fresh = compra que acabou de acontecer (avisa a página, que valida e recarrega);
     *  nas consultas ao abrir o app só guardamos o token, que o plan.js lê com playPremiumToken(). */
    void handle(final Purchase p, boolean fresh) {
        final String product = productOf(p);
        if (rank(product) < 0) return;
        if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) {
            toast("Pagamento pendente. O Premium é liberado assim que a Google confirmar.");
            return;
        }
        if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED) return;
        if (!p.isAcknowledged()) {
            // Sem reconhecimento em 3 dias a Google devolve o dinheiro.
            client.acknowledgePurchase(AcknowledgePurchaseParams.newBuilder().setPurchaseToken(p.getPurchaseToken()).build(), r -> { });
        }
        // nas consultas, não troca um plano maior já guardado por um menor
        if (!fresh && rank(product) < rank(activeProduct) && !activeToken.isEmpty()) return;
        activeToken = p.getPurchaseToken();
        activeProduct = product;
        try {
            JSONObject o = new JSONObject();
            o.put("source", "play");
            o.put("productId", product);
            o.put("packageName", act.getPackageName());
            o.put("purchaseToken", p.getPurchaseToken());
            o.put("orderId", p.getOrderId() == null ? "" : p.getOrderId());
            o.put("purchaseTime", p.getPurchaseTime());
            o.put("autoRenewing", p.isAutoRenewing());
            activeJson = o.toString();
        } catch (Exception e) { activeJson = ""; }
        if (fresh) notifyPage(activeJson);
        else {
            final String j = activeJson;
            // A conexão com a Play termina depois que a página abre: avisa sem recarregar.
            act.runOnUiThread(() -> { if (MainActivity.isOwn(web.getUrl())) web.evaluateJavascript("window.mjPlayTokenReady&&window.mjPlayTokenReady(" + (j.isEmpty() ? "null" : j) + ")", null); });
        }
    }

    void notifyPage(final String json) {
        // O token da compra só vai para a página do próprio app.
        act.runOnUiThread(() -> { if (MainActivity.isOwn(web.getUrl())) web.evaluateJavascript(
            "window.mjPremiumChanged&&window.mjPremiumChanged(" + (json == null || json.isEmpty() ? "null" : json) + ")", null); });
    }

    void toast(final String msg) {
        act.runOnUiThread(() -> Toast.makeText(act, msg, Toast.LENGTH_LONG).show());
    }

    void end() { client.endConnection(); }
}
