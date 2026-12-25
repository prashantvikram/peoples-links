const $ = id => document.getElementById(id);
const KEY = 'linkpad.v1';
const state = {data:{version:1,people:[],links:[]}, skip:{}};
let chips = [], stored = true, linkFor = '';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const uniq = a => [...new Map(a.map(s => s.trim()).filter(Boolean).map(s => [s.toLowerCase(), s])).values()];
const csv = s => uniq(s.split(','));
const JUNK = /^(in|p|u|r|s|en|en-us|en-in|index\.html?|\d+|[0-9a-f-]{16,}|status|posts?|watch)$/i;

function parseUrl(text) {
  let t = text.trim();
  if (!/^(https?:\/\/\S+|[^\s/@]+\.[a-z]{2,}([/?#:]\S*)?)$/i.test(t)) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = 'https://' + t;
  try {
    const u = new URL(t);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) return null;
    [...u.searchParams.keys()].filter(k => /^(utm_|fbclid|igsh|gclid)/i.test(k)).forEach(k => u.searchParams.delete(k));
    const domain = u.hostname.replace(/^www\./, '');
    const parts = u.pathname.split('/').map(s => { try { return decodeURIComponent(s) } catch { return s } });
    return {url: u.href, domain, tags: uniq([domain, ...parts])};
  } catch { return null }
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function drawChips() {
  $('chips').replaceChildren(...chips.map(c => {
    const b = el('button', c.tag, 'chip');
    b.type = 'button';
    b.setAttribute('aria-pressed', c.on);
    b.onclick = () => { c.on = !c.on; c.touched = true; drawChips() };
    return b;
  }));
}

function refresh() {
  const text = $('url').value.trim(), p = parseUrl(text);
  const skip = p ? state.skip[p.domain] || {} : {};
  chips = p ? p.tags.map((tag, i) => ({tag, touched: false,
    on: tag.toLowerCase() in skip ? !skip[tag.toLowerCase()] : i === 0 || !JUNK.test(tag)})) : [];
  drawChips();
  $('more').hidden = !text;
  $('person').hidden = !p;
  if (p && linkFor && !$('person').value) $('person').value = linkFor;
  drawPeople();
}
$('url').addEventListener('input', refresh);

// one tap for someone already saved
const nameBox = () => parseUrl($('url').value) ? $('person') : $('url');
function drawPeople() {
  const q = nameBox().value.trim().toLowerCase();
  $('people').replaceChildren(...state.data.people
    .filter(p => p.name.toLowerCase().includes(q) && p.name.toLowerCase() !== q).slice(-6).reverse()
    .map(p => {
      const b = el('button', p.name, 'chip');
      b.type = 'button';
      b.onclick = () => { nameBox().value = p.name; drawPeople() };
      return b;
    }));
  const p = parseUrl($('url').value);
  if (p && !q) {
    const seg = new URL(p.url).pathname.split('/').filter(Boolean);
    const handle = seg.length === 1 ? seg[0].replace(/^@/, '') : '';
    if (handle && !JUNK.test(handle) && !state.data.people.some(x => x.name.toLowerCase() === handle.toLowerCase()))
      $('people').prepend(button('+ New person: ' + handle, () => { $('person').value = handle; drawPeople() }));
  }
}
$('person').addEventListener('input', drawPeople);
document.querySelectorAll('.add').forEach(b => b.onclick = () => {
  b.hidden = true; $(b.dataset.for).hidden = false; $(b.dataset.for).focus();
});
// every saved tag, from people and links alike, most used first
function drawDrop() {
  const parts = $('tags').value.split(','), typing = parts.pop().trim().toLowerCase();
  const have = new Set(parts.map(t => t.trim().toLowerCase()));
  const count = new Map();
  [...state.data.people, ...state.data.links].flatMap(x => x.tags).forEach(t => {
    const k = t.toLowerCase(); count.set(k, [t, (count.get(k)?.[1] || 0) + 1]);
  });
  const options = [...count].filter(([k]) => !have.has(k) && k !== typing && k.includes(typing))
    .sort((a, b) => b[1][1] - a[1][1]).map(([, [tag]]) => {
      const b = button(tag, () => {
        $('tags').value = [...parts.map(t => t.trim()).filter(Boolean), tag].join(', ') + ', ';
        $('tags').focus(); drawDrop();
      });
      b.onpointerdown = e => e.preventDefault(); // keep the keyboard open
      return b;
    });
  $('drop').replaceChildren(...options);
  $('drop').hidden = !options.length;
}
$('tags').addEventListener('focus', drawDrop);
$('tags').addEventListener('input', drawDrop);
$('tags').addEventListener('click', drawDrop);
$('tags').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); $('drop').hidden = true } });
$('tags').addEventListener('blur', () => setTimeout(() => { if (!$('drop').contains(document.activeElement)) $('drop').hidden = true }, 150));
function collapse() {
  $('drop').hidden = true;
  linkFor = ''; $('url').placeholder = 'Type a name or paste a URL';
  $('more').hidden = true;
  ['tags','imgs'].forEach(i => $(i).hidden = true);
  document.querySelectorAll('.add').forEach(b => b.hidden = false);
}

$('add').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('url').value.trim(), p = parseUrl(text);
  const name = p ? $('person').value.trim() : text;
  if (!p && !name) { $('msg').textContent = 'Type a name or paste a URL.'; $('url').focus(); return }
  const d = state.data;
  let person = name && d.people.find(x => x.name.toLowerCase() === name.toLowerCase());
  const existed = !!person;
  if (name && !person) d.people.push(person = {id: uid(), name, tags: [], images: [], added: Date.now()});
  if (person && !p) person.tags = uniq([...person.tags, ...csv($('tags').value)]);
  if (person && !person.tags.length) person.tags = [person.name];
  const images = uniq($('imgs').value.split('\n')).filter(s => /^(https?|local):/i.test(s));
  let merged = false;
  if (p) {
    const tags = uniq([...chips.filter(c => c.on).map(c => c.tag), ...csv($('tags').value)]);
    let link = d.links.find(l => l.url === p.url);
    merged = !!link;
    if (!link) d.links.push(link = {url: p.url, personIds: [], tags: [], images: [], added: Date.now()});
    link.tags = uniq([...link.tags, ...tags]);
    link.images = [...new Set([...link.images, ...images])];
    if (person) link.personIds = [...new Set([...link.personIds, person.id])];
    // remember the choices made by hand, per domain
    chips.filter(c => c.touched).forEach(c => (state.skip[p.domain] ||= {})[c.tag.toLowerCase()] = !c.on);
  } else person.images = [...new Set([...(person.images || []), ...images])];
  save();
  $('add').reset(); chips = []; drawChips(); collapse(); draw();
  $('msg').textContent = (merged ? 'Merged with the existing link.' : !p ? (existed ? 'Updated ' : 'Saved ') + person.name + '.' : person ? 'Link saved for ' + person.name + '.' : 'Link saved.')
    + (stored ? '' : ' This browser cannot store it, so export before closing.');
  $('url').focus();
});

function button(text, fn) {
  const b = el('button', text); b.type = 'button'; b.onclick = fn; return b;
}
function addLinkFor(p) {
  $('add').reset(); collapse(); refresh();
  linkFor = p.name;
  $('url').placeholder = 'Paste a link for ' + p.name;
  $('url').focus();
  $('url').scrollIntoView({block: 'center'});
}
let armed;
$('clear').onclick = () => {
  if (!armed) {
    $('clear').textContent = 'Tap again to clear';
    armed = setTimeout(() => { armed = 0; $('clear').textContent = 'Delete everything' }, 3000);
    return;
  }
  clearTimeout(armed); armed = 0; $('clear').textContent = 'Delete everything';
  state.data = {version:1,people:[],links:[]}; files.clear(); dbReady.then(db => db.transaction('files','readwrite').objectStore('files').clear()); save(); draw();
};
