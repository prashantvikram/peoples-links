const native = window.Capacitor?.isNativePlatform?.() ? window.Capacitor.Plugins : null;
const files = new Map(); // image key -> data URL
const picked = {domains: new Set(), tags: new Set()};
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
function imageButton(key, src, on) {
  const b = el('button'), img = el('img'); b.type = 'button'; img.src = src; img.alt = 'Page image'; img.referrerPolicy = 'no-referrer';
  img.onerror = () => b.remove();
  b.setAttribute('aria-pressed', on); b.append(img);
  b.onclick = () => {
    const now = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', now);
    now ? addImageLine(key) : dropImageLine(key);
  };
  return b;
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
    const r = await native.CapacitorHttp.get({url: p.url, responseType: 'text', connectTimeout: 15000, readTimeout: 15000});
    if (scraped !== p.url) return;
    const doc = new DOMParser().parseFromString(String(r.data), 'text/html');
    const raw = [...doc.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')].map(m => m.content)
      .concat([...doc.querySelectorAll('img')].map(i => i.getAttribute('data-src') || i.getAttribute('src')));
    const urls = uniqExact(raw.map(u => { try { return u && new URL(u, r.url || p.url).href } catch { return '' } }))
      .filter(u => isWeb(u) && !/\.svg(\?|$)/i.test(u)).slice(0, 30);
    $('found').replaceChildren(...urls.map(u => imageButton(u, u, false)));
    if (!urls.length) $('found').append(el('p', 'No images found on this page.'));
  } catch { if (scraped === p.url) $('found').replaceChildren(el('p', 'Could not read this page.')) }
}
$('url').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(scrape, 600) });
$('pick').onchange = async () => {
  for (const f of $('pick').files) {
    const data = await shrink(await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f) }));
    const key = 'local:' + uid(); files.set(key, data); await put('files', key, data);
    addImageLine(key); $('found').prepend(imageButton(key, data, true));
  }
  $('pick').value = '';
};
$('add').addEventListener('submit', () => {
  if ($('url').value) return; // not saved: the box was not cleared
  $('found').replaceChildren(); scraped = ''; fetchMissing();
});

/* browse */
function thumbs(x) {
  const box = el('div', '', 'thumbs');
  (x.images || []).filter(k => files.has(k)).forEach(k => { const i = el('img'); i.src = files.get(k); i.alt = ''; box.append(i) });
  return box;
}
function filterChips(id, values, set) {
  [...set].forEach(v => values.includes(v) || set.delete(v));
  $(id).replaceChildren(...values.map(v => {
    const on = set.has(v), b = button(v, () => { on ? set.delete(v) : set.add(v); draw() });
    b.className = 'chip'; if (on) b.style.cssText = 'background:var(--acc);color:var(--on)';
    return b;
  }));
}
function visible() {
  const d = state.data, q = $('q').value.trim().toLowerCase();
  const byId = new Map(d.people.map(p => [p.id, p]));
  const linkTags = l => uniq([...l.tags, ...l.personIds.flatMap(id => byId.get(id)?.tags || [])]);
  const has = tags => !picked.tags.size || tags.some(t => picked.tags.has(t.toLowerCase()));
  const links = d.links.filter(l => {
    const tags = linkTags(l), names = l.personIds.map(id => byId.get(id)?.name);
    return (!picked.domains.size || picked.domains.has(domainOf(l.url))) && has(tags)
      && (!q || [l.url, ...tags, ...names].join(' ').toLowerCase().includes(q));
  });
  const used = new Set(links.flatMap(l => l.personIds));
  const people = d.people.filter(p => used.has(p.id) ||
    (!picked.domains.size && has(p.tags) && (!q || [p.name, ...p.tags].join(' ').toLowerCase().includes(q))));
  return {people, links, linkTags};
}
function linkRow(l, label, fn) {
  const row = el('div', '', 'item sub'), info = el('div'), a = el('a', l.url);
  a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  info.append(a, el('p', l.tags.join(' · ')), thumbs(l));
  row.append(info);
  if (label) row.append(button(label, () => { fn(); save(); draw() }));
  return row;
}
const heading = text => { const h = el('div', '', 'item'); h.append(el('h2', text)); return h };
const remove = l => () => state.data.links.splice(state.data.links.indexOf(l), 1);
draw = function () {
  const d = state.data;
  $('count').textContent = `${d.people.length} people · ${d.links.length} links`;
  $('session').hidden = !d.people.length && !d.links.length;
  filterChips('domains', uniqExact(d.links.map(l => domainOf(l.url))).sort(), picked.domains);
  filterChips('tagfilter', uniq([...d.people, ...d.links].flatMap(x => x.tags)).map(t => t.toLowerCase()).sort(), picked.tags);
  const v = visible(), group = $('group').value, rows = [];
  if (group === 'person') {
    v.people.forEach(p => {
      const head = el('div', '', 'item'), info = el('div');
      info.append(el('h2', p.name), el('p', p.tags.join(' · ')), thumbs(p));
      head.append(info, button('+ Link', () => addLinkFor(p)), button('Remove', () => {
        if (!confirm(`Remove ${p.name}? Their links are kept.`)) return;
        d.people.splice(d.people.indexOf(p), 1);
        d.links.forEach(l => l.personIds = l.personIds.filter(id => id !== p.id));
        save(); draw();
      }));
      rows.push(head, ...v.links.filter(l => l.personIds.includes(p.id))
        .map(l => linkRow(l, 'Unlink', () => l.personIds = l.personIds.filter(id => id !== p.id))));
    });
    const loose = v.links.filter(l => !l.personIds.length);
    if (loose.length) rows.push(heading('Links without a person'), ...loose.map(l => linkRow(l, 'Delete', remove(l))));
  } else {
    const groups = new Map();
    v.links.forEach(l => (group === 'domain' ? [domainOf(l.url)] : v.linkTags(l).map(t => t.toLowerCase())).forEach(k =>
      groups.set(k, [...(groups.get(k) || []), l])));
    [...groups].sort().forEach(([k, ls]) => rows.push(heading(`${k} (${ls.length})`), ...ls.map(l => linkRow(l, 'Delete', remove(l)))));
  }
  $('list').replaceChildren(...rows);
  if (!$('graph').hidden) drawGraph(v, group);
};
let cy;
function drawGraph({people, links, linkTags}, group) {
  const nodes = [], edges = [], hubs = new Set();
  const edge = (a, b) => edges.push({data: {source: a, target: b}});
  const hub = k => { if (!hubs.has(k)) { hubs.add(k); nodes.push({data: {id: 'h:' + k, label: k, kind: 'hub'}}) } return 'h:' + k };
  people.forEach(p => {
    const img = (p.images || []).find(k => files.has(k));
    nodes.push({data: {id: p.id, label: p.name, kind: 'person', name: p.name, ...(img && {img: files.get(img)})}});
    if (group === 'tag') p.tags.forEach(t => edge(p.id, hub(t.toLowerCase())));
  });
  links.forEach(l => {
    const id = 'l:' + l.url, u = new URL(l.url);
    nodes.push({data: {id, label: (domainOf(l.url) + u.pathname).replace(/\/$/, '').slice(0, 32), kind: 'link', url: l.url}});
    l.personIds.filter(pid => people.some(p => p.id === pid)).forEach(pid => edge(pid, id));
    if (group === 'domain') edge(id, hub(domainOf(l.url)));
    if (group === 'tag') l.tags.forEach(t => edge(id, hub(t.toLowerCase())));
  });
  cy?.destroy();
  cy = cytoscape({container: $('graph'), elements: [...nodes, ...edges], layout: {name: 'cose', animate: false, padding: 30},
    style: [
      {selector: 'node', style: {label: 'data(label)', 'font-size': 10, color: '#888', 'text-valign': 'bottom', 'background-color': '#8892a0'}},
      {selector: 'node[kind="person"]', style: {width: 46, height: 46, 'background-color': '#2456d6'}},
      {selector: 'node[img]', style: {'background-image': 'data(img)', 'background-fit': 'cover'}},
      {selector: 'node[kind="hub"]', style: {shape: 'round-rectangle', 'background-color': '#d08a2e'}},
      {selector: 'edge', style: {width: 1, 'line-color': '#8886'}}]});
  cy.on('tap', 'node[kind="link"]', e => window.open(e.target.data('url'), '_blank'));
  cy.on('tap', 'node[kind="person"]', e => { $('q').value = e.target.data('name'); draw() });
}
$('q').oninput = () => draw();
$('group').onchange = () => draw();
$('view').onclick = () => {
  const graph = $('graph').hidden; $('graph').hidden = !graph; $('list').hidden = graph;
  $('view').textContent = graph ? 'List' : 'Graph'; draw();
};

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
      .map(p => ({id: String(p.id), name: p.name.trim(), tags: list(p.tags), images: list(p.images).filter(isImg)})),
    links: raw.links.filter(l => isWeb(l?.url)).map(l => ({url: new URL(l.url).href,
      personIds: list(l.personIds ?? (l.personId ? [l.personId] : [])), tags: list(l.tags), images: list(l.images).filter(isImg)})),
    files: Object.entries(raw.files || {}).filter(([k, v]) => isImg(k) && /^data:image\//.test(v))
  };
}
function merge(inc, separate) {
  const d = state.data, idFor = new Map();
  inc.people.forEach(p => {
    let mine = d.people.find(x => x.id === p.id) || (!separate.has(p.id) && d.people.find(x => x.name.toLowerCase() === p.name.toLowerCase()));
    if (!mine) d.people.push(mine = {...p, tags: [], images: []});
    mine.tags = uniq([...mine.tags, ...p.tags]); mine.images = uniqExact([...(mine.images || []), ...p.images]);
    idFor.set(p.id, mine.id);
  });
  inc.links.forEach(l => {
    let mine = d.links.find(x => x.url === l.url);
    if (!mine) d.links.push(mine = {url: l.url, personIds: [], tags: [], images: []});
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
  $('add').reset(); collapse();
  $('url').value = url; $('url').dispatchEvent(new Event('input'));
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && takeShared());

load().catch(() => say('Saved data could not be opened.')).then(() => { draw(); takeShared(); fetchMissing() });
