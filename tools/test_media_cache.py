"""Regresión de portadas renombradas al pasar de view-960 a view-960-q78."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from c2pa_sign import SIGNED_MARK, has_credentials
from media_cache import restore


class MediaCacheTest(unittest.TestCase):
    def test_only_current_jobs_are_restored_before_signing(self):
        # Simulamos la marca que cuenta el control, sin generar firmas ni usar claves.
        with TemporaryDirectory() as tmp:
            cache = Path(tmp) / "cache"
            media = Path(tmp) / "media"
            cache.mkdir()
            media.mkdir()
            stem = "obra-0123456789ab"
            old = cache / f"{stem}-view-960.webp"
            old.write_bytes(SIGNED_MARK)
            current = media / f"{stem}-view-960-q78.webp"
            width = media / f"{stem}-w1024.avif"
            cut = media / f"{stem}-mirada-thumb.webp"
            (cache / width.name).write_bytes(SIGNED_MARK + b"-width")
            (cache / cut.name).write_bytes(b"thumb")
            jobs = [current, width, cut]

            # Primer build: falta la nueva portada y la antigua comparte huella.
            self.assertEqual(restore(cache, jobs), 2)
            self.assertFalse(current.exists())
            current.write_bytes(SIGNED_MARK + b"-new")
            self.assertEqual(set(media.iterdir()), set(jobs))
            self.assertEqual({p for p in media.iterdir() if has_credentials(p)}, {current, width})
            self.assertEqual(width.read_bytes(), SIGNED_MARK + b"-width")
            self.assertEqual(old.read_bytes(), SIGNED_MARK)

            # Segundo build: coexisten las dos recetas en la caché.
            (cache / current.name).write_bytes(current.read_bytes())
            fresh = Path(tmp) / "fresh"
            fresh.mkdir()
            self.assertEqual(restore(cache, (fresh / p.name for p in jobs)), 3)
            self.assertEqual((fresh / current.name).read_bytes(), current.read_bytes())
            self.assertFalse((fresh / old.name).exists())


if __name__ == "__main__":
    unittest.main()
