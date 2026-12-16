'use strict';

/* ---------- Konfigurācija ---------- */
const DATA_URL = 'data.json';
const LS_ITEMS = 'lietas.items';        // lokālās (vēl nepublicētās) izmaiņas
const LS_IMAGES = 'lietas.images.v1';   // Wikipedia attēlu kešs
const LS_EDIT = 'lietas.editMode';      // vai rādīt labošanas pogas
const WIKI_API = 'https://en.wikipedia.org/w/api.php';
const DAY = 86400000;
const YEAR = 365.2425 * DAY;
const LANE_H = 44;

/* ---------- Stāvoklis ---------- */
let items = [];
let imageCache = JSON.parse(localStorage.getItem(LS_IMAGES) || '{}');
const hiddenCats = new Set();
let editingIndex = null;

const $ = (sel) => document.querySelector(sel);
const today = () => new Date(new Date().toDateString());
const parseDate = (s) => (s ? new Date(s + 'T00:00:00') : null);
const fmtDate = (s) => (s ? parseDate(s).toLocaleDateString('lv-LV') : 'šodien');

function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'style') for (const [sk, sv] of Object.entries(v)) n.style.setProperty(sk.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), sv);
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) n.append(c);
  return n;
}

/* ---------- Krāsas pēc kategorijas ---------- */
function categoryHue(cat) {
  let h = 0;
  for (const ch of cat) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function duration(a, b) {
  const months = Math.max(0, ((parseDate(b) || today()) - parseDate(a)) / (DAY * 30.44));
  const y = Math.floor(months / 12), m = Math.round(months % 12);
  return [y ? `${y} g.` : '', m ? `${m} mēn.` : ''].join(' ').trim() || 'mazāk par mēnesi';
}

/* ---------- Dati ---------- */
async function load() {
  const local = localStorage.getItem(LS_ITEMS);
  if (local) {
    items = JSON.parse(local).map(normalize);
    $('#banner').hidden = false;
  } else {
    const res = await fetch(DATA_URL, { cache: 'no-cache' });
    items = (await res.json()).items.map(normalize);
  }
  render();
  loadImages();
}

function persist() {
  localStorage.setItem(LS_ITEMS, JSON.stringify(items));
  $('#banner').hidden = false;
}

// Lietai var būt vairākas ēras (piem. Kambodžā → Latvijā). Atmiņā start/end vienmēr
// ir visas lietas sākums un beigas, bet eras – posmu saraksts (tikai ja to ir vairāk par 1).
function normalize(it) {
  const out = { ...it };
  if (Array.isArray(it.eras) && it.eras.length) {
    out.eras = it.eras.map((e) => ({ start: e.start, end: e.end || null, ...(e.note ? { note: e.note } : {}) }))
      .sort((a, b) => a.start.localeCompare(b.start));
    out.start = out.eras[0].start;
    out.end = out.eras[out.eras.length - 1].end;
    if (out.eras.length === 1) {
      if (!out.note && out.eras[0].note) out.note = out.eras[0].note;
      delete out.eras;
    }
  } else delete out.eras;
  return out;
}

const erasOf = (it) => it.eras || [{ start: it.start, end: it.end }];

function cleanItem(it) {
  it = normalize(it);
  const out = { category: it.category, name: it.name };
  if (it.eras) out.eras = it.eras;
  else Object.assign(out, { start: it.start, end: it.end || null });
  for (const k of ['note', 'wiki', 'image']) if (it[k]) out[k] = it[k];
  return out;
}

function exportJson() {
  return '{\n "items": [\n' + items.map((i) => '  ' + JSON.stringify(cleanItem(i))).join(',\n') + '\n ]\n}\n';
}

/* ---------- Wikipedia attēli (tikai brīvi licencēti) ---------- */
async function wikiQuery(params) {
  const url = new URL(WIKI_API);
  Object.entries({ format: 'json', origin: '*', formatversion: 2, ...params })
    .forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url);
  if (!res.ok) throw new Error('Wikipedia ' + res.status);
  return res.json();
}

async function loadImages() {
  const missing = [...new Set(items.map((i) => i.wiki).filter((t) => t && !(t in imageCache)))];
  for (let i = 0; i < missing.length; i += 50) {
    const batch = missing.slice(i, i + 50);
    try {
      const data = await wikiQuery({
        action: 'query', prop: 'pageimages', piprop: 'thumbnail', pithumbsize: 320,
        pilicense: 'free', pilimit: 50, redirects: 1, titles: batch.join('|'),
      });
      // sākotnējais nosaukums → normalizēts → pāradresēts
      const alias = {};
      for (const n of data.query.normalized || []) alias[n.from] = n.to;
      for (const r of data.query.redirects || []) alias[r.from] = r.to;
      const thumbs = {};
      for (const p of data.query.pages || []) thumbs[p.title] = p.thumbnail ? p.thumbnail.source : '';
      for (const t of batch) {
        let k = t;
        for (let n = 0; n < 3 && alias[k]; n++) k = alias[k];
        imageCache[t] = thumbs[k] || '';
      }
    } catch (e) {
      console.warn('Neizdevās ielādēt attēlus', e);
      return;
    }
  }
  localStorage.setItem(LS_IMAGES, JSON.stringify(imageCache));
  if (missing.length) render();
}

const imageFor = (it) => it.image || (it.wiki && imageCache[it.wiki]) || '';

/* ---------- Filtrēšana ---------- */
function visibleItems() {
  const q = $('#search').value.trim().toLowerCase();
  const onlyActive = $('#onlyActive').checked;
  return items
    .map((it, index) => ({ ...it, index }))
    .filter((it) => !hiddenCats.has(it.category))
    .filter((it) => !onlyActive || !it.end)
    .filter((it) => !q || `${it.name} ${it.category} ${it.note || ''} ${erasOf(it).map((e) => e.note || '').join(' ')}`.toLowerCase().includes(q));
}

function categories() {
  return [...new Set(items.map((i) => i.category))];
}

/* ---------- Zīmēšana ---------- */
function renderChips() {
  const box = $('#chips');
  box.replaceChildren(...categories().map((cat) => {
    const count = items.filter((i) => i.category === cat && !i.end).length;
    return el('button', {
      class: 'chip' + (hiddenCats.has(cat) ? ' off' : ''),
      style: { '--hue': categoryHue(cat) },
      title: 'Klikšķis – paslēpt/rādīt. Dubultklikšķis – rādīt tikai šo.',
      onclick: () => { hiddenCats.has(cat) ? hiddenCats.delete(cat) : hiddenCats.add(cat); render(); },
      ondblclick: () => { categories().forEach((c) => hiddenCats.add(c)); hiddenCats.delete(cat); render(); },
    }, cat, el('span', { class: 'count' }, String(count)));
  }));
  $('#categoryList').replaceChildren(...categories().map((c) => el('option', { value: c })));
}

function render() {
  renderChips();
  const pxPerYear = +$('#zoom').value;
  const list = visibleItems();
  const host = $('#timeline');
  const keepScroll = host.scrollLeft, wasAtEnd = host.scrollLeft + host.clientWidth >= host.scrollWidth - 4;

  if (!items.length) { host.replaceChildren(el('p', { class: 'empty' }, 'Nav datu.')); return; }

  const firstYear = Math.min(...items.map((i) => parseDate(i.start).getFullYear()));
  const lastYear = today().getFullYear() + 1;
  const t0 = new Date(firstYear, 0, 1);
  const x = (d) => ((d - t0) / YEAR) * pxPerYear;
  const width = (lastYear - firstYear) * pxPerYear;

  // Laika ass
  const axis = el('div', { class: 'axis', style: { width: width + 'px' } });
  for (let y = firstYear; y < lastYear; y++) {
    axis.append(el('span', { class: 'year', style: { left: x(new Date(y, 0, 1)) + 'px', width: pxPerYear + 'px' } }, String(y)));
  }

  const rows = [];
  for (const cat of categories()) {
    const catItems = list.filter((i) => i.category === cat).sort((a, b) => a.start.localeCompare(b.start));
    if (!catItems.length) continue;
    // Joslu izkārtojums: pārklājošās lietas liek atsevišķās joslās
    const laneEnds = [];
    const hue = categoryHue(cat);
    const bars = catItems.map((it) => {
      const s = parseDate(it.start), e = parseDate(it.end) || today();
      const left = x(s), w = Math.max(x(e) - left, 8);
      let lane = laneEnds.findIndex((end) => end <= left);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = left + w + 2;
      const img = imageFor(it);
      const multi = !!it.eras;
      const segs = multi ? it.eras.map((era, i) => {
        const sl = x(parseDate(era.start)) - left;
        const sw = Math.max(x(parseDate(era.end) || today()) - left - sl, 4);
        return el('span', {
          class: 'seg' + (era.end ? '' : ' ongoing') + (i === 0 ? ' first' : ''),
          style: { left: sl + 'px', width: sw + 'px' },
        }, era.note ? el('small', { class: 'seg-note' }, era.note) : null);
      }) : null;
      const eraText = multi ? '\n' + it.eras.map((e) => `• ${fmtDate(e.start)} – ${fmtDate(e.end)}${e.note ? ': ' + e.note : ''}`).join('\n') : '';
      return el('button', {
        class: 'bar' + (it.end ? '' : ' ongoing') + (img ? ' has-img' : '') + (multi ? ' multi' : ''),
        style: { left: left + 'px', width: w + 'px', top: lane * LANE_H + 4 + 'px', '--hue': hue },
        title: `${it.name}${it.note ? '\n' + it.note : ''}\n${fmtDate(it.start)} – ${fmtDate(it.end)} (${duration(it.start, it.end)})${eraText}`,
        onclick: () => showDetail(it.index),
      }, segs, el('span', { class: 'inner' }, img ? el('img', { src: img, alt: '', loading: 'lazy' }) : null,
        el('span', { class: 'text' }, el('span', { class: 'name' }, it.name), it.note ? el('small', { class: 'note' }, it.note) : null)));
    });
    rows.push(el('div', { class: 'row' },
      el('div', { class: 'label', style: { '--hue': hue } }, cat),
      el('div', { class: 'track', style: { width: width + 'px', height: laneEnds.length * LANE_H + 8 + 'px', backgroundSize: pxPerYear + 'px 100%' } }, bars),
    ));
  }

  const todayLine = el('div', { class: 'today', style: { left: `calc(var(--label-w) + ${x(today())}px)` } });
  host.replaceChildren(
    el('div', { class: 'grid', style: { width: `calc(var(--label-w) + ${width}px)` } },
      el('div', { class: 'row axis-row' }, el('div', { class: 'label corner' }, `${list.length} lietas`), axis),
      rows.length ? rows : el('p', { class: 'empty' }, 'Nekas neatbilst filtram.'),
      todayLine,
    ),
  );
  host.scrollLeft = wasAtEnd || !keepScroll ? host.scrollWidth : keepScroll;
}

/* ---------- Detaļu panelis ---------- */
function showDetail(index) {
  const it = items[index];
  const img = imageFor(it);
  const panel = $('#detail');
  panel.style.setProperty('--hue', categoryHue(it.category));
  panel.replaceChildren(...[
    el('button', { class: 'close', 'aria-label': 'Aizvērt', onclick: hideDetail }, '×'),
    img ? el('img', { class: 'hero', src: img, alt: it.name }) : el('div', { class: 'hero placeholder' }, it.name[0]),
    el('div', { class: 'cat' }, it.category),
    el('h2', {}, it.name),
    el('p', { class: 'dates' }, `${fmtDate(it.start)} – ${fmtDate(it.end)}`, el('br'), duration(it.start, it.end)),
    it.note ? el('p', { class: 'note' }, it.note) : null,
    it.eras ? el('ol', { class: 'eras' }, it.eras.map((e) => el('li', {},
      el('b', {}, `${fmtDate(e.start)} – ${fmtDate(e.end)}`), ` (${duration(e.start, e.end)})`,
      e.note ? el('div', {}, e.note) : null))) : null,
    it.wiki ? el('p', { class: 'credit' },
      el('a', { href: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(it.wiki.replace(/ /g, '_')), target: '_blank', rel: 'noopener' }, `Wikipedia: ${it.wiki} ↗`),
      img && !it.image ? el('small', {}, ' Attēls no Wikimedia Commons (brīva licence).') : null) : null,
    el('div', { class: 'actions edit-only' }, el('button', { class: 'primary', onclick: () => openEditor(index) }, 'Labot')),
  ].filter(Boolean));
  panel.hidden = false;
}
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 1800);
}

function hideDetail() { $('#detail').hidden = true; }

/* ---------- Ievades forma ---------- */
function openEditor(index = null) {
  editingIndex = index;
  const f = $('#editorForm');
  f.reset();
  $('#wikiResults').replaceChildren();
  const it = index == null ? { start: new Date().toISOString().slice(0, 10), end: null } : items[index];
  $('#editorTitle').textContent = index == null ? 'Jauna lieta' : 'Labot lietu';
  for (const k of ['category', 'name', 'note', 'wiki', 'image']) f.elements[k].value = it[k] || '';
  $('#eras').replaceChildren();
  for (const era of erasOf(it)) addEraRow(era);
  $('#deleteBtn').hidden = index == null;
  $('#editor').showModal();
}

function addEraRow(era = {}) {
  const box = $('#eras');
  const prev = box.lastElementChild;
  if (!era.start && prev) {
    // Jaunā ēra sākas tur, kur beidzas iepriekšējā (vai šodien, ja tā vēl turpinās)
    const prevEnd = prev.querySelector('[data-k=end]');
    if (!prevEnd.value) prevEnd.value = new Date().toISOString().slice(0, 10);
    era = { start: prevEnd.value };
  }
  const row = el('div', { class: 'era-row' },
    el('label', {}, 'Sākums', el('input', { type: 'date', 'data-k': 'start', value: era.start || '' })),
    el('label', {}, 'Beigas', el('input', { type: 'date', 'data-k': 'end', value: era.end || '', title: 'Tukšs = joprojām lietoju' })),
    el('label', { class: 'era-note' }, 'Kur / kā', el('input', { 'data-k': 'note', value: era.note || '', placeholder: 'piem. Kambodžā' })),
    el('button', { type: 'button', class: 'era-del', title: 'Noņemt ēru', onclick: () => { row.remove(); updateEraRows(); } }, '×'),
  );
  box.append(row);
  updateEraRows();
}

function updateEraRows() {
  const box = $('#eras');
  box.classList.toggle('multi', box.children.length > 1);
}

function readEras() {
  return [...$('#eras').children].map((row) => {
    const v = (k) => row.querySelector(`[data-k=${k}]`).value.trim();
    return { start: v('start'), end: v('end') || null, note: v('note') };
  }).filter((e) => e.start || e.end);
}

function saveEditor() {
  const f = $('#editorForm').elements;
  const eras = readEras().sort((a, b) => a.start.localeCompare(b.start));
  if (!eras.length || eras.some((e) => !e.start)) { alert('Katrai ērai vajag sākuma datumu.'); return false; }
  if (eras.some((e) => e.end && e.end < e.start)) { alert('Beigu datums ir pirms sākuma.'); return false; }
  if (eras.some((e, i) => i && eras[i - 1].end && e.start < eras[i - 1].end)) { alert('Ēras pārklājas – nākamā ēra nevar sākties pirms iepriekšējās beigām.'); return false; }
  if (eras.slice(0, -1).some((e) => !e.end)) { alert('Tikai pēdējā ēra var būt bez beigu datuma (joprojām lietoju).'); return false; }
  const it = normalize(cleanItem({
    category: f.category.value.trim(), name: f.name.value.trim(), eras,
    note: f.note.value.trim(), wiki: f.wiki.value.trim(), image: f.image.value.trim(),
  }));
  if (editingIndex == null) items.push(it); else items[editingIndex] = it;
  persist();
  render();
  loadImages();
  if (editingIndex != null) showDetail(editingIndex);
  return true;
}

async function wikiSearch() {
  const f = $('#editorForm').elements;
  const q = f.wiki.value.trim() || f.name.value.trim();
  const box = $('#wikiResults');
  if (!q) return;
  box.replaceChildren(el('p', {}, 'Meklē…'));
  try {
    const data = await wikiQuery({
      action: 'query', generator: 'search', gsrsearch: q, gsrlimit: 8,
      prop: 'pageimages|description', piprop: 'thumbnail', pithumbsize: 120, pilicense: 'free',
    });
    const pages = (data.query?.pages || []).sort((a, b) => a.index - b.index);
    box.replaceChildren(...(pages.length ? pages.map((p) => el('button', {
      type: 'button', class: 'wiki-hit',
      onclick: () => { f.wiki.value = p.title; if (p.thumbnail) imageCache[p.title] = p.thumbnail.source; box.replaceChildren(); },
    }, p.thumbnail ? el('img', { src: p.thumbnail.source, alt: '' }) : el('span', { class: 'noimg' }, '—'),
      el('span', {}, el('b', {}, p.title), el('br'), el('small', {}, p.description || '')))) : [el('p', {}, 'Nekas netika atrasts.')]));
  } catch (e) {
    box.replaceChildren(el('p', {}, 'Wikipedia nav pieejama: ' + e.message));
  }
}

/* ---------- Notikumi ---------- */
document.addEventListener('DOMContentLoaded', () => {
  // Labošanas režīms: 3 klikšķi uz virsraksta to ieslēdz/izslēdz (atceras šajā pārlūkā)
  const setEditMode = (on) => {
    document.body.classList.toggle('edit-mode', on);
    if (on) localStorage.setItem(LS_EDIT, '1'); else localStorage.removeItem(LS_EDIT);
  };
  setEditMode(!!localStorage.getItem(LS_EDIT));
  let clicks = 0, clickTimer;
  $('#title').addEventListener('click', () => {
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => (clicks = 0), 600);
    if (++clicks < 3) return;
    clicks = 0;
    const on = !document.body.classList.contains('edit-mode');
    setEditMode(on);
    toast(on ? 'Labošanas režīms ieslēgts' : 'Labošanas režīms izslēgts');
  });
  $('#search').addEventListener('input', render);
  $('#onlyActive').addEventListener('change', render);
  $('#zoom').addEventListener('input', render);
  $('#addBtn').addEventListener('click', () => openEditor());
  $('#wikiSearchBtn').addEventListener('click', wikiSearch);
  $('#addEraBtn').addEventListener('click', () => addEraRow());
  $('#editorForm').addEventListener('submit', (e) => {
    // Ja dati nav derīgi, logs paliek atvērts
    if (e.submitter?.value === 'save' && !saveEditor()) e.preventDefault();
  });
  $('#deleteBtn').addEventListener('click', () => {
    if (!confirm('Dzēst šo lietu?')) return;
    items.splice(editingIndex, 1);
    persist(); hideDetail(); render();
    $('#editor').close('cancel');
  });
  $('#exportBtn').addEventListener('click', () => {
    const a = el('a', { href: URL.createObjectURL(new Blob([exportJson()], { type: 'application/json' })), download: 'data.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#copyBtn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(exportJson());
    $('#copyBtn').textContent = 'Nokopēts ✓';
    setTimeout(() => ($('#copyBtn').textContent = 'Kopēt JSON'), 1500);
  });
  $('#resetBtn').addEventListener('click', () => {
    if (!confirm('Atmest visas lokālās izmaiņas un ielādēt data.json no jauna?')) return;
    localStorage.removeItem(LS_ITEMS);
    $('#banner').hidden = true;
    hideDetail();
    load();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideDetail(); });
  load().catch((e) => {
    $('#timeline').replaceChildren(el('p', { class: 'empty' }, 'Neizdevās ielādēt data.json. Atver lapu caur serveri (piem. GitHub Pages), nevis kā failu. ' + e.message));
  });
});
