import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SECTIONS } from './shared/screenshot-captions.js';
import { PROJECT_ROOT, SCREENSHOTS_DIR } from '../config/root.js';
import { BRAND } from '../config/brand.js';
import { PHONE_DEVICE, SCREENSHOT_PROJECTS } from './shared/e2e-env.js';

function esc(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function capturedOn(dir = SCREENSHOTS_DIR) {
  const times = Object.values(SCREENSHOT_PROJECTS)
    .map((project) => path.join(dir, project, 'manifest.json'))
    .filter((file) => fs.existsSync(file))
    .map((file) => {
      const { capturedAt } = JSON.parse(fs.readFileSync(file, 'utf8'));
      return capturedAt ? Date.parse(capturedAt) : fs.statSync(file).mtime.getTime();
    })
    .filter((time) => Number.isFinite(time));
  return new Date(Math.max(0, ...times)).toISOString().slice(0, 10);
}

function readManifest(dir, project) {
  const file = path.join(dir, project, 'manifest.json');
  if (!fs.existsSync(file)) return null;
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { ...manifest, shots: Array.isArray(manifest?.shots) ? manifest.shots : [] };
}

function card(shot, number, aspect) {
  return `
        <figure class="shot group overflow-hidden rounded-[14px] border border-[rgba(0,0,0,0.07)] bg-white shadow-bento-sm transition-[transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:shadow-bento-md" data-shot data-title="${esc(shot.title)}" data-text="${esc(shot.text)}">
          <a href="${esc(shot.href)}" target="_blank" rel="noopener" class="group relative block ${aspect} overflow-hidden rounded-t-[14px] border-b border-slate-200 bg-black/[0.06]">
            <img src="${esc(shot.href)}" alt="${esc(shot.title)}" loading="lazy"
              class="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-105" />
            <span class="pointer-events-none absolute left-2 top-[6px] rounded-pill bg-white/90 px-[7px] py-[2px] text-[11px] font-extrabold text-text backdrop-blur">${number}</span>
            <span class="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/[0.35] opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <span class="flex h-9 w-9 items-center justify-center rounded-full bg-white/[0.95] backdrop-blur shadow-[0_4px_16px_rgba(0,0,0,0.2)]">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="h-4 w-4 text-accent"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4.35-4.35M11 8v6M8 11h6" /></svg>
              </span>
            </span>
          </a>
          <figcaption class="px-4 py-3">
            <p class="text-sm font-medium">${esc(shot.title)}</p>
            <p class="mt-0.5 text-xs text-muted">${esc(shot.text)}</p>
          </figcaption>
        </figure>`;
}

function section(heading, intro, cards, grid) {
  return `
    <section class="mb-12">
      <h2 class="mb-1 text-lg font-semibold">${esc(heading)}</h2>
      <p class="mb-5 text-sm text-muted">${esc(intro)}</p>
      <div class="grid ${grid} gap-6">${cards.join('')}
      </div>
    </section>`;
}

export function build(dir = SCREENSHOTS_DIR) {
  const desktop = readManifest(dir, SCREENSHOT_PROJECTS.desktop);
  const mobile = readManifest(dir, SCREENSHOT_PROJECTS.mobile);
  if (!desktop && !mobile)
    throw new Error('no public/screenshots/*/manifest.json found; run `npm run screenshots` first');

  let number = 0;
  const sections = [];
  if (desktop) {
    for (const [key, meta] of Object.entries(SECTIONS)) {
      const shots = desktop.shots.filter((shot) => shot.section === key);
      if (!shots.length) continue;
      const cards = shots.map((shot) =>
        card({ ...shot, href: `${SCREENSHOT_PROJECTS.desktop}/${shot.file}` }, ++number, 'aspect-[16/10]'),
      );
      sections.push(section(meta.heading, meta.intro, cards, 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'));
    }
  }
  if (mobile) {
    const cards = mobile.shots.map((shot) =>
      card({ ...shot, href: `${SCREENSHOT_PROJECTS.mobile}/${shot.file}` }, ++number, 'aspect-[9/16]'),
    );
    sections.push(
      section(
        'On a phone',
        `The same screens at phone size (${PHONE_DEVICE}).`,
        cards,
        'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5',
      ),
    );
  }

  const lightbox = fs
    .readFileSync(path.join(PROJECT_ROOT, 'src', 'gallery', 'lightbox.html'), 'utf8')
    .replace(/^<!--.*-->\r?\n/, '');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(BRAND.name)} — Screenshots</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
  <link rel="stylesheet" href="gallery.css" />
</head>
<body class="bg-bg text-text antialiased">

  <header class="border-b border-slate-200 bg-white">
    <div class="mx-auto flex max-w-6xl items-center gap-3 px-6 py-8">
      <span class="grid h-11 w-11 flex-shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-[17px] text-white">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true" class="h-[19px] w-[19px]"><path d="M32 11C32 11 17 28.5 17 39a15 15 0 0 0 30 0C47 28.5 32 11 32 11Z" /></svg>
      </span>
      <div>
        <h1 class="text-2xl font-semibold">${esc(BRAND.name)}</h1>
        <p class="mt-0.5 text-sm text-muted">
          Screenshots of every screen, desktop and phone, taken by <code>npm run screenshots</code> with sample data and a stub OpenAI.
        </p>
      </div>
    </div>
  </header>

  <main class="mx-auto max-w-6xl px-6 py-10">
${sections.join('\n')}

  </main>

  <footer class="mt-8 border-t border-slate-200 bg-white">
    <div class="mx-auto max-w-6xl px-6 py-6 text-xs text-muted">
      Captured ${capturedOn(dir)}. Results come from a stub, not the real OpenAI API.
    </div>
  </footer>

${lightbox}
  <script src="gallery.js"></script>

</body>
</html>
`;
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  fs.copyFileSync(path.join(PROJECT_ROOT, 'src', 'gallery', 'gallery.js'), path.join(dir, 'gallery.js'));
  return number;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`public/screenshots/index.html: ${build()} shots`);
}
