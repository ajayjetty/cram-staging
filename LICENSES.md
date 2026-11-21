# Third-party licences

Cram itself is MIT (see `LICENSE`). This file records what a licence check of the dependencies found, so nobody has to work it out again.

## How to run the check

```bash
pnpm run licences:check
```

It lists every installed package by licence and fails if any package is under a licence that is not on the allowed list (GPL, AGPL, LGPL, SSPL, a non-commercial licence, or no licence at all).

## Result on 2026-11-20 (788 packages)

| Licence | Packages |
|---|---|
| MIT (including MIT/X11, MIT AND ISC, MIT AND Zlib) | 635 |
| ISC | 64 |
| Apache-2.0 | 46 |
| BSD-3-Clause, BSD-2-Clause, BSD, 0BSD | 28 |
| Unlicense | 5 |
| BlueOak-1.0.0 | 2 |
| MPL-2.0 (`lightningcss`, a build tool, used unmodified) | 2 |
| CC-BY-4.0 (`caniuse-lite`, browser data used by the build) | 1 |
| Dual licensed, MIT chosen (`pizzip`, `jszip`) | 2 |
| Dual licensed, Apache-2.0 chosen (`dompurify`) | 1 |
| Not labelled in the package file, checked by hand | 2 |

No package is GPL-only, AGPL or LGPL.

Notes:

- `pizzip` and `jszip` are offered under "MIT or GPL-3.0". Cram uses them under MIT.
- `khroma` carries an MIT licence file. `buffers` (pulled in by `exceljs`) says MIT in its readme and has no licence field.
- **Video trim and ffmpeg.** No ffmpeg is installed with Cram. The prebuilt package that used to be a dependency is GPL-3.0 and was removed. Video trim, which is off unless `MEDIA_CLIPPING_ENABLED` is set, runs the machine's own `ffmpeg` as a separate process (`FFMPEG_BIN`, or `ffmpeg` on the PATH). If you install ffmpeg yourself, its licence applies to your copy of ffmpeg, not to Cram.
- **The headless browser.** `puppeteer` (Apache-2.0) downloads a Chromium build when you run `pnpm run browser:install`. It is only needed to turn a document into a PDF.
- **Fonts.** No font files are shipped. The web app loads its fonts from Google Fonts at run time (all under the SIL Open Font License). Remove the two `<link>` tags in `client/index.html` to use system fonts only.
- **Icons.** The icons in `client/public` were drawn for this project and are MIT like the rest.
