# Naroa · Immersive portfolio

The approved direction uses an artwork from edge to edge, scroll-linked parallax,
minimal navigation and optional artwork information. The same photographic
language carries through the artist profile, exhibitions, notebook, commissions
and contact pages.

## Source of truth

- `classic/data/catalogo.json`: the reviewed projects and their photographs.
- `classic/data/vaivenes.json`: the Vaivenes series. An entry already present in
  the main catalogue is not counted twice; the public catalogue is the union of
  both files.
- `classic/data/exhibitions.json`: the documented exhibitions and source links.

No totals are written by hand here: the build prints the number of artworks and
records it in `immersive/build-manifest.json`, and `tools/check_catalog_sources.py`
fails when the sources stop matching. The working rules and invariants live in
[`AGENTS.md`](../../AGENTS.md).
- `classic/data/blog.json`: the artist's notebook excerpts and original links. `posts` holds the six latest entries (hand-reviewed summaries and local posters); `archive` lists every older entry. Refresh it with `npm run sync:blog` (`--check` only reports): reviewed fields are kept, new entries are added. In the browser, `/cuaderno/` only adds entries published after the build; it never rewrites a reviewed card.

Source photographs, dates, descriptions and credits are retained. Entries whose
available image shows a drawing or a detail keep that qualification. No prices,
availability promises or sales claims are generated.

## Build and verify

```sh
python3 -m pip install -r tools/requirements-immersive.txt
pnpm install --frozen-lockfile
pnpm run build:site
pnpm run test:site
```

The build creates `.deploy/` without changing the reviewed source catalogue or
original images. It includes the existing canonical routes, all artwork pages,
the Vaivenes series, a searchable index, photo viewer, responsive editorial
pages, aliases, sitemap and a 404 page. Optimized derivatives and client assets
use content-based filenames. Original public image paths remain available.

The exhibition loads the current artwork and its neighbours rather than eagerly
decoding every photograph. Scroll uses the browser’s native vertical movement and inertia. A sticky
full-screen stage follows real document scroll position, with no wheel
prevention, gesture lock, forced settling or separate animation loop.
Each work has 110svh of native scroll travel, giving transitions more room.
Only the visible pair receives animation style updates and compositor hints.
Depth movement remains inside the scaled image bounds, so masked reveals cannot
expose its edges. Opening and closing panels preserves the exact fractional
scroll position; vertical keyboard scrolling stays native.
Nearby arrow navigation scrolls smoothly; direct catalogue selections jump
to the selected artwork. Touch, browser zoom, Page Down and the scrollbar
remain native. Feathered diagonal and lateral reveals use smooth endpoint easing, deeper
opposing image movement and a transient oversized title. Three selected pairs
(Marilyn/Rara Avis, Johnny/RockaGipsy and Berto/Buenafuente) zoom into measured
pupil positions, align both eyes at the same viewport point and dissolve into
the next portrait before opening its framing. Coordinates account for each
image’s cover crop and responsive focal position. Photographs are unmodified.
The artist profile adds a sticky, native portrait sequence and a continuous
exhibition of the whole catalogue. The camera
moves into Naroa’s monocle eye after her brief photographic wink, dissolves into
the eye of her Rara Avis self-portrait and opens into its full-screen framing.
Both pupils share a camera axis and a rendered iris diameter throughout the
crossfade. A single logarithmic camera-distance curve keeps advancing throughout
the dissolve. The iris grows beyond the viewport, reaching at least 2.4 times its
short side and covering its diagonal after the match; a quintic turn then opens the next portrait with continuous
velocity and acceleration. The same camera pass drives Naroa and the eight
subsequent eye matches, with no frozen close-up or reset between photographs.
Artwork captions and controls fade away during each eye pass and return as the
next framing opens. Coordinates account
for each image’s cover crop, including mobile framing. High-resolution source
derivatives support the close-up. The artwork link appears only at the end;
its invisible state is inert. Slow image loading cannot dissolve to a blank
frame. There is no timer, wheel interception or route change. Scrolling back
retraces the whole sequence. The same Rara Avis element starts the exhibition at the exact same framing;
there is no stage hand-off, page navigation or reset. Eight further eye matches
join Rara Avis, Marilyn, Amy, Johnny, RockaGipsy, Berto, Buena Fuente, James and
Elene. The other works use continuous depth dissolves with matching endpoint
poses. Every reviewed work appears exactly once, with the current title, count,
artwork link, native arrow navigation and a direct biography shortcut. The index
selects a work within the same artist-page scroll. Only the current image and its
neighbours are retained; an undecoded pair keeps the last painted frame visible.
Reduced motion collapses the sequence to the original static portrait.
Editorial sections reveal once as they enter the viewport; menus and images
respond to interaction. Reduced-motion preferences disable these enhancements. Arrow controls, keyboard navigation, a complete-image view
and a reduced-motion alternative remain available. Native dialogs manage focus
for the menu, catalogue, artwork details and photo viewer.

`deploy.sh --build-only` assembles the immersive portfolio and the existing React
laboratory. The public portfolio deployment uses `.deploy/`; the laboratory
continues to use `dist/`. The Cloudflare and Vercel project identities are kept.

## Optional soundtrack

The soundtrack control plays, pauses and resumes the piece of the current month: twelve original
pieces for piano, trombones and tape delays, one per month («Apirila» is April's). `soundscape.js` holds both the engine (`window.NAROA_SCORE`) and its
site wiring (`window.NAROA_SOUND`). Everything is synthesised with Web Audio: no audio
file is downloaded and no `AudioContext` exists before the visitor's gesture.

There is no visual sound card. The button names the next action and changes between
play and pause icons through `data-state` (`off`, `loading`, `playing`); `[data-sound-status]` only shows a
plain notice when the browser blocks playback, and the control stays retryable.

The music fades out when the tab is hidden and returns when it is visible again,
unless the visitor stopped it. If it was playing on the previous page it resumes
with the first gesture on the next one. The camera reports the artwork on screen
through `NAROA_SOUND.frame({slug, …})`; while `game-over` is on screen the piece
keeps its pulse but plays no notes.

`tools/experimental/soundtrack-demo.html` is a listening page with volume, melody
intensity and a jump to the bridge.

## Wink animation asset

The built-in ImageGen tool produced `classic/images/sobre-mi/naroa-monoculo-guino.png`
as an animation variant of the original portrait. The site blends only a small,
feathered region around the monocle eye; the original remains the base image.

Final prompt (built-in tool, not CLI):

> Use case: identity-preserve. Edit target: the supplied black-and-white photograph of Naroa wearing a top hat and a painted monocle. Asset type: a single matching animation frame for an existing website portrait. Change ONLY the eye inside the painted monocle (the eye on the LEFT SIDE OF THE IMAGE): make that eye fully closed in a natural, playful wink, with a realistic closed upper eyelid and eyelashes. The other eye stays open exactly as photographed. Preserve the exact pixel framing, aspect ratio, face location, facial identity, neutral mouth, lighting, grain, monochrome tones, top hat, hair, hand, paintbrush, painted monocle, chain, signs and background. No camera movement, no crop, no face reshaping, no retouching or beautification. The closed eyelid must look photographic, not drawn or graphic. Return the full photograph at its original composition with only that single eyelid closed. This will be blended over the existing photo to create a short scroll-driven wink, so the monocle and eye corners must remain in exactly the same positions.
