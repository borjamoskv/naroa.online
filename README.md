# Naroa Gutiérrez Gil

Portfolio de la artista Naroa Gutiérrez Gil. La web pública es [naroagutierrezgil.com](https://naroagutierrezgil.com/).

Las reglas de trabajo y las invariantes del sitio están en [AGENTS.md](AGENTS.md). Si este archivo y `AGENTS.md` se contradicen, manda `AGENTS.md`.

## Cómo se genera el sitio

El Museo es un sitio estático. El generador `tools/build_immersive_site.py` crea las páginas en `.deploy/`, optimiza las imágenes y genera las tarjetas sociales, el catálogo público y los archivos para buscadores. La compilación trabaja con fuentes locales y no modifica los originales.

- `classic/data/` contiene el catálogo revisado, la serie Vaivenes, el recorrido, las exposiciones y los textos.
- `classic/immersive/` contiene la interfaz, la navegación y la música sintetizada en el navegador.
- `classic/images/` y `classic/assets/` contienen las fotografías, las fuentes y los recursos gráficos.
- `tools/build_i18n.py` genera las páginas en inglés (`/en/`) y euskera (`/eu/`) a partir de las páginas en castellano.

La [guía del Museo](classic/immersive/README.md) explica el recorrido y cómo mantener el catálogo.

## Requisitos

- Node 22 o posterior y `pnpm` (el repositorio lleva `pnpm-lock.yaml`).
- Python 3 con Pillow: `python3 -m pip install -r requirements.txt`. `c2pa-python` solo hace falta para firmar las fotos (AGENTS.md §12).

## Comandos

```bash
pnpm install --frozen-lockfile
```

| Comando | Qué hace |
| --- | --- |
| `pnpm dev` | Compila el Museo y lo sirve en `http://127.0.0.1:4173/` |
| `pnpm run build` | Genera el sitio completo en `.deploy/`. También disponible como `pnpm run build:site` |
| `pnpm run preview` | Sirve la última compilación en local |
| `pnpm run test:sources` | Comprueba la paridad de las fuentes del catálogo, sin compilar |
| `pnpm run test:site` | Fuentes del catálogo, sitio generado y suite JSDOM. Lee `.deploy/`: primero hay que compilar |
| `pnpm run test:lint` | Lint con oxlint |
| `pnpm test` | Tras compilar, comprueba el código, el despliegue, las páginas y las interacciones |
| `./deploy.sh --build-only` | Compila y comprueba el Museo sin publicar |

Los scripts y hojas de estilo del museo salen con un hash en el nombre, así que un cambio en `classic/immersive/` no se ve hasta recompilar.

### Probar el museo en paralelo

Usa una carpeta independiente para que dos compilaciones no compartan archivos de salida. Desde la raíz del proyecto, con las dependencias instaladas, ejecuta las tres comprobaciones sobre la misma versión.

```bash
salida="$(mktemp -d)" &&
pnpm run test:sources &&
python3 tools/build_immersive_site.py --output "$salida" &&
python3 tools/check_immersive_site.py --output "$salida" &&
node --max-old-space-size=4096 tools/test_immersive_dom.cjs --output "$salida"
```

Puedes reutilizar `$salida` en la misma terminal para aprovechar las imágenes ya optimizadas.

## Despliegue

- **Subir es desplegar.** Cada `git push` a `origin/master` lanza un despliegue de producción en Vercel, que compila con `./deploy.sh --build-only` y publica `.deploy/` (`vercel.json`).
- `./deploy.sh` publica el Museo desde esta máquina. Sube la copia de `.deploy/` a Cloudflare Pages si está disponible y publica el Museo en Vercel.
- La dirección anterior en Cloudflare Pages redirige todas las rutas a [naroagutierrezgil.com](https://naroagutierrezgil.com/) con un 301. Solo `./deploy.sh --redirect-legacy` actualiza esa redirección desde `infra/legacy-redirect/`.
- `pnpm run test:deploy` comprueba la separación de ambos destinos sin acceder a la red.
- El estado de un despliegue se mira con `npx vercel ls` y `npx vercel inspect <url>`, no sondeando el dominio público.

## Licencia y seguridad

Todos los derechos reservados; las condiciones están en [LICENSE.md](LICENSE.md). Para avisos de seguridad, [SECURITY.md](SECURITY.md).
