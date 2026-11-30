#!/usr/bin/env python3
"""Gera o site do Mahjuris (pasta _site/) a partir do jogo do app (app/src/main/assets/).

O site é o mesmo jogo do app, com:
- manifesto e service worker (instala no iPhone pelo Safari e abre sem internet);
- só a amostra grátis dos baralhos de fábrica (o resto vem da nuvem para contas Premium);
- páginas criar.html (criar cards) e premium.html (venda pelo site).

Uso: python3 web/montar_site.py [pasta_de_saida]
Roda sozinho no GitHub Actions (.github/workflows/site.yml) a cada push na main.
"""
import hashlib, json, os, re, shutil, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ASSETS = os.path.join(ROOT, "app", "src", "main", "assets")
WEB = os.path.join(ROOT, "web")
OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, "_site")
SITE_URL = os.environ.get("SITE_URL", "https://mahjuris2026.github.io/mahjuris-android")

PWA_HEAD = (
    '<link rel="manifest" href="manifest.webmanifest">\n'
    '<meta name="theme-color" content="#1d4f7a">\n'
    '<meta name="apple-mobile-web-app-capable" content="yes">\n'
    '<meta name="mobile-web-app-capable" content="yes">\n'
    '<meta name="apple-mobile-web-app-title" content="Mahjuris">\n'
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">\n'
    '<link rel="icon" href="icons/icon-192.png">\n'
    '<meta name="description" content="Mahjuris: estude para concursos jogando. Junte cada pergunta com a sua resposta.">\n'
)
SW_REG = 'if("serviceWorker" in navigator) addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));\n'


def die(msg):
    sys.exit("ERRO: " + msg)


def one(html, a, b, what):
    if html.count(a) != 1:
        die("não achei (ou achei repetido) no index.html: " + what)
    return html.replace(a, b)


def main():
    if os.path.exists(OUT):
        shutil.rmtree(OUT)
    shutil.copytree(ASSETS, OUT)

    # index.html: cabeçalho de app instalável + service worker
    p = os.path.join(OUT, "index.html")
    html = open(p, encoding="utf-8").read()
    html = one(html, '<link rel="stylesheet" href="fonts.css">\n', PWA_HEAD + '<link rel="stylesheet" href="fonts.css">\n', "link do fonts.css")
    html = one(html, "if(!window.MJSync) window.MJ_START();\n", "if(!window.MJSync) window.MJ_START();\n" + SW_REG, "chamada de MJ_START no fim")
    html = html.replace("Salvando neste aparelho.", "Salvando neste navegador.")
    open(p, "w", encoding="utf-8").write(html)

    # config.js: endereço do site
    p = os.path.join(OUT, "config.js")
    cfg = open(p, encoding="utf-8").read()
    cfg, n = re.subn(r'siteUrl:"[^"]*"', 'siteUrl:"%s"' % SITE_URL, cfg, count=1)
    if n != 1:
        die("não achei siteUrl no config.js")
    open(p, "w", encoding="utf-8").write(cfg)

    # baralhos: no site vai só a amostra grátis (1º assunto de cada matéria)
    src = open(os.path.join(ASSETS, "baralhos.js"), encoding="utf-8").read()
    i = src.index("window.MJ_BUILTIN=") + len("window.MJ_BUILTIN=")
    full = json.loads(src[i:].strip().rstrip(";"))
    free, seen = [], set()
    for d in full:
        g = d.get("group", "")
        if g not in seen:
            seen.add(g)
            free.append(d)
    open(os.path.join(OUT, "baralhos.js"), "w", encoding="utf-8").write(
        "/* Amostra grátis (1º assunto de cada matéria). O resto vem da nuvem para contas Premium. */\nwindow.MJ_BUILTIN="
        + json.dumps(free, ensure_ascii=False, separators=(",", ":")) + ";\n")
    # o arquivo completo NÃO vai para o site: sai ao lado, para subir no bucket "premium" do Supabase
    os.makedirs(os.path.join(ROOT, "_premium"), exist_ok=True)
    open(os.path.join(ROOT, "_premium", "baralhos.json"), "w", encoding="utf-8").write(json.dumps(full, ensure_ascii=False, separators=(",", ":")))

    # páginas e arquivos só do site
    for f in ("criar.html", "premium.html", "manifest.webmanifest", "_headers"):
        shutil.copyfile(os.path.join(WEB, f), os.path.join(OUT, f))
    shutil.copytree(os.path.join(WEB, "icons"), os.path.join(OUT, "icons"))
    open(os.path.join(OUT, ".nojekyll"), "w").close()

    # service worker com a lista de arquivos e uma versão que muda quando algo muda
    files = []
    for dp, _, fs in os.walk(OUT):
        for f in fs:
            rel = os.path.relpath(os.path.join(dp, f), OUT).replace(os.sep, "/")
            if rel not in ("sw.js", "_headers", ".nojekyll"):
                files.append(rel)
    files.sort()
    h = hashlib.sha1()
    for f in files:
        h.update(f.encode())
        h.update(open(os.path.join(OUT, f), "rb").read())
    sw = open(os.path.join(WEB, "sw.js"), encoding="utf-8").read()
    sw = sw.replace("__VERSAO__", h.hexdigest()[:10]).replace("__ARQUIVOS__", json.dumps(["./"] + files))
    open(os.path.join(OUT, "sw.js"), "w", encoding="utf-8").write(sw)
    print("Site gerado em %s: %d arquivos, %d baralhos grátis de %d." % (OUT, len(files), len(free), len(full)))


if __name__ == "__main__":
    main()
