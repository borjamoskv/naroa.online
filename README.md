# Naroa Gutiérrez Gil

Portfolio de la artista Naroa Gutiérrez Gil. La web pública es [naroagutierrezgil.com](https://naroagutierrezgil.com/).

Las reglas de trabajo y las invariantes del sitio están en [AGENTS.md](AGENTS.md). Si este archivo y `AGENTS.md` se contradicen, manda `AGENTS.md`.

## Web pública y código histórico

| | El Museo | El Lab retirado |
| --- | --- | --- |
| Qué es | El portfolio inmersivo: la web pública | Galería 3D conservada para uso local |
| Fuentes | `classic/data/` y `classic/immersive/` | `src/` |
| Se compila con | `tools/build_immersive_site.py` (Python y Pillow) | Vite (React, TypeScript, Three.js) |
| Salida | `.deploy/` | `dist/` |

El museo es un sitio estático: el generador lee el catálogo revisado, escribe una página por ruta, optimiza las imágenes y, al final, `tools/build_i18n.py` crea las copias en inglés (`/en/`) y euskera (`/eu/`). No hay servidor ni llamadas de red durante la compilación.

Las dos superficies comparten el catálogo de obras. El control `tools/check_catalog_sources.py` falla si `classic/data/catalogo.json`, `classic/data/journey.json` y `src/artworks.ts` dejan de coincidir.

```mermaid
flowchart LR
    datos["classic/data/*.json"] --> gen["tools/build_immersive_site.py"]
    inm["classic/immersive/ (app.js, app.css, soundscape.js, journey.js)"] --> gen
    gen --> i18n["tools/build_i18n.py"]
    i18n --> deploy[".deploy/"]
    datos --> vite["Vite"]
    src["src/"] --> vite
    vite --> dist["dist/"]
```

## Requisitos

- Node 22 o posterior y `pnpm` (el repositorio lleva `pnpm-lock.yaml`).
- Python 3 con Pillow: `python3 -m pip install -r requirements.txt`. `c2pa-python` solo hace falta para firmar las fotos (AGENTS.md §12).

## Comandos

```bash
pnpm install
```

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Servidor de desarrollo del lab (Vite) |
| `pnpm run build` | Compila el lab en `dist/` |
| `pnpm run build:site` | Genera el museo en `.deploy/`. Tarda varios minutos: optimiza todas las imágenes |
| `pnpm run test:sources` | Comprueba la paridad de las fuentes del catálogo, sin compilar |
| `pnpm run test:site` | Fuentes del catálogo, sitio generado y suite JSDOM. Lee `.deploy/`: primero hay que compilar |
| `pnpm run test:lint` | Lint con oxlint |
| `pnpm test` | Lint, tipos y `test:site` |
| `./deploy.sh --build-only` | Compila y comprueba el Museo sin publicar |

Los scripts y hojas de estilo del museo salen con un hash en el nombre, así que un cambio en `classic/immersive/` no se ve hasta recompilar.

### Probar el museo en paralelo

Usa una carpeta distinta de `.deploy/` para que la compilación no escriba en `public/` ni en `classic/images/social/`. Desde la raíz del proyecto, con las dependencias instaladas, ejecuta las tres comprobaciones sobre la misma versión.

```bash
salida="$(mktemp -d)" &&
pnpm run test:sources &&
python3 tools/build_immersive_site.py --output "$salida" &&
python3 tools/check_immersive_site.py --output "$salida" &&
node --max-old-space-size=4096 tools/test_immersive_dom.cjs --output "$salida"
```

Puedes reutilizar `$salida` en la misma terminal para aprovechar las imágenes ya optimizadas. La compilación habitual en `.deploy/` mantiene la sincronización con el lab.

## Despliegue

- **Subir es desplegar.** Cada `git push` a `origin/master` lanza un despliegue de producción en Vercel, que compila con `./deploy.sh --build-only` y publica `.deploy/` (`vercel.json`).
- `./deploy.sh` publica el Museo desde esta máquina. Sube la copia de `.deploy/` a Cloudflare Pages si está disponible y publica el Museo en Vercel. El comando no compila ni publica la antigua galería de `dist/`.
- La dirección anterior en Cloudflare Pages redirige todas las rutas a [naroagutierrezgil.com](https://naroagutierrezgil.com/) con un 301. Solo `./deploy.sh --redirect-legacy` actualiza esa redirección desde `infra/legacy-redirect/`. Las opciones antiguas `--lab` y `--3d` se rechazan.
- `bash scripts/test_deploy_lab.sh` comprueba la separación de ambos destinos sin acceder a la red.
- El estado de un despliegue se mira con `npx vercel ls` y `npx vercel inspect <url>`, no sondeando el dominio público.

## Carpetas heredadas

`live-site/`, `museum/` y `tools/build_museum_site.py` son versiones anteriores del sitio. No intervienen en la compilación ni en el despliegue actuales.

## Licencia y seguridad

Todos los derechos reservados; las condiciones están en [LICENSE.md](LICENSE.md). Para avisos de seguridad, [SECURITY.md](SECURITY.md).
