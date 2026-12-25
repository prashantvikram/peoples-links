const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;
const files = new Map(); // image key -> data URL
const say = m => { $('out').textContent = m };
const isWeb = u => { try { return /^https?:$/.test(new URL(u).protocol) } catch { return false } };
const isImg = u => isWeb(u) || /^local:\w+$/.test(u);
const domainOf = u => new URL(u).hostname.replace(/^www\./, '');

/* storage */
const dbReady = new Promise((res, rej) => {
  const r = indexedDB.open('peoplelinks', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('files') };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function put(store, key, value) {
  const db = await dbReady;
  return new Promise((res, rej) => {
    const t = db.transaction(store, 'readwrite'); t.objectStore(store).put(value, key);
    t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
  });
}
save = () => put('state', 'main', state).catch(() => { stored = false; say('Could not save on this device. Export a backup now.') });
async function load() {
  const db = await dbReady, get = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) });
  Object.assign(state, await get(db.transaction('state').objectStore('state').get('main')) || {});
  const s = db.transaction('files').objectStore('files');
  const [keys, values] = await Promise.all([get(s.getAllKeys()), get(s.getAll())]);
  keys.forEach((k, i) => files.set(k, values[i]));
}

/* images */
async function shrink(dataUrl) {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const k = Math.min(1, 800 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.85);
}
const allImages = () => [...state.data.people, ...state.data.links].flatMap(x => x.images || []);
async function fetchMissing() {
  if (!native) return;
  let failed = 0;
  for (const url of new Set(allImages())) {
    if (files.has(url) || !isWeb(url)) continue;
    try {
      const r = await native.CapacitorHttp.get({url, responseType: 'blob', connectTimeout: 15000, readTimeout: 15000});
      const type = r.headers['Content-Type'] || r.headers['content-type'] || 'image/jpeg';
      if (r.status >= 300 || !type.startsWith('image/')) throw 0;
      const data = await shrink(`data:${type};base64,${r.data}`);
      files.set(url, data); await put('files', url, data); draw();
    } catch { failed++ }
  }
  if (failed) say(failed + ' image(s) could not be downloaded.');
}
function addImageLine(key) {
  $('imgs').value = uniqExact([...$('imgs').value.split('\n'), key]).join('\n');
}
const uniqExact = a => [...new Set(a.filter(Boolean))];
function dropImageLine(key) { $('imgs').value = $('imgs').value.split('\n').filter(l => l !== key).join('\n') }
let shown = [], at = 0;
function view(list, i) { shown = list; at = i; $('big').src = list[at]; if (!$('box').open) $('box').showModal() }
const step = n => view(shown, (at + n + shown.length) % shown.length);
$('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('shut').onclick = $('big').onclick = () => $('box').close();

// src is a web address or an embedded data: image
function imageButton(src, on, key) {
  const wrap = el('div', '', 'shot'), b = el('button'), img = el('img');
  b.type = 'button'; img.src = src; img.alt = 'Page image'; img.referrerPolicy = 'no-referrer';
  img.onerror = () => wrap.remove();
  b.setAttribute('aria-pressed', on); b.append(img);
  b.onclick = async () => {
    const now = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', now);
    if (!key && src.startsWith('data:')) { // embedded image: keep a copy
      key = 'local:' + uid();
      const data = await shrink(src); files.set(key, data); await put('files', key, data);
    }
    now ? addImageLine(key || src) : dropImageLine(key || src);
  };
  const z = button('⤢', () => {
    const all = [...$('found').querySelectorAll('img')].map(i => i.src);
    view(all, all.indexOf(img.src));
  });
  z.className = 'zoom'; z.setAttribute('aria-label', 'Enlarge');
  wrap.append(b, z);
  return wrap;
}
function findImages(html, base) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const widest = set => set && set.split(/,\s+/).map(c => c.trim().split(/\s+/)).sort((a, b) => parseFloat(b[1] || 0) - parseFloat(a[1] || 0))[0][0];
  const meta = [...doc.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')].map(m => m.content)
    .concat([...doc.querySelectorAll('link[rel="image_src"]')].map(l => l.getAttribute('href')));
  const tags = [...doc.querySelectorAll('img,source')].flatMap(i =>
    [widest(i.getAttribute('data-srcset') || i.getAttribute('srcset')), i.getAttribute('data-iurl'), i.getAttribute('data-src'), i.getAttribute('src')]);
  // many pages keep image addresses inside scripts, with characters escaped
  const plain = html.replace(/\\u003d|\\x3d/g, '=').replace(/\\u0026|\\x26|&amp;/g, '&').replace(/\\\//g, '/');
  const inScripts = plain.match(/https?:\/\/[^"'\s<>\\()]+?\.(?:jpe?g|png|webp|gif)(?:\?[^"'\s<>\\()]*)?(?=["'\\])/gi) || [];
  const embedded = plain.match(/data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+\/]{1500,}={0,2}/g) || [];
  const web = [...meta, ...tags, ...inScripts].map(u => { try { return u && !u.startsWith('data:') ? new URL(u, base).href : '' } catch { return '' } })
    .filter(u => isWeb(u) && !/\.svg(\?|$)|sprite|favicon|1x1|pixel\./i.test(u));
  return [...uniqExact(web).slice(0, 48), ...uniqExact(embedded).slice(0, 24)];
}
let timer, scraped = '';
async function scrape() {
  const p = parseUrl($('url').value);
  if (scraped && p?.url !== scraped) { // the address changed: forget that page's images
    $('imgs').value = $('imgs').value.split('\n').filter(l => !isWeb(l)).join('\n'); scraped = ''; $('found').replaceChildren();
  }
  if (!p) return;
  if (!native || p.url === scraped) return;
  scraped = p.url; $('found').replaceChildren(el('p', 'Looking for images…'));
  try {
    const r = await native.CapacitorHttp.get({url: p.url, responseType: 'text', connectTimeout: 15000, readTimeout: 15000,
      headers: {'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'en'}});
    if (scraped !== p.url) return;
    const urls = findImages(String(r.data), r.url || p.url);
    $('found').replaceChildren(...urls.map(u => imageButton(u, false)));
    if (!urls.length) $('found').append(el('p', r.status >= 300 ? 'The site refused the request (' + r.status + ').' : 'No images found. Use From gallery or + Image instead.'));
  } catch { if (scraped === p.url) $('found').replaceChildren(el('p', 'Could not read this page.')) }
}
$('url').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(scrape, 600) });
$('pick').onchange = async () => {
  for (const f of $('pick').files) {
    const data = await shrink(await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f) }));
    const key = 'local:' + uid(); files.set(key, data); await put('files', key, data);
    addImageLine(key); $('found').prepend(imageButton(data, true, key));
  }
  $('pick').value = '';
};
$('add').addEventListener('submit', () => {
  if ($('url').value) return; // not saved: the box was not cleared
  $('found').replaceChildren(); scraped = ''; fetchMissing();
});

/* pages */
const low = t => t.toLowerCase();
const byId = id => state.data.people.find(p => p.id === id);
const tagsOf = l => uniq([...l.tags, ...l.personIds.flatMap(id => byId(id)?.tags || [])]);
const linksOf = p => state.data.links.filter(l => l.personIds.includes(p.id));
const matches = (words, q) => !q || low(words.join(' ')).includes(q);
const go = hash => { location.hash = hash };
const enc = encodeURIComponent;
const ui = {q: '', domain: '', group: '', from: '', to: ''};

function chip(text, fn) { const b = button(text, fn); b.className = 'tag'; return b }
function row(...kids) { const r = el('div', '', 'row'); r.append(...kids.filter(Boolean)); return r }
const tagRow = tags => row(...tags.map(t => chip(t, () => go('tag=' + enc(low(t))))));
function images(x, onRemove) {
  const box = el('div', '', 'thumbs'), keys = (x.images || []).filter(k => files.has(k));
  const all = keys.map(k => files.get(k));
  keys.forEach((k, i) => {
    const wrap = el('div', '', 'shot'), b = button('', () => view(all, i)), img = el('img');
    img.src = all[i]; img.alt = 'Saved image, tap to enlarge'; b.append(img); wrap.append(b);
    if (onRemove) { const d = button('×', () => onRemove(k)); d.className = 'del'; d.setAttribute('aria-label', 'Remove image'); wrap.append(d) }
    box.append(wrap);
  });
  return box;
}
const hue = t => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
// first image fills the top of a card; without one, the initial on a colour of its own
function cover(x, name) {
  const c = el('div', '', 'cover'), all = (x.images || []).filter(k => files.has(k)).map(k => files.get(k));
  c.style.setProperty('--h', hue(name));
  if (!all.length) { c.textContent = name.charAt(0).toUpperCase(); return c }
  c.classList.add('thumbs');
  const b = button('', () => view(all, 0)), img = el('img');
  img.src = all[0]; img.alt = 'Saved image, tap to enlarge'; img.loading = 'lazy'; b.append(img); c.append(b);
  if (all.length > 1) c.append(el('span', '+' + (all.length - 1), 'n'));
  return c;
}
function tile(kind, top, body) {
  const t = el('article', '', 'tile ' + kind), b = el('div', '', 'body');
  b.append(...body); t.append(top, b);
  t.appendFoot = (...buttons) => { const f = el('div', '', 'foot'); f.append(...buttons); b.append(f); return t };
  return t;
}
function linkCard(l) {
  const u = new URL(l.url), a = el('a', domainOf(l.url), 'title'), path = (u.pathname + u.search).replace(/^\/$/, '');
  a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  const head = el('div'); head.append(a, el('p', path.length > 60 ? path.slice(0, 60) + '…' : path));
  const tags = l.tags.filter(t => low(t) !== domainOf(l.url)); // the title already says the domain
  return tile('link', cover(l, domainOf(l.url)), [head, tagRow(tags),
    row(...l.personIds.map(byId).filter(Boolean).map(p => chip('👤 ' + p.name, () => go('person=' + enc(p.id))))),
  ]).appendFoot(button('Edit', () => go('link=' + enc(l.url))));
}
function personCard(p) {
  const n = linksOf(p).length, head = el('div');
  head.append(el('div', p.name, 'title'), el('p', n + (n === 1 ? ' link' : ' links')));
  return tile('person', cover(p, p.name), [head, tagRow(p.tags.filter(t => low(t) !== low(p.name)))])
    .appendFoot(button('Edit', () => go('person=' + enc(p.id))), button('+ Link', () => { go('add'); setTimeout(() => addLinkFor(p)) }));
}
function grid(cards, empty) {
  const g = el('div', '', 'grid');
  g.append(...(cards.length ? cards : [el('p', empty)]));
  return g;
}
function input(value, label, onchange, list) {
  const i = el('input'); i.value = value; i.placeholder = label; i.setAttribute('aria-label', label);
  if (list) i.setAttribute('list', list);
  if (onchange) i.onchange = () => onchange(i.value.trim());
  return i;
}
// chips with a remove mark, and a box to add more
function editor(label, items, listId, add, drop) {
  const box = input('', label, null, listId);
  const commit = () => { if (box.value.trim()) { add(box.value.trim()); changed() } };
  box.onkeydown = e => e.key === 'Enter' && commit();
  return [el('h2', label.endsWith('person') ? 'People' : 'Tags'),
    row(...items.map(([text, id]) => chip(text + '  ×', () => { drop(id); changed() }))),
    row(box, button('Add', commit))];
}
function changed(msg = 'Saved.') { save(); route(); say(msg) }

function search(results) {
  const q = input(ui.q, 'Search'); q.type = 'search';
  q.oninput = () => { ui.q = q.value; results() };
  return q;
}
function select(label, value, options, onchange) {
  const s = el('select'); s.setAttribute('aria-label', label);
  s.append(...options.map(([v, t]) => { const o = el('option', t); o.value = v; return o }));
  s.value = value; s.onchange = () => onchange(s.value);
  return s;
}
function bar(...kids) { const b = el('div', '', 'bar'); b.append(...kids); return b }
function linksPage() {
  const out = el('div'), domains = uniqExact(state.data.links.map(l => domainOf(l.url))).sort();
  if (!domains.includes(ui.domain)) ui.domain = '';
  const results = () => {
    const q = low(ui.q.trim());
    const ls = [...state.data.links].reverse().filter(l => (!ui.domain || domainOf(l.url) === ui.domain)
      && matches([l.url, ...tagsOf(l), ...l.personIds.map(id => byId(id)?.name || '')], q));
    if (!ui.group) return out.replaceChildren(grid(ls.map(linkCard), 'No links here yet.'));
    const groups = new Map();
    const keys = l => ui.group === 'domain' ? [domainOf(l.url)] : ui.group === 'tag' ? tagsOf(l).map(low)
      : l.personIds.map(id => byId(id)?.name).filter(Boolean);
    ls.forEach(l => (keys(l).length ? keys(l) : ['None']).forEach(k => groups.set(k, [...(groups.get(k) || []), l])));
    out.replaceChildren(grid([...groups].sort().flatMap(([k, g]) => [...g.map(linkCard), el('h3', `${k} (${g.length})`)]), 'No links here yet.'));
  };
  results();
  return [bar(search(results),
    select('Domain', ui.domain, [['', 'All domains'], ...domains.map(d => [d, d])], v => { ui.domain = v; results() }),
    select('Group by', ui.group, [['', 'No grouping'], ['domain', 'Group by domain'], ['tag', 'Group by tag'], ['person', 'Group by person']], v => { ui.group = v; results() })), out];
}
function peoplePage() {
  const out = el('div');
  const results = () => out.replaceChildren(grid([...state.data.people].reverse()
    .filter(p => matches([p.name, ...p.tags], low(ui.q.trim()))).map(personCard), 'No people here yet.'));
  results();
  return [search(results), out];
}
function allTags() {
  const count = new Map();
  [...state.data.people, ...state.data.links].forEach(x => x.tags.forEach(t => count.set(low(t), (count.get(low(t)) || 0) + 1)));
  return [...count].sort();
}
function tagsPage() {
  const chips = allTags().map(([t, n]) => chip(`${t} (${n})`, () => go('tag=' + enc(t))));
  return [chips.length ? row(...chips) : el('p', 'No tags yet.')];
}
function retag(from, to) { // to = '' removes the tag
  [...state.data.people, ...state.data.links].forEach(x => {
    if (x.tags.some(t => low(t) === from)) x.tags = uniq(x.tags.map(t => low(t) === from ? to : t));
  });
}
function tagPage(tag) {
  const people = state.data.people.filter(p => p.tags.some(t => low(t) === tag));
  const links = state.data.links.filter(l => tagsOf(l).some(t => low(t) === tag));
  const name = input(tag, 'Tag name');
  return [
    row(name, button('Rename', () => {
      const to = name.value.trim();
      if (!to || to === tag) return;
      retag(tag, to); save(); go('tag=' + enc(low(to))); route();
    }), button('Delete tag', () => { if (confirm(`Delete the tag "${tag}" everywhere?`)) { retag(tag, ''); save(); go('tags') } })),
    grid([...people.reverse().map(personCard), ...links.reverse().map(linkCard)], 'Nothing has this tag.'), el('h2', 'Tag: ' + tag)];
}
function addImages(x) {
  const f = el('input'); f.type = 'file'; f.accept = 'image/*'; f.multiple = true;
  f.onchange = async () => {
    for (const file of f.files) {
      const data = await shrink(await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file) }));
      const key = 'local:' + uid(); files.set(key, data); await put('files', key, data);
      x.images = [...(x.images || []), key];
    }
    changed();
  };
  const l = el('label', 'Add images', 'btn'); l.append(f);
  return l;
}
const without = (list, v) => list.filter(x => x !== v);
function personPage(id) {
  const p = byId(id);
  if (!p) return [el('p', 'That person is no longer saved.')];
  const card = el('section', '', 'card');
  card.append(
    input(p.name, 'Name', name => {
      if (!name) return route();
      if (state.data.people.some(x => x !== p && low(x.name) === low(name))) { route(); return say('Someone already has that name.') }
      p.name = name; changed();
    }),
    images(p, k => { p.images = without(p.images, k); changed() }), addImages(p),
    ...editor('Add a tag', p.tags.map(t => [t, t]), 'alltags', t => { p.tags = uniq([...p.tags, ...csv(t)]) }, t => { p.tags = without(p.tags, t) }),
    row(button('+ Link', () => { go('add'); setTimeout(() => addLinkFor(p)) }), Object.assign(button('Delete person', () => {
      if (!confirm(`Delete ${p.name}? Their links are kept.`)) return;
      state.data.people = without(state.data.people, p);
      state.data.links.forEach(l => { l.personIds = without(l.personIds, p.id) });
      save(); go('people');
    }), {className: 'danger'})));
  return [card, grid(linksOf(p).reverse().map(linkCard), 'No links yet.'), el('h2', `${p.name}: links`)];
}
function linkPage(url) {
  const l = state.data.links.find(x => x.url === url);
  if (!l) return [el('p', 'That link is no longer saved.')];
  const card = el('section', '', 'card'), a = el('a', 'Open this link');
  a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  card.append(
    input(l.url, 'Address', text => {
      const p = parseUrl(text);
      if (!p || state.data.links.some(x => x !== l && x.url === p.url)) { route(); return say(p ? 'That link is already saved.' : 'Enter a valid web address.') }
      l.url = p.url; save(); history.replaceState(null, '', '#link=' + enc(p.url)); route(); say('Saved.');
    }),
    a, images(l, k => { l.images = without(l.images, k); changed() }), addImages(l),
    ...editor('Add a tag', l.tags.map(t => [t, t]), 'alltags', t => { l.tags = uniq([...l.tags, ...csv(t)]) }, t => { l.tags = without(l.tags, t) }),
    ...editor('Add a person', l.personIds.map(byId).filter(Boolean).map(p => [p.name, p.id]), 'allnames', name => {
      let p = state.data.people.find(x => low(x.name) === low(name));
      if (!p) state.data.people.push(p = {id: uid(), name, tags: [name], images: [], added: Date.now()});
      l.personIds = uniqExact([...l.personIds, p.id]);
    }, id => { l.personIds = without(l.personIds, id) }),
    row(Object.assign(button('Delete link', () => {
      if (!confirm('Delete this link?')) return;
      state.data.links = without(state.data.links, l); save(); go('links');
    }), {className: 'danger'})));
  return [card];
}

/* history: everything by the date it was added */
const born = id => { const t = parseInt(String(id).slice(0, -5), 36); return t > 1.7e12 && t <= Date.now() ? t : 0 };
// entries saved before dates were recorded: a person's id holds the time, a link may have a dated photo
function addedAt(x) {
  if (x.added || born(x.id)) return {t: x.added || born(x.id)};
  const times = (x.images || []).filter(k => k.startsWith('local:')).map(k => born(k.slice(6))).filter(Boolean);
  return times.length ? {t: Math.min(...times), rough: true} : {t: 0};
}
const day = t => new Date(t).toLocaleDateString('en-CA');
function historyPage() {
  const out = el('div', '', 'log');
  const entries = [
    ...state.data.people.map(p => ({x: p, name: p.name, kind: 'Person', words: [p.name, ...p.tags], to: 'person=' + enc(p.id), ...addedAt(p)})),
    ...state.data.links.map(l => ({x: l, name: l.url.replace(/^https?:\/\/(www\.)?/, ''), kind: 'Link',
      words: [l.url, ...tagsOf(l), ...l.personIds.map(id => byId(id)?.name || '')], to: 'link=' + enc(l.url), ...addedAt(l)}))
  ].sort((a, b) => b.t - a.t);
  const results = () => {
    const q = low(ui.q.trim());
    const found = entries.filter(e => matches(e.words, q) && (!ui.from || (e.t && day(e.t) >= ui.from)) && (!ui.to || (e.t && day(e.t) <= ui.to)));
    const heading = e => e.t ? new Date(e.t).toLocaleDateString(undefined, {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'}) : 'Date not recorded';
    const rows = found.flatMap((e, i) => {
      const head = heading(e);
      const key = (e.x.images || []).find(k => files.has(k));
      const thumb = key ? Object.assign(el('img'), {src: files.get(key), alt: ''}) : el('span', e.name[0].toUpperCase(), 'initial');
      const text = el('span', '', 'what');
      text.append(el('span', e.name, 'title'), el('span', e.kind + (e.t ? (e.rough ? ', about ' : ', ') + new Date(e.t).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}) : ''), 'when'));
      const item = Object.assign(el('button'), {type: 'button', className: 'entry', onclick: () => go(e.to)});
      item.append(thumb, text);
      // the list is drawn bottom-up, so a day's heading follows its last entry
      return !found[i + 1] || heading(found[i + 1]) !== head ? [item, el('h3', head)] : [item];
    });
    out.replaceChildren(...(rows.length ? rows : [el('p', entries.length ? 'Nothing matches these dates or words.' : 'Nothing added yet.')]));
  };
  const date = (label, field) => {
    const wrap = el('label', label, 'date'), d = Object.assign(el('input'), {type: 'date', value: ui[field]});
    d.onchange = () => { ui[field] = d.value; results() };
    wrap.append(d); return wrap;
  };
  results();
  return [bar(search(results), date('From', 'from'), date('To', 'to'),
    button('Clear dates', () => { ui.from = ui.to = ''; route() })), out];
}

function route() {
  const [name, ...rest] = location.hash.slice(1).split('=');
  let arg = ''; try { arg = decodeURIComponent(rest.join('=')) } catch {}
  const page = {links: linksPage, people: peoplePage, tags: tagsPage, history: historyPage, tag: () => tagPage(arg), person: () => personPage(arg), link: () => linkPage(arg)}[name];
  const own = name === 'backup';
  $('v-add').hidden = !!page || own; $('view').hidden = !page; $('v-backup').hidden = name !== 'backup';
  const tab = {tag: 'tags', person: 'people', link: 'links'}[name] || (page || own ? name : 'add');
  document.querySelectorAll('#nav a').forEach(a => a.hash === '#' + tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const options = values => values.map(v => Object.assign(el('option'), {value: v}));
  $('alltags').replaceChildren(...options(allTags().map(t => t[0])));
  $('allnames').replaceChildren(...options(state.data.people.map(p => p.name)));
  $('view').replaceChildren(...(page ? page() : []));
  const list = {tag: 'tags', person: 'people', link: 'links'}[name];
  if (list) {
    const back = Object.assign(el('button'), {type: 'button', textContent: '← Back', onclick: () => history.length > 1 ? history.back() : go('#' + list)});
    $('view').prepend(back);
  }
}
draw = route;
addEventListener('hashchange', () => { ui.q = ''; say(''); document.querySelector('main').scrollTop = 0; route() });

/* backup */
$('export').onclick = async () => {
  const used = Object.fromEntries(allImages().filter(k => files.has(k)).map(k => [k, files.get(k)]));
  const data = JSON.stringify({...state.data, files: used});
  const name = `people-links-${new Date().toLocaleDateString('en-CA')}.json`;
  try {
    if (native) {
      const {uri} = await native.Filesystem.writeFile({path: name, data, directory: 'CACHE', encoding: 'utf8'});
      await native.Share.share({title: name, files: [uri]});
    } else {
      const a = el('a'); a.href = URL.createObjectURL(new Blob([data], {type: 'application/json'})); a.download = name; a.click();
    }
    say('Backup ready.');
  } catch { say('The backup was not saved.') }
};

/* import: validate, preview, then merge */
const list = x => Array.isArray(x) ? x.filter(s => typeof s === 'string') : [];
function clean(raw) {
  if (!raw || raw.version !== 1 || !Array.isArray(raw.people) || !Array.isArray(raw.links)) throw new Error('bad file');
  return {
    people: raw.people.filter(p => p?.id && typeof p.name === 'string' && p.name.trim())
      .map(p => ({id: String(p.id), name: p.name.trim(), tags: list(p.tags), images: list(p.images).filter(isImg), added: Number(p.added) || 0})),
    links: raw.links.filter(l => isWeb(l?.url)).map(l => ({url: new URL(l.url).href,
      personIds: list(l.personIds ?? (l.personId ? [l.personId] : [])), tags: list(l.tags), images: list(l.images).filter(isImg), added: Number(l.added) || 0})),
    files: Object.entries(raw.files || {}).filter(([k, v]) => isImg(k) && /^data:image\//.test(v))
  };
}
function merge(inc, separate) {
  const d = state.data, idFor = new Map();
  inc.people.forEach(p => {
    let mine = d.people.find(x => x.id === p.id) || (!separate.has(p.id) && d.people.find(x => x.name.toLowerCase() === p.name.toLowerCase()));
    if (!mine) d.people.push(mine = {...p, tags: [], images: [], added: p.added || born(p.id) || Date.now()});
    mine.tags = uniq([...mine.tags, ...p.tags]); mine.images = uniqExact([...(mine.images || []), ...p.images]);
    idFor.set(p.id, mine.id);
  });
  inc.links.forEach(l => {
    let mine = d.links.find(x => x.url === l.url);
    if (!mine) d.links.push(mine = {url: l.url, personIds: [], tags: [], images: [], added: l.added || Date.now()});
    mine.personIds = uniqExact([...mine.personIds, ...l.personIds.map(id => idFor.get(id))]);
    mine.tags = uniq([...mine.tags, ...l.tags]); mine.images = uniqExact([...mine.images, ...l.images]);
  });
}
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = '';
  if (!f) return;
  let inc;
  try { inc = clean(JSON.parse(await f.text())) } catch { return say('That file is not a People Links export.') }
  const d = state.data, separate = new Set();
  const same = inc.people.filter(p => !d.people.some(x => x.id === p.id) && d.people.some(x => x.name.toLowerCase() === p.name.toLowerCase()));
  const newPeople = inc.people.filter(p => !same.includes(p) && !d.people.some(x => x.id === p.id)).length;
  const newLinks = inc.links.filter(l => !d.links.some(x => x.url === l.url)).length;
  const close = () => $('preview').replaceChildren();
  const boxes = same.map(p => {
    const label = el('label', '', 'row'), c = el('input'); c.type = 'checkbox'; c.checked = true; c.style.width = 'auto';
    c.onchange = () => c.checked ? separate.delete(p.id) : separate.add(p.id);
    label.append(c, el('span', `"${p.name}" is the same person as the one already saved`));
    return label;
  });
  $('preview').replaceChildren(
    el('p', `New: ${newPeople} people, ${newLinks} links. Already saved and will be merged: ${inc.links.length - newLinks} links.`), ...boxes,
    button('Import', async () => {
      close();
      for (const [k, v] of inc.files) if (!files.has(k)) { files.set(k, v); await put('files', k, v) }
      merge(inc, separate); await save(); draw(); say('Imported.'); fetchMissing();
    }), button('Cancel', close));
};

/* Android Share menu */
async function takeShared() {
  if (!native) return;
  const {text} = await native.ShareIn.get();
  const url = text && (text.match(/https?:\/\/\S+/) || [])[0];
  if (!url) return;
  go('add'); $('add').reset(); collapse();
  $('url').value = url; $('url').dispatchEvent(new Event('input'));
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && takeShared());

load().catch(() => say('Saved data could not be opened.')).then(() => { draw(); takeShared(); fetchMissing() });
