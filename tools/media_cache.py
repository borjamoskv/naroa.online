#!/usr/bin/env python3
"""Guarda en una caché las variantes de imagen de una compilación.

Uso: media_cache.py <compilación> <caché>

`deploy.sh` lo llama en Vercel tras compilar: copia a la caché (con enlaces duros
si se puede) cada archivo de `<compilación>/immersive/media/`. El generador deja
ahí solo las variantes que la compilación usa, y cada nombre lleva la huella de
su fuente y de sus ajustes (`media_key` en build_immersive_site.py): una foto
retirada o una variante codificada con otros ajustes ya no está en la carpeta,
así que la caché ni crece ni devuelve un archivo antiguo con el nombre de uno nuevo.
"""
import os
import shutil
import sys
from pathlib import Path


def main(output, cache):
    media = output / "immersive" / "media"
    cache.mkdir(parents=True, exist_ok=True)
    kept = 0
    for src in sorted(media.iterdir()) if media.is_dir() else []:
        if not src.is_file():
            continue
        dest = cache / src.name
        try:
            os.link(src, dest)
        except OSError:
            shutil.copy2(src, dest)
        kept += 1
    print(f"Caché de imágenes: {kept} variantes guardadas para el próximo build")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
