#!/usr/bin/env python3
"""Restaura por nombre exacto y guarda las variantes de imagen de la compilación.

Uso: media_cache.py <compilación> <caché>

`deploy.sh` lo llama en Vercel tras compilar: copia a la caché (con enlaces duros
si se puede) cada archivo de `<compilación>/immersive/media/` cuyo nombre aparece
en algún HTML, JS, CSS, JSON o XML de la compilación, y las variantes por ancho
(`-w1024.avif`…) de una `-view.webp` citada, que el navegador compone a partir de
ella. Lo que nadie cita no se guarda: la caché no crece con fotos retiradas ni
conserva la versión anterior de una variante que cambió de receta y de nombre
(`-view-3468.webp` → `-view-3468-q80.webp`).
"""
import os
import re
import shutil
import sys
from pathlib import Path

TEXT = {".html", ".js", ".css", ".json", ".xml", ".txt", ".webmanifest"}
NAME = re.compile(r"/immersive/media/([\w.\-]+)")
HASH = re.compile(r"-([0-9a-f]{12})(?=-|\.)")
WIDTH = re.compile(r"-w\d+\.(?:webp|avif)$")


def restore(cache, destinations):
    """Solo las variantes solicitadas. Una receta obsoleta puede llevar firma C2PA."""
    restored = 0
    for dest in destinations:
        src = cache / dest.name
        if not dest.exists() and src.is_file() and not src.is_symlink():
            # La firma posterior puede modificar la copia, nunca la entrada de caché.
            shutil.copy2(src, dest)
            restored += 1
    return restored


def main(output, cache):
    media = output / "immersive" / "media"
    cited = set()
    for path in output.rglob("*"):
        if path.suffix in TEXT and path.is_file():
            cited.update(NAME.findall(path.read_text(errors="ignore")))
    cache.mkdir(parents=True, exist_ok=True)
    views = {m.group(1) for name in cited if name.endswith("-view.webp") for m in [HASH.search(name)] if m}
    kept = 0
    for src in sorted(media.iterdir()) if media.is_dir() else []:
        name = src.name
        m = HASH.search(name)
        if not src.is_file() or (name not in cited and not (m and WIDTH.search(name) and m.group(1) in views)):
            continue
        dest = cache / name
        try:
            os.link(src, dest)
        except OSError:
            shutil.copy2(src, dest)
        kept += 1
    total = sum(1 for p in media.iterdir() if p.is_file()) if media.is_dir() else 0
    print(f"Caché de imágenes: {kept} de {total} variantes guardadas para el próximo build")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
