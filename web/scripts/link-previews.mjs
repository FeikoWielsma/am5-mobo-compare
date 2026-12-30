/**
 * Chat apps and forums do not run JavaScript, so they only see the HTML a URL
 * returns. After the build, give every board its own copy of index.html with a
 * title, summary and photo. compare.html is a Caddy template that fills in the
 * names of the boards in ?ids=.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const site = (process.env.SITE_URL || 'https://am5mobo.razortek.nl').replace(/\/$/, '');
const buildDir = join(import.meta.dirname, '..', 'build');
const index = readFileSync(join(buildDir, 'index.html'), 'utf8');
const boards = JSON.parse(readFileSync(join(buildDir, 'data', 'boards.json'), 'utf8'));

const escape = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function tags({ title, description, path, image }) {
  const lines = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    '<meta property="og:site_name" content="AM5 DB">',
    '<meta property="og:type" content="website">',
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:url" content="${site}${path}">`,
    `<meta property="og:image" content="${site}${image}">`,
    `<meta name="twitter:card" content="${image === '/icon-512.png' ? 'summary' : 'summary_large_image'}">`
  ];
  return lines.join('\n\t\t');
}

function page(meta) {
  const html = index.replace(/<title>.*?<\/title>/s, () => tags(meta));
  if (html === index) throw new Error('index.html has no <title> to replace');
  return html;
}

function summary(board) {
  const t = board.typed;
  const has = (value) => value && value !== '-' && value !== 'None';
  return [
    `${board.chipset} ${board.form_factor}`,
    has(t.vrm_phases?.raw) && `${t.vrm_phases.raw} VRM`,
    t.m2_total?.total && `${t.m2_total.total} M.2`,
    has(t.lan_controllers) && t.lan_controllers,
    has(t.wireless) && !/no card/i.test(t.wireless) && t.wireless,
    t.usb_total && `${t.usb_total} rear USB ports`
  ]
    .filter(Boolean)
    .join(' · ');
}

const photo = (board) =>
  [board.typed.board_image, board.typed.rear_io_image].find((url) => url?.startsWith('/')) || '/icon-512.png';

mkdirSync(join(buildDir, 'board'), { recursive: true });
const names = {};
for (const board of boards) {
  const name = `${board.brand} ${board.model}`;
  names[board.id] = { name: escape(name), image: photo(board) };
  writeFileSync(
    join(buildDir, 'board', `${board.id}.html`),
    page({ title: escape(name), description: escape(summary(board)), path: `/board/${board.id}`, image: photo(board) })
  );
}

// Only names and photos from this file reach the page, so nothing from the URL is echoed back.
writeFileSync(join(buildDir, 'data', 'names.json'), JSON.stringify(names));

if (index.includes('{{')) throw new Error('index.html contains "{{", which Caddy would read as a template');
const setup =
  '{{- $names := readFile "data/names.json" | fromJson -}}' +
  '{{- $found := list -}}{{- $image := "/icon-512.png" -}}' +
  '{{- range (.Req.URL.Query.Get "ids" | splitList ",") -}}' +
  '{{- if and (hasKey $names .) (lt (len $found) 10) -}}{{- $board := get $names . -}}{{- if not $found -}}{{- $image = $board.image -}}{{- end -}}{{- $found = append $found $board.name -}}{{- end -}}' +
  '{{- end -}}';
const title = '{{if $found}}{{join " vs " $found}}{{else}}Compare AM5 motherboards{{end}}';
writeFileSync(
  join(buildDir, 'compare.html'),
  setup +
    page({
      title,
      description: 'VRM, M.2, PCIe, USB and networking side by side.',
      path: '/compare',
      image: '{{$image}}'
    })
);

writeFileSync(
  join(buildDir, 'index.html'),
  page({
    title: 'AM5 motherboard database',
    description: `Search and compare ${boards.length} AMD AM5 motherboards by VRM, M.2, PCIe, USB and networking.`,
    path: '/',
    image: '/icon-512.png'
  })
);
console.log(`Link previews written for ${boards.length} boards`);
