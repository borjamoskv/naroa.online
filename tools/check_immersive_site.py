#!/usr/bin/env python3
"""Check generated routes, content, structured data and local assets offline."""
import argparse
import base64
import hashlib
import json
import re
import sys
import xml.etree.ElementTree as ET
from html import escape as escape_html
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_immersive_site import ENCODER, HASHED_NAME, media_key, without_comments  # noqa: E402

# «sameAs» solo con perfiles propios de la artista; la prensa va en «subjectOf» (AGENTS.md §11).
PROFILE_HOSTS = {"facebook.com", "instagram.com", "naroagutierrez.wordpress.com", "youtube.com"}


def profiles_only(urls):
    return bool(urls) and all((urlsplit(u).hostname or "").removeprefix("www.") in PROFILE_HOSTS for u in urls)


def altered(value):
    """Las copias de un dato JSON con una sola cosa cambiada: un número, un texto o el nombre de una clave."""
    if isinstance(value, dict):
        for key, item in value.items():
            rest = {k: v for k, v in value.items() if k != key}
            yield {**rest, key + "-": item}
            for changed in altered(item):
                yield {**rest, key: changed}
    elif isinstance(value, list):
        for i, item in enumerate(value):
            for changed in altered(item):
                yield [*value[:i], changed, *value[i + 1:]]
    elif isinstance(value, str):
        yield value + "-"
    else:
        yield 0 if value else 1


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = []
        self.refs = []
        self.images = []
        self.meta = {}
        self.headings = 0
        self.lang = None
        self.canonical = None
        self.json_blocks = []
        self.json_text = None
        self.gallery = None
        self.favicon = None
        self.mcp_link = None
        self.webmcp_schema = None
        self.webmcp_text = None
        self.scenes = []
        self.works = []

    def handle_starttag(self, tag, pairs):
        a = dict(pairs)
        if a.get("id"):
            self.ids.append(a["id"])
        if tag == "html":
            self.lang = a.get("lang")
        if tag == "meta":
            key = a.get("property") or a.get("name")
            if key:
                self.meta[key] = a.get("content", "")
        if tag == "h1":
            self.headings += 1
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a.get("href")
        if tag == "link" and a.get("rel") == "icon":
            self.favicon = a.get("href")
        if tag == "link" and a.get("rel") == "mcp":
            self.mcp_link = a.get("href")
        if tag == "script" and a.get("type") == "application/ld+json":
            self.json_text = ""
        if tag == "script" and a.get("id") == "webmcp-schema":
            self.webmcp_text = ""
        if "data-gallery" in a:
            self.gallery = a
        if "data-scene" in a:
            self.scenes.append(a["data-scene"])
            if a.get("data-work"):
                self.works.append(a["data-work"])
        if tag == "img":
            self.images.append(a)
        for key in ["src", "href", "data-src", "data-preview-src", "data-nature-src", "data-iris-src", "data-musicbox-src", "data-hero-src", "data-denbora-src", "data-silence-src", "data-asucar-src", "data-deltoya-src"]:
            if a.get(key, "").startswith("/") and not a[key].startswith("//"):
                self.refs.append(a[key])

    def handle_data(self, text):
        if self.json_text is not None:
            self.json_text += text
        if self.webmcp_text is not None:
            self.webmcp_text += text

    def handle_endtag(self, tag):
        if tag == "script" and self.json_text is not None:
            self.json_blocks.append(json.loads(self.json_text))
            self.json_text = None
        if tag == "script" and self.webmcp_text is not None:
            self.webmcp_schema = json.loads(self.webmcp_text)
            self.webmcp_text = None


def check(output):
    manifest = json.loads((output / "immersive/build-manifest.json").read_text())
    reviewed = json.loads((REPO / "classic/data/catalogo.json").read_text())["projects"]
    series = json.loads((REPO / "classic/data/vaivenes.json").read_text())["images"]
    expected = {p["slug"] for p in reviewed} | {p.get("work_slug", p.get("slug")) for p in series}
    assert manifest["projects"] == len(expected)
    assert set("/obra/" + slug + "/" for slug in expected).issubset(manifest["canonical_routes"])
    checked_refs = set()
    # §7 INV_AI_WINK_NOTICE: el PNG entero del guiño no se publica suelto, sin aviso.
    assert not (output / "images/sobre-mi/naroa-monoculo-guino.png").exists(), "el guiño de IA se publica entero en /images/"
    for route in manifest["canonical_routes"]:
        file = output / route.lstrip("/") / "index.html"
        page = Page()
        page.feed(file.read_text())
        assert page.lang == "es", file
        # §7 INV_AI_WINK_NOTICE: el guiño está hecho con IA; donde se sirve, el aviso va con él.
        html = file.read_text()
        if "naroa-monoculo-guino" in html:
            assert "El guiño de este retrato está hecho con IA a partir de una fotografía de 2015." in html, (file, "guiño de IA sin aviso")
            assert 'class="menu-ai-note"' in html, (file, "el menú enseña el guiño sin aviso")
            assert "data-threshold-wink" not in html or "data-threshold-note" in html, (file, "el umbral guiña sin aviso")
            assert "data-portrait-wink" not in html or 'class="portrait-ai-note"' in html, (file, "«Sobre mí» guiña sin aviso")
        assert page.headings == 1, (file, page.headings)
        assert len(page.ids) == len(set(page.ids)), (file, "duplicate ID")
        assert page.canonical == "https://naroagutierrezgil.com" + route, file
        assert page.favicon and page.favicon.startswith("/immersive/favicon-amy-"), file
        assert page.mcp_link == "https://naroagutierrezgil.com/.well-known/mcp.json", (file, "missing or invalid WebMCP link")
        assert page.webmcp_schema and len(page.webmcp_schema.get("tools", [])) >= 4, (file, "missing or invalid in-DOM WebMCP schema")
        raw_schema = page.json_blocks[0]
        schema0 = raw_schema["@graph"][0] if "@graph" in raw_schema else raw_schema
        assert schema0.get("@type"), file
        assert schema0.get("inLanguage") == "es-ES", (file, "missing inLanguage")
        assert schema0.get("dateModified") == manifest["reviewed"], (file, "missing dateModified")
        assert schema0.get("primaryImageOfPage", {}).get("width", 0) > 0, (file, "missing primaryImageOfPage dimensions")
        assert "FAQPage" not in json.dumps(schema0), (file, "deprecated FAQPage schema present")
        if route == "/retratos-por-encargo-bilbao/":
            assert schema0.get("geo", {}).get("latitude") == 43.263, (file, "missing geo latitude in commissions")
            assert schema0.get("address", {}).get("addressLocality") == "Bilbao", (file, "missing addressLocality in commissions")
            assert profiles_only(schema0.get("provider", {}).get("sameAs", [])), (file, "provider sameAs must list only the artist's own profiles")
            assert schema0.get("provider", {}).get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched provider ID in commissions")
        elif route == "/":
            pub = schema0.get("publisher", {})
            assert pub.get("homeLocation", {}).get("geo", {}).get("latitude") == 43.263, (file, "missing geo in publisher")
            assert profiles_only(pub.get("sameAs", [])), (file, "publisher sameAs must list only the artist's own profiles")
            assert pub.get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched publisher ID on home")
        elif route == "/sobre-mi/":
            ent = schema0.get("mainEntity", {})
            assert ent.get("homeLocation", {}).get("geo", {}).get("latitude") == 43.263, (file, "missing geo in artist entity")
            assert ent.get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched artist ID on sobre-mi")
            assert profiles_only(ent.get("sameAs", [])), (file, "artist sameAs must list only the artist's own profiles")
            told = [n["url"] for n in json.loads((REPO / "classic/data/prensa.json").read_text())["notes"] if n["kind"] != "agenda"]
            cited = [a.get("url") for a in ent.get("subjectOf", [])]
            assert sorted(cited) == sorted(told), (file, "subjectOf must list every non-agenda press note", len(cited), len(told))
        elif route == "/contacto/":
            ent = schema0.get("mainEntity", {})
            assert ent.get("homeLocation", {}).get("geo", {}).get("latitude") == 43.263, (file, "missing geo in contact entity")
            assert ent.get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched artist ID on contacto")
        elif route.startswith("/obra/") and route != "/obra/":
            assert schema0.get("creator", {}).get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched creator ID on artwork")
            assert profiles_only(schema0.get("creator", {}).get("sameAs", [])), (file, "artwork creator sameAs must list only the artist's own profiles")
            assert "offers" not in schema0, (file, "artworks carry no Offer: nothing confirms they are for sale")
            assert schema0.get("locationCreated", {}).get("@id") == "https://naroagutierrezgil.com/#studio", (file, "missing canonical studio location on artwork")
            assert schema0.get("isPartOf", {}).get("@id") == "https://naroagutierrezgil.com/obra/#catalogue", (file, "missing catalogue cross-reference on artwork")
        elif route == "/obra/":
            assert schema0.get("@id") == "https://naroagutierrezgil.com/obra/#catalogue", (file, "mismatched catalogue ID")
            assert schema0.get("creator", {}).get("@id") == "https://naroagutierrezgil.com/#artist", (file, "mismatched creator on catalogue")
        assert int(page.meta.get("og:image:width", "0")) > 0, (file, "missing og:image:width")
        assert int(page.meta.get("og:image:height", "0")) > 0, (file, "missing og:image:height")
        assert page.meta.get("og:image:alt"), (file, "missing og:image:alt")
        assert page.meta.get("twitter:image:alt"), (file, "missing twitter:image:alt")
        if page.gallery:
            assert int(page.gallery["data-initial"]) < len(page.scenes), file
            if route == "/":
                opening = json.loads((REPO / "classic/data/opening.json").read_text())["slugs"]
                assert page.works == opening, (file, "homepage opening", page.works)
            else:
                assert len(page.scenes) == (len({im.get("work_slug", im["slug"]) for im in series}) if route == "/series/vaivenes/" else len(expected)), (file, len(page.scenes))
        for image in page.images:
            assert image.get("alt"), (file, "image without alternative text")
        for ref in page.refs:
            if ref in checked_refs:
                continue
            checked_refs.add(ref)
            path = unquote(urlsplit(ref).path)
            dest = output / path.lstrip("/")
            if path.endswith("/"):
                dest /= "index.html"
            assert dest.is_file(), (file, "missing target", ref)
    # Lo que la hoja de estilos pide por url() también tiene que existir: una regla que apunte a un
    # archivo que no se subió (las fotos de pared de Trayectoria, por ejemplo) deja un 404 que no ve
    # ningún otro control, porque las páginas solo nombran la hoja.
    css_file = output / manifest["assets"]["app.css"].lstrip("/")
    for found in re.finditer(r"""url\(\s*['"]?(/[^/'")][^'")]*)""", css_file.read_text()):
        path = unquote(urlsplit(found.group(1)).path)
        assert (output / path.lstrip("/")).is_file(), (css_file.name, "missing CSS target", path)
        checked_refs.add(path)
    assert (output / "404.html").is_file()
    # Recursos que citan los scripts y las hojas de estilo que cargan las páginas de esta compilación (en cada
    # idioma) y los que esos scripts cargan a su vez: tienen que existir. No se recorre la carpeta entera: en una
    # salida reutilizada quedan scripts con hash de compilaciones anteriores, que citan lo que ya no existe.
    pending, scanned, cited_assets = set(), set(), set()
    prefixes = [""] + ["/" + f.stem for f in sorted((REPO / "classic/data/i18n").glob("*.json")) if (output / f.stem / "index.html").is_file()]
    for prefix in prefixes:
        for route in manifest["canonical_routes"]:
            html = output / (prefix + route).lstrip("/") / "index.html"
            if html.is_file():
                pending.update(re.findall(r"""(?:src|href)=["'](/immersive/[A-Za-z0-9_.-]+\.(?:js|css))["']""", html.read_text()))
    assert pending, "no scripts or stylesheets found in the generated pages"
    while pending:
        ref = pending.pop()
        scanned.add(ref)
        asset = output / ref.lstrip("/")
        assert asset.is_file(), ("missing script or stylesheet", ref)
        for cited in re.findall(r"""(?<![A-Za-z0-9_./-])(/(?:images|immersive|assets|audio)/[A-Za-z0-9_./-]+\.(?:webp|avif|jpe?g|png|svg|gif|ttf|otf|woff2?|cur|mp3|mp4|webm|json|txt|js|css))""", without_comments(asset.read_text(), ref.endswith(".css"))):
            assert (output / cited.lstrip("/")).is_file(), (asset.name, "cites a missing asset", cited)
            if not cited.endswith((".js", ".css")):
                cited_assets.add(cited)
            elif cited.startswith("/immersive/") and cited not in scanned:
                pending.add(cited)
    assert cited_assets, "no asset references found in the published scripts and stylesheets"
    icon = ET.parse(output / page.favicon.lstrip("/")).getroot()
    assert icon.find("{http://www.w3.org/2000/svg}title").text == "Amy Rocks · Naroa"
    picture = icon.find("{http://www.w3.org/2000/svg}image").attrib["href"]
    assert picture.startswith("data:image/webp;base64,")
    assert base64.b64decode(picture.split(",", 1)[1], validate=True).startswith(b"RIFF")
    assert (output / "robots.txt").is_file()
    sitemap_root = ET.parse(output / "sitemap.xml").getroot()
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9", "i": "http://www.google.com/schemas/sitemap-image/1.1"}
    sitemap_urls = sitemap_root.findall("s:url", ns)
    # Cada versión por idioma (/en/…, /eu/…) añade su propia entrada; las canónicas en español son las del manifiesto.
    lang_urls = [u for u in sitemap_urls if u.findtext("s:loc", default="", namespaces=ns).startswith(("https://naroagutierrezgil.com/en/", "https://naroagutierrezgil.com/eu/"))]
    assert len(sitemap_urls) - len(lang_urls) == len(manifest["canonical_routes"])
    assert len(lang_urls) % len(manifest["canonical_routes"]) == 0, "sitemap language entries do not mirror the canonical routes"
    for u_el in sitemap_urls:
        for img_el in u_el.findall("i:image", ns):
            assert img_el.findtext("i:title", default="", namespaces=ns).strip(), "sitemap image missing title"
            assert img_el.findtext("i:caption", default="", namespaces=ns).strip(), "sitemap image missing caption"
    catalog_path = output / "api" / "catalog.json"
    assert catalog_path.is_file(), "missing api/catalog.json"
    catalog_data = json.loads(catalog_path.read_text())
    assert catalog_data.get("artworks_count") == len(expected), "incorrect artworks_count in api/catalog.json"
    assert len(catalog_data.get("artworks", [])) == len(expected), "mismatched artworks list in api/catalog.json"
    assert catalog_data.get("entity_id") == "https://naroagutierrezgil.com/#artist", "missing or invalid entity_id in catalog.json"
    assert catalog_data.get("studio_id") == "https://naroagutierrezgil.com/#studio", "missing or invalid studio_id in catalog.json"
    # Lo que se responde a las IA sale de las páginas y de los datos revisados, nada escrito aparte (§16):
    # cada pregunta y respuesta se lee en su página; exposiciones y prensa son las de sus JSON.
    fan_out = catalog_data.get("evidence_graph", {}).get("query_fan_out", [])
    assert fan_out, "query_fan_out is empty"
    for item in fan_out:
        source = output / urlsplit(item["url"]).path.lstrip("/") / "index.html"
        doc = source.read_text()
        assert escape_html(item["question"]) in doc and escape_html(item["answer"]) in doc, ("answer not read on its page", item["url"], item["question"])
    exhibitions_data = json.loads((REPO / "classic/data/exhibitions.json").read_text())["exhibitions"]
    assert sorted(x["title"] for x in catalog_data.get("exhibitions", [])) == sorted(x["title"] for x in exhibitions_data), "catalog exhibitions differ from exhibitions.json"
    press_data = json.loads((REPO / "classic/data/prensa.json").read_text())["notes"]
    assert sorted(n["url"] for n in catalog_data.get("press", [])) == sorted(n["url"] for n in press_data), "catalog press differs from prensa.json"
    assert "exhibitions_chronology" not in json.dumps(catalog_data), "hand-written exhibition chronology is back"
    assert (output / "llms.txt").is_file(), "missing llms.txt"
    assert (output / "llms-full.txt").is_file(), "missing llms-full.txt"
    assert "https://naroagutierrezgil.com" in (output / "llms.txt").read_text(), "llms.txt missing canonical domain"
    assert "https://naroagutierrezgil.com" in (output / "llms-full.txt").read_text(), "llms-full.txt missing canonical domain"
    assert (output / "feed.xml").is_file(), "missing feed.xml"
    feed_xml_content = (output / "feed.xml").read_text()
    assert "<dc:creator>Naroa Gutiérrez Gil</dc:creator>" in feed_xml_content, "feed.xml missing dc:creator"
    assert "naroa@naroagutierrezgil.com (Naroa Gutiérrez Gil)" in feed_xml_content, "feed.xml missing canonical author"
    assert (output / "manifest.webmanifest").is_file(), "missing manifest.webmanifest"
    webmcp_path = output / ".well-known" / "mcp.json"
    assert webmcp_path.is_file(), "missing .well-known/mcp.json"
    webmcp_data = json.loads(webmcp_path.read_text())
    assert webmcp_data.get("author", {}).get("name") == "Naroa Gutiérrez Gil", "missing canonical author in WebMCP"
    assert len(webmcp_data.get("tools", [])) >= 5, "missing WebMCP tools"
    tool_names = [t["name"] for t in webmcp_data["tools"]]
    assert "configure_commission_inquiry" in tool_names, "missing configure_commission_inquiry tool"
    assert "answer_commission_faq" in tool_names, "missing answer_commission_faq tool"
    assert "catalog_api" in webmcp_data.get("endpoints", {}), "missing catalog_api endpoint in WebMCP"
    commissions_doc = (output / "retratos-por-encargo-bilbao" / "index.html").read_text()
    assert 'class="commission-examples"' in commissions_doc, "missing commission examples showcase in commissions page"
    assert 'https://wa.me/34636060609' in commissions_doc, "missing WhatsApp CTA in commissions page"
    assert (output / "6621e1f1c138eeb14922f7804f61ae34.txt").is_file(), "missing IndexNow key file"
    assert (output / "indexnow.json").is_file(), "missing indexnow.json"
    indexnow_data = json.loads((output / "indexnow.json").read_text())
    assert indexnow_data.get("host") == "naroagutierrezgil.com", "incorrect IndexNow host"
    assert indexnow_data.get("key") == "6621e1f1c138eeb14922f7804f61ae34", "incorrect IndexNow key"
    assert len(indexnow_data.get("urlList", [])) == len(manifest["canonical_routes"]), "IndexNow urlList length mismatch"
    assert (output / "apple-touch-icon.png").is_file(), "missing apple-touch-icon.png"
    geo_observatory_file = REPO / "tools" / "geo_observatory.py"
    assert geo_observatory_file.is_file(), "missing tools/geo_observatory.py"
    sys.path.insert(0, str(REPO / "tools"))
    import geo_observatory
    geo_report = geo_observatory.evaluate_grounding_coverage(catalog_data)
    assert geo_report["grounded_probes"] == geo_report["total_probes"], "GEO Observatory query grounding coverage not 100%"
    # Caché: `immutable` solo para archivos con versión en el nombre (hash de 12 cifras o sufijo -vN).
    # Se aplica la última regla de vercel.json que coincide con la ruta, como hace Vercel.
    hosting = json.loads((REPO / "vercel.json").read_text())
    cache_rules = [(re.compile(rule["source"]), header["value"]) for rule in hosting["headers"] if not rule.get("has") for header in rule["headers"] if header["key"].lower() == "cache-control"]
    versioned = re.compile(r"-[0-9a-f]{12}[-.]|-v\d+\.")
    immutable_files = 0
    for file in output.rglob("*"):
        if file.is_file():
            assert file.stat().st_size < 25 * 1024 * 1024, ("asset exceeds hosting limit", file)
            url = "/" + file.relative_to(output).as_posix()
            policy = [value for pattern, value in cache_rules if pattern.fullmatch(url)]
            if policy and "immutable" in policy[-1]:
                assert versioned.search(file.name), ("immutable cache on a file without a version in its name", url)
                immutable_files += 1
    assert immutable_files > len(expected), "the immutable cache rules no longer reach the hashed assets"
    # Variantes de imagen (AGENTS.md, «El nombre de una variante lleva su fuente y sus ajustes»): cada archivo de /immersive/media/
    # se llama según su fuente y la receta con que se codificó, así que dos compilaciones con ajustes distintos no
    # pueden escribir el mismo nombre. Se recalcula cada nombre, se exige que la carpeta tenga esas variantes y ninguna
    # otra, y se comprueba que cambiar un solo dato de una receta, la fuente o ENCODER cambia la huella.
    assert "media" in manifest, "this output predates variant names that carry their settings: build it again"
    plan = manifest["media"]
    assert plan["encoder"] == ENCODER, ("the site was built with another ENCODER", plan["encoder"])
    planned, source_digests = set(plan["copies"]), {}
    for src, index in plan["variants"]:
        source, recipe = REPO / "classic" / src.lstrip("/"), plan["recipes"][index]
        if src not in source_digests:
            source_digests[src] = hashlib.sha256(source.read_bytes()).hexdigest()
        key = media_key(source_digests[src], recipe)
        planned.update(f"{source.stem}-{key}-{suffix}" for suffix, spec in recipe.items() if plan["avif"] or spec["save"]["format"] != "AVIF")
    # Solo cuentan los nombres con huella, los que se sirven como `immutable`: un .DS_Store no es una variante.
    published = {f.name for f in (output / "immersive/media").iterdir() if HASHED_NAME.search(f.name)}
    assert published == planned, ("the image variants are not the ones the build registered", sorted(published ^ planned)[:6])
    for recipe in plan["recipes"]:
        key = media_key("", recipe)
        assert key not in (media_key("-", recipe), media_key("", recipe, ENCODER + 1)), "a variant name ignores its source or ENCODER"
        for changed in altered(recipe):
            assert media_key("", changed) != key, ("an encoder setting does not reach the variant name", recipe, changed)
    # Ráfaga de llegada (§7): las hojas que anuncia el catálogo compilado son, byte a byte, las de classic/images/rafaga/,
    # el recuento sale de la ficha y solo la portada lleva el script que deja el umbral a la espera.
    burst_file = REPO / "classic/data/rafaga.json"
    home = (output / "index.html").read_text()
    compiled = output / re.search(r'src="/(immersive/catalog-[0-9a-f]+\.js)"', home).group(1)
    burst = json.loads(compiled.read_text().split("window.NAROA_CATALOG=", 1)[1].rstrip().rstrip(";")).get("burst")
    if burst_file.is_file():
        source_burst = json.loads(burst_file.read_text())
        assert burst and burst["count"] == source_burst["count"] == sum(s["count"] for s in burst["sheets"]), "burst count drifted from classic/data/rafaga.json"
        assert burst["count"] >= source_burst["reviewed"] > 0, "the burst must carry the reviewed catalogue"
        for sheet, original in zip(burst["sheets"], source_burst["sheets"], strict=True):
            assert versioned.search(sheet["src"]), ("burst sheet without a hash in its name", sheet["src"])
            assert (output / sheet["src"].lstrip("/")).read_bytes() == (REPO / "classic" / original["src"].lstrip("/")).read_bytes(), ("burst sheet differs from its source", sheet["src"])
        assert home.count("burst-pending") == 2, "the home must arm the arrival burst exactly once"
        assert "burst-pending" not in (output / "obra" / "index.html").read_text(), "only the home arms the arrival burst"
    else:
        assert not burst and "burst-pending" not in home, "burst armed without classic/data/rafaga.json"
    # Credenciales C2PA (§12): si el build firmó, cada foto con firma valida contra la CA publicada
    # y el enlace de «Sobre esta obra» lleva a una de ellas; si no firmó, no hay enlace.
    credential_links = {}
    for route in manifest["canonical_routes"]:
        if route.startswith("/obra/"):
            for target in re.findall(r'data-art-credentials href="https://verify\.contentauthenticity\.org/\?source=([^"]+)"', (output / route.lstrip("/") / "index.html").read_text()):
                credential_links[route] = unquote(target)
    if manifest.get("c2pa"):
        from c2pa_sign import MIME, has_credentials, validate
        signed = [f for folder in ("images", "immersive/media") for f in (output / folder).rglob("*") if f.suffix.lower() in MIME and has_credentials(f)]
        assert len(signed) == manifest["c2pa"], ("signed photos differ from the build count", len(signed), manifest["c2pa"])
        for file in signed:
            state, failures, _ = validate(file)
            assert state == "Trusted" and not failures, ("C2PA credential does not validate against classic/data/c2pa-ca.pem", file, state, failures)
        assert {"/obra/" + slug + "/" for slug in expected} <= set(credential_links), "an artwork page lacks its credentials link"
        for route, target in credential_links.items():
            assert target.startswith("https://naroagutierrezgil.com/images/"), (route, target)
            assert has_credentials(output / urlsplit(target).path.lstrip("/")), ("credentials link to an unsigned photo", route, target)
        assert any(re.fullmatch(rule["source"], "/images/x.jpg") and any(h["key"] == "Access-Control-Allow-Origin" for h in rule["headers"]) for rule in hosting["headers"]), "the verifier needs CORS on /images/"
    else:
        assert not credential_links, "credentials link without signed photos"
    # Ninguna redirección pública acaba en una ruta que el sitio no genera.
    for rule in hosting.get("redirects", []):
        destination = rule["destination"]
        if destination.startswith("/") and "$" not in destination:
            assert (output / destination.strip("/") / "index.html").is_file(), ("redirect to a missing page", rule["source"], destination)
    # Cloudflare Pages es una copia del sitio que sirve Vercel (AGENTS.md §14): su `_headers` y su `_redirects` dan, archivo a archivo, lo mismo que vercel.json.
    sys.path.insert(0, str(REPO / "tools"))
    import hosting_rules
    drift = hosting_rules.compare(output, hosting) + hosting_rules.compare_redirects(output, hosting)
    assert not drift, ("Cloudflare Pages no daría lo mismo que vercel.json", drift)
    print(f'PASS: {len(expected)} artworks, {len(manifest["canonical_routes"])} canonical pages, {len(checked_refs)} local references; headings, alt text, JSON-LD and image assets verified.')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=REPO / ".deploy")
    check(parser.parse_args().output.resolve())
