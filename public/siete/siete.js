import { ICONS } from './icons.js?v=20261227b';
import { LANG, NETWORKS, TEXT_LIMITS, createModel, dayKey, sum, textLength } from './model.js?v=20261227b';

// MARK: - Helpers

const $ = id => document.getElementById(id);
const num = n => n.toLocaleString('sk-SK');
const SVG = 'http://www.w3.org/2000/svg';
const VIEWS = {
  kalendar: ['Kalendár', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'],
  videa: ['Videá', 'M4 5h16v14H4zM10 9l5 3-5 3z'],
  chyba: ['Chýba', 'M5 6h2M11 6h8M5 12h2M11 12h8M5 18h2M11 18h8'],
  prehlad: ['Prehľad', 'M5 20V11M12 20V4M19 20v-6'],
};
const STALE_HOURS = 8, MINI_MINUTES = 15, DAY_POSTS = 4, SMALL = matchMedia('(max-width: 760px)');
const HIDDEN = { neverejne: 'len odkaz', sukromne: 'skryté' };
// TikTok marked the same videos as "unoriginal" on these accounts.
const UNORIGINAL = ['TikTok|ro', 'TikTok|bg'];

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (name.startsWith('on') || name in node) node[name] = value; else node.setAttribute(name, value);
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

function icon(path, props = {}) {
  const svg = document.createElementNS(SVG, 'svg'), shape = document.createElementNS(SVG, 'path');
  Object.entries({ viewBox: '0 0 24 24', 'aria-hidden': 'true', ...props }).forEach(([k, v]) => svg.setAttribute(k, v));
  shape.setAttribute('d', path);
  svg.append(shape);
  return svg;
}
const logo = net => icon(ICONS[net], { class: `logo n-${net}` });
const link = url => /^https:\/\//.test(url ?? '') ? url : null;
const time = date => date.toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' });
const date = value => value.toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric' });
const who = (net, lang) => `${net} ${lang.toUpperCase()}`;
const plural = (n, one, few, many) => `${n} ${n === 1 ? one : n > 1 && n < 5 ? few : many}`;
const pressed = (on, props) => ({ type: 'button', 'aria-pressed': String(on), ...props });
const remember = (name, value) => { try { localStorage.setItem(`siete-${name}`, value); } catch { /* private mode */ } };
const recall = name => { try { return localStorage.getItem(`siete-${name}`); } catch { return null; } };

// MARK: - State

const raw = { requests: [] };
let backend, model = null, stop = null, draft = null;
const ui = { view: VIEWS[recall('view')] ? recall('view') : 'kalendar', span: recall('span') === 'week' ? 'week' : 'month',
  day: new Date(), kind: 'short', filter: null };

const visible = item => !ui.filter || (ui.filter.lang === item.lang && (!ui.filter.net || ui.filter.net === item.net));

function fail(text) { $('error').textContent = text; $('error').hidden = !text; }

function update(name, value) {
  raw[name] = value;
  if (!raw.data || !raw.content) return;
  const first = !model;
  model = createModel(raw);
  render();
  if (first) showToday();
}

function render() {
  renderNav();
  renderChannels();
  const [title] = VIEWS[ui.view];
  $('title').textContent = title;
  $('updated').textContent = `Čísla z ${date(new Date(raw.data.vytvorene))} ${time(new Date(raw.data.vytvorene))}`;
  const hours = (Date.now() - new Date(raw.data.vytvorene)) / 3600000;
  if (raw.seen && Date.now() - raw.seen > MINI_MINUTES * 60000) fail(`Mini sa neozvalo od ${date(raw.seen)} ${time(raw.seen)}. Kým nebeží, nič sa nezverejní.`);
  else if (hours > STALE_HOURS) fail(`Čísla sú staré ${Math.round(hours)} hodín.`);
  else fail(raw.data.chyby.length ? `Nepodarilo sa zmerať, ukazujem posledný známy stav: ${raw.data.chyby.join('; ')}` : '');
  $('view').replaceChildren(...{ kalendar: calendar, videa: videos, chyba: missing, prehlad: overview }[ui.view]());
}

/** On a phone the calendar is a long list, so it opens at today. */
function showToday() {
  if (SMALL.matches && ui.view === 'kalendar') document.querySelector('.day.today')?.scrollIntoView({ block: 'start' });
}

// MARK: - Menu and accounts

function renderNav() {
  $('nav').replaceChildren(...Object.entries(VIEWS).map(([id, [name, path]]) => el('button', { type: 'button',
    ...(ui.view === id && { 'aria-current': 'page' }), onclick: () => { ui.view = id; remember('view', id); render(); scrollTo(0, 0); showToday(); } },
  icon(path), name)),
  el('button', { type: 'button', className: 'out', onclick: () => backend.signOut() }, icon('M10 4H5v16h5M14 8l4 4-4 4M18 12H9'), 'Odhlásiť'));
}

function renderChannels() {
  const choose = filter => { ui.filter = JSON.stringify(filter) === JSON.stringify(ui.filter) ? null : filter; render(); };
  $('channels').replaceChildren(
    el('div', { className: 'head' }, el('h2', {}, 'Účty'),
      ui.filter && el('button', { type: 'button', className: 'plain small', onclick: () => choose(ui.filter) }, 'Všetky')),
    ...raw.data.jazyky.map(lang => el('section', {},
      el('button', pressed(ui.filter?.lang === lang && !ui.filter.net, { className: 'lang', onclick: () => choose({ lang }) }), LANG[lang]),
      el('div', { className: 'icons' }, model.accounts.filter(a => a.lang === lang).map(a => el('button',
        pressed(ui.filter?.lang === lang && ui.filter.net === a.net, { className: a.stav === 'ok' ? '' : 'off',
          title: `${who(a.net, lang)}${a.stav === 'ok' ? '' : ' – zablokovaný'}`, 'aria-label': who(a.net, lang),
          onclick: () => choose({ lang, net: a.net }) }), logo(a.net)))))));
}

// MARK: - Calendar

const monday = day => { const d = new Date(day.getFullYear(), day.getMonth(), day.getDate()); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d; };
const plus = (day, count) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + count);

function shownDays() {
  if (ui.span === 'week') return Array.from({ length: 7 }, (_, i) => plus(monday(ui.day), i));
  const first = monday(new Date(ui.day.getFullYear(), ui.day.getMonth(), 1));
  const last = new Date(ui.day.getFullYear(), ui.day.getMonth() + 1, 0);
  const days = [];
  for (let d = first; d <= last || days.length % 7; d = plus(d, 1)) days.push(d);
  return days;
}

function postButton(event) {
  const waiting = event.request?.status === 'waiting';
  const clock = event.state === 'failed' ? 'zlyhalo' : event.exact ? time(event.at) : '';
  const thumb = ui.span === 'week' && raw.thumbs?.[event.topic];
  const open = event.request && event.state !== 'public' ? null : link(event.url);
  const props = { className: `post ${{ plan: 'plan', failed: 'failed' }[event.state] ?? ''}`,
    title: [who(event.net, event.lang), event.title, clock, event.post?.zhliadnutia != null && `${num(event.post.zhliadnutia)} pozretí`].filter(Boolean).join('\n') };
  const inner = [thumb && el('img', { src: thumb, alt: '' }), logo(event.net), el('b', {}, event.lang.toUpperCase()),
    el('span', {}, `${clock} ${event.title}`.trim())];
  if (open) return el('a', { ...props, href: open, target: '_blank', rel: 'noopener' }, ...inner);
  return el('button', { ...props, type: 'button', draggable: waiting, onclick: () => details(event),
    ondragstart: e => e.dataTransfer.setData('text/plain', event.request.id) }, ...inner);
}

function dayBox(day, all) {
  const today = dayKey(new Date()), key = dayKey(day), events = all.get(key) ?? [];
  const limit = ui.span === 'week' || SMALL.matches || ui.open === key ? Infinity : DAY_POSTS;
  const label = SMALL.matches || ui.span === 'week' ? day.toLocaleDateString('sk-SK', { weekday: 'short', day: 'numeric', month: 'numeric' }) : day.getDate();
  const box = el('div', { className: `day ${ui.span === 'month' && day.getMonth() !== ui.day.getMonth() ? 'other' : ''} ${key === today ? 'today' : ''}` },
    el('div', { className: 'date' }, el('b', {}, label), key >= today && el('button', { type: 'button', className: 'add',
      'aria-label': `Pridať príspevok na ${date(day)}`, onclick: () => compose({ day }) }, '+')),
    // In a full day the planned and failed posts come first, the published ones may hide.
    (events.length > limit ? events.toSorted((a, b) => (a.state === 'public') - (b.state === 'public')) : events).slice(0, limit).map(postButton),
    events.length > limit && el('button', { type: 'button', className: 'more', onclick: () => { ui.open = key; render(); } }, `+ ${events.length - limit} ďalších`));
  box.ondragover = e => { if (key >= today) { e.preventDefault(); box.classList.add('over'); } };
  box.ondragleave = () => box.classList.remove('over');
  box.ondrop = e => {
    e.preventDefault();
    box.classList.remove('over');
    const request = raw.requests.find(r => r.id === e.dataTransfer.getData('text/plain'));
    if (!request) return;
    const moved = new Date(day.getFullYear(), day.getMonth(), day.getDate(), request.at.getHours(), request.at.getMinutes());
    if (moved < new Date()) fail('Tento čas už prešiel.'); else act(backend.change(request.id, { at: moved }));
  };
  return box;
}

function calendar() {
  const days = shownDays(), all = new Map();
  for (const event of model.events.filter(e => e.at && e.state !== 'hidden' && visible(e)).sort((a, b) => a.at - b.at)) {
    const key = dayKey(event.at);
    all.set(key, [...(all.get(key) ?? []), event]);
  }
  const move = step => { ui.day = ui.span === 'week' ? plus(ui.day, 7 * step) : new Date(ui.day.getFullYear(), ui.day.getMonth() + step, 1); render(); };
  const span = (id, name) => el('button', pressed(ui.span === id, { onclick: () => { ui.span = id; remember('span', id); render(); } }), name);
  const heading = ui.span === 'week' ? `${date(days[0])} – ${date(days[6])}` : ui.day.toLocaleDateString('sk-SK', { month: 'long', year: 'numeric' });
  const bar = el('div', { className: 'bar' }, el('h2', {}, heading),
    el('button', { type: 'button', className: 'plain small', 'aria-label': 'Späť', onclick: () => move(-1) }, '‹'),
    el('button', { type: 'button', className: 'plain small', onclick: () => { ui.day = new Date(); render(); showToday(); } }, 'Dnes'),
    el('button', { type: 'button', className: 'plain small', 'aria-label': 'Ďalej', onclick: () => move(1) }, '›'),
    el('div', { className: 'segment' }, span('week', 'Týždeň'), span('month', 'Mesiac')));
  if (SMALL.matches) {
    const today = dayKey(new Date());
    return [bar, el('div', { className: 'agenda' }, days.filter(d => all.has(dayKey(d)) || dayKey(d) === today).map(d => dayBox(d, all)))];
  }
  return [bar, el('div', { className: `grid ${ui.span}` },
    ui.span === 'month' && ['Po', 'Ut', 'St', 'Št', 'Pi', 'So', 'Ne'].map(d => el('div', { className: 'dow' }, d)), days.map(d => dayBox(d, all)))];
}

// MARK: - Videos

function cell(net, lang, topic) {
  const state = model.status(net, lang, topic.id), events = model.of(net, lang, topic.id);
  const td = el('td', { title: who(net, lang) });
  const label = (text, small) => el('span', {}, small ? el('small', {}, text) : text);
  if (state === 'missing') {
    if (topic.archiv || (topic.jazyky && !topic.jazyky.includes(lang))) { td.className = 'off'; td.append(label('–')); return td; }
    td.className = 'miss';
    td.append(topic.typ === 'short' ? el('button', { type: 'button', 'aria-label': `Doplniť ${who(net, lang)}: ${topic.nazov}`,
      onclick: () => compose({ topic: topic.id, accounts: [{ net, lang }] }) }, 'Doplniť') : label('chýba', true));
  } else if (state === 'none' || state === 'blocked') {
    td.className = 'off';
    td.append(label(state === 'none' ? '–' : 'blok'));
  } else if (state === 'plan' || state === 'failed') {
    const event = events.find(e => e.state === state);
    td.className = state === 'plan' ? 'plan' : 'miss';
    td.append(el('button', { type: 'button', onclick: () => details(event) }, state === 'plan' ? date(event.at) : 'zlyhalo'));
  } else {
    const shown = events.filter(e => e.state === state), posts = shown.map(e => e.post).filter(Boolean);
    const known = posts.some(p => p.zhliadnutia != null), url = link(shown.find(e => e.url)?.url);
    const inner = el(url ? 'a' : 'span', url ? { href: url, target: '_blank', rel: 'noopener' } : {}, known ? num(sum(posts, 'zhliadnutia')) : '✓');
    if (state === 'hidden') { td.className = 'warn'; inner.append(el('small', {}, HIDDEN[posts[0]?.stav] ?? 'skryté')); }
    if (sum(posts, 'komentare')) inner.append(el('small', {}, `💬 ${sum(posts, 'komentare')}`));
    const measured = posts.find(p => p.zmerane)?.zmerane;
    td.title += `\n${posts[0]?.nazov ?? ''}${measured ? `\nzmerané ${date(new Date(measured))}` : ''}`;
    td.append(inner);
  }
  return td;
}

function videoCard(topic) {
  const languages = ui.filter ? [ui.filter.lang] : raw.data.jazyky;
  const nets = raw.data.siete[topic.typ].filter(net => !ui.filter?.net || net === ui.filter.net);
  const posts = raw.data.prispevky.filter(p => p.tema === topic.id && p.stav === 'verejne');
  const thumb = raw.thumbs?.[topic.id];
  return el('section', { className: `card topic ${thumb ? '' : 'bare'}` }, thumb && el('img', { src: thumb, alt: '' }),
    el('div', {}, el('div', { className: 'head' }, el('h3', {}, topic.nazov), el('span', { className: 'muted' }, `${num(sum(posts, 'zhliadnutia'))} pozretí`)),
      el('table', {}, el('thead', {}, el('tr', {}, el('th', {}), languages.map(l => el('th', { scope: 'col', title: LANG[l] }, l.toUpperCase())))),
        el('tbody', {}, nets.map(net => el('tr', {}, el('th', { scope: 'row', title: net }, logo(net), el('span', { className: 'name' }, net)),
          languages.map(l => cell(net, l, topic))))))));
}

function videos() {
  const kind = (id, name) => el('button', pressed(ui.kind === id, { onclick: () => { ui.kind = id; render(); } }), name);
  const all = model.topics.filter(t => t.typ === ui.kind), loose = raw.data.prispevky.filter(p => p.typ === ui.kind && !p.tema);
  return [el('div', { className: 'bar' }, el('div', { className: 'segment' }, kind('short', 'Shorts'), kind('dlhe', 'Dlhé videá')),
    el('span', { className: 'muted' }, 'Číslo sú pozretia, fialový dátum je plán.')),
  loose.length && el('section', { className: 'card' }, el('h3', {}, 'Nové, ešte nezaradené'), loose.map(p => el('p', {}, `${who(p.siet, p.jazyk)}: `,
    link(p.url) ? el('a', { href: p.url, target: '_blank', rel: 'noopener' }, p.nazov || p.url) : p.nazov))),
  ...all.filter(t => !t.archiv).map(videoCard),
  all.some(t => t.archiv) && el('details', {}, el('summary', {}, 'Staršie videá'), all.filter(t => t.archiv).map(videoCard))].filter(Boolean);
}

// MARK: - Missing

function missing() {
  const items = model.missing().filter(visible);
  if (!items.length) return [el('div', { className: 'card' }, 'Nič nechýba.')];
  return raw.data.jazyky.map(lang => {
    const own = items.filter(i => i.lang === lang);
    return own.length && el('section', { className: 'card' }, el('div', { className: 'bar' }, el('h2', {}, LANG[lang]),
      el('span', { className: 'muted' }, plural(own.length, 'video', 'videá', 'videí'))),
    own.map(i => el('div', { className: 'todo' }, logo(i.net), el('div', {}, model.names[i.topic],
      el('span', { className: 'muted' }, `${i.net} · ${how(i.net, lang, i.kind !== 'short' || model.hasVideo(i.net, lang, i.topic))}`)),
    i.kind === 'short' && el('button', { type: 'button', className: 'plain small', onclick: () => compose({ topic: i.topic, accounts: [i] }) }, 'Doplniť'))));
  }).filter(Boolean);
}

// MARK: - Overview

function meters(title, rows) {
  const most = Math.max(1, ...rows.map(r => r[1]));
  return el('section', { className: 'card' }, el('h2', {}, title), rows.sort((a, b) => b[1] - a[1]).map(([name, value]) =>
    el('div', { className: 'meter' }, el('span', {}, name), el('i', { style: `width:${value / most * 100}%` }), el('b', {}, num(value)))));
}

function overview() {
  const open = raw.data.prispevky.filter(p => p.stav === 'verejne' && visible({ net: p.siet, lang: p.jazyk }));
  const views = test => sum(open.filter(test), 'zhliadnutia');
  const tile = (value, label) => el('div', {}, el('b', {}, num(value)), el('span', { className: 'muted' }, label));
  return [el('section', { className: 'card totals' }, tile(sum(open, 'zhliadnutia'), 'pozretí spolu'), tile(sum(open, 'komentare'), 'komentárov'),
    tile(open.length, 'verejných príspevkov'), tile(model.events.filter(e => e.state === 'plan' && visible(e)).length, 'naplánovaných')),
  el('div', { className: 'two' }, meters('Pozretia podľa siete', Object.keys(NETWORKS).map(n => [n, views(p => p.siet === n)])),
    meters('Pozretia podľa jazyka', raw.data.jazyky.map(l => [LANG[l], views(p => p.jazyk === l)]))),
  el('section', { className: 'card' }, el('h2', {}, 'Účty'), model.accounts.filter(visible).map(a => {
    const info = model.account(a.net, a.lang), url = accountLink(a.net, a.lang);
    const way = a.stav !== 'ok' ? 'zablokovaný' : how(a.net, a.lang);
    return el('div', { className: 'todo' }, logo(a.net), el('div', {}, `${LANG[a.lang]} ${info.meno ?? ''}`,
      el('span', { className: 'muted' }, [way, info.poznamka].filter(Boolean).join(' · '))),
    url && el('a', { href: url, target: '_blank', rel: 'noopener' }, 'Otvoriť'));
  }))];
}

function accountLink(net, lang) {
  const { url, meno } = model.account(net, lang), name = encodeURIComponent((meno ?? '').replace('@', ''));
  if (link(url)) return url;
  return name && { TikTok: `https://www.tiktok.com/@${name}`, X: `https://x.com/${name}`, Instagram: `https://www.instagram.com/${name}/` }[net] || null;
}

// MARK: - Dialog

const dialog = $('composer');
const close = () => { draft = null; dialog.close(); };
const head = title => el('div', { className: 'head' }, el('h2', { id: 'composer-title' }, title),
  el('button', { type: 'button', className: 'plain small', onclick: close }, 'Zavrieť'));

async function act(promise, after) {
  try { await promise; after?.(); } catch (error) {
    const text = `Nepodarilo sa uložiť (${error.code ?? error.message}). Nič sa nezmenilo.`;
    if (draft) { draft.error = text; drawComposer(); } else fail(text);
  }
}

/** A planned or failed post: what it is and what can still be done with it. */
function details(event) {
  const r = event.request, waiting = r?.status === 'waiting';
  const note = { plan: waiting ? 'Čaká vo fronte, dá sa zmeniť aj zrušiť.' : r ? 'Práve sa zverejňuje.'
    : event.buffer ? 'Naplánované v Bufferi, zmeníš ho tam.' : 'Naplánované mimo tejto stránky, zmeníš ho priamo na sieti.', failed: r?.error }[event.state];
  dialog.replaceChildren(el('div', { className: 'compose', style: 'grid-template-columns:minmax(0,1fr)' }, el('div', {}, head(event.title),
    el('p', {}, `${who(event.net, event.lang)} · ${date(event.at)} ${event.exact ? time(event.at) : ''}`),
    el('p', { className: event.state === 'failed' ? 'error' : 'muted' }, note ?? ''),
    el('div', { className: 'foot' },
      r && r.status !== 'running' && el('button', { type: 'button', className: 'plain', onclick: () => act(backend.remove(r.id), close) }, waiting ? 'Zrušiť príspevok' : 'Skryť'),
      waiting && el('button', { type: 'button', className: 'primary', onclick: () => compose({ request: r }) }, 'Upraviť'),
      event.state === 'failed' && el('button', { type: 'button', className: 'primary',
        onclick: () => compose({ topic: event.topic, accounts: [event], replaces: r.id }) }, r.uncertain ? 'Pozrieť a vyriešiť' : 'Skúsiť znova')))));
  if (!dialog.open) dialog.showModal();
}

const id = a => `${a.net}|${a.lang}`;
const CHROME_HOURS = 6;
/** How a video gets to this account. */
const how = (net, lang, hasVideo = true) => !hasVideo ? 'video ešte nemáme' : !model.isAutomatic(net, lang) ? 'treba ručne'
  : model.throughChrome(net, lang) ? 'zverejním cez Chrome' : 'zverejní sa samo';
const local = d => ({ day: dayKey(d), clock: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });

function compose({ topic, accounts = [], day, request, replaces }) {
  const chosen = request ? [{ net: request.network, lang: request.language }] : accounts.map(({ net, lang }) => ({ net, lang }));
  draft = { topic: request?.topic ?? topic ?? model.shorts.at(-1), chosen, active: chosen[0] ? id(chosen[0]) : null, texts: {}, titles: {},
    request, replaces, day, error: '', sure: false, busy: false, play: false };
  if (request) { draft.texts[id(chosen[0])] = request.text; draft.titles[id(chosen[0])] = request.title; }
  setTime(request?.at);
  drawComposer();
  if (!dialog.open) dialog.showModal();
}

function setTime(at) {
  const slot = at ?? model.freeSlot(draft.chosen, draft.day && dayKey(draft.day) > dayKey(new Date()) ? draft.day : new Date());
  Object.assign(draft, local(slot), { touched: Boolean(at) });
}

const textOf = a => draft.texts[id(a)] ?? model.text(a.net, a.lang, draft.topic);
const titleOf = a => draft.titles[id(a)] ?? model.title(a.lang, draft.topic);
const ready = a => model.isAutomatic(a.net, a.lang) && model.hasVideo(a.net, a.lang, draft.topic) && !model.uncertain(a.net, a.lang, draft.topic);

function problem(list, at) {
  if (!list.length) return 'Vyber aspoň jeden účet, na ktorý sa dá zverejniť automaticky.';
  for (const a of list) {
    const text = textOf(a);
    if (!text.trim()) return `Chýba text pre ${who(a.net, a.lang)}.`;
    if (textLength(a.net, text) > TEXT_LIMITS[a.net]) return `Text pre ${who(a.net, a.lang)} je dlhší ako ${num(TEXT_LIMITS[a.net])} znakov.`;
    if (a.net === 'YouTube' && !titleOf(a).trim()) return `Chýba názov pre ${who(a.net, a.lang)}.`;
  }
  return Number.isNaN(at.getTime()) ? 'Vyplň deň a čas.' : at < new Date(Date.now() - 60000) ? 'Tento čas už prešiel.' : '';
}

function send(now) {
  const list = draft.chosen.filter(ready), at = now ? new Date() : new Date(`${draft.day}T${draft.clock}`);
  draft.error = problem(list, at);
  if (draft.error) { draft.sure = false; return drawComposer(); }
  if (now && !draft.sure) { draft.sure = true; return drawComposer(); }
  draft.busy = true;
  drawComposer();
  const fields = a => ({ title: a.net === 'YouTube' ? titleOf(a) : '', text: textOf(a), at });
  const saved = draft.request ? backend.change(draft.request.id, fields(list[0]))
    : backend.add(list.map(a => ({ topic: draft.topic, language: a.lang, network: a.net, ...fields(a) })));
  const replaces = draft.replaces;
  act(saved.catch(e => { draft.busy = false; throw e; }), () => { if (replaces) backend.remove(replaces).catch(() => {}); close(); });
}

function picker() {
  const languages = raw.data.jazyky.map(lang => {
    const icons = model.accounts.filter(a => a.lang === lang).map(a => {
      const taken = ['public', 'plan', 'hidden'].includes(model.status(a.net, lang, draft.topic));
      const only = model.topics.find(t => t.id === draft.topic)?.jazyky, foreign = Boolean(only && !only.includes(lang));
      const blocked = a.stav !== 'ok', on = draft.chosen.some(c => id(c) === id(a));
      const why = foreign ? 'video v tomto jazyku nemáme' : blocked ? 'zablokovaný účet' : taken ? 'video tam už je alebo je naplánované' : how(a.net, lang, model.hasVideo(a.net, lang, draft.topic));
      return el('button', pressed(on, { disabled: Boolean(draft.request) || foreign || blocked || taken, title: `${who(a.net, lang)} – ${why}`, 'aria-label': `${who(a.net, lang)}, ${why}`,
        onclick: () => {
          draft.chosen = on ? draft.chosen.filter(c => id(c) !== id(a)) : [...draft.chosen, { net: a.net, lang }];
          draft.active = on ? draft.chosen[0] && id(draft.chosen[0]) : id(a);
          draft.sure = draft.play = false;
          if (!draft.touched) setTime();
          drawComposer();
        } }), logo(a.net));
    });
    return el('div', {}, el('span', {}, LANG[lang]), el('div', { className: 'icons' }, icons));
  });
  return el('div', { className: 'pick' }, languages);
}

function byHand(a) {
  const url = accountLink(a.net, a.lang), copy = el('button', { type: 'button', className: 'plain small' }, 'Kopírovať text');
  copy.onclick = () => navigator.clipboard.writeText(textOf(a)).then(() => { copy.textContent = 'Skopírované'; }, () => { copy.textContent = 'Nepodarilo sa'; });
  const input = el('input', { type: 'url', id: 'post-url', placeholder: 'https://', autocomplete: 'off' });
  const why = model.uncertain(a.net, a.lang, draft.topic) ? 'Predošlý pokus sa skončil neisto. Pozri účet: ak tam video je, označ ho ako zverejnené.'
    : model.isAutomatic(a.net, a.lang) ? 'Video v tomto jazyku nie je v zásobe, preto ho treba nahrať ručne.' : 'Na tento účet stránka zverejňovať nevie, video treba nahrať ručne.';
  return [el('p', { className: 'warning' }, why),
    el('div', { className: 'row' }, copy, url && el('a', { href: url, target: '_blank', rel: 'noopener' }, 'Otvoriť účet')),
    el('label', { htmlFor: 'post-url' }, 'Odkaz na príspevok (nepovinný)', input),
    el('button', { type: 'button', className: 'plain', onclick: () => {
      if (input.value && !link(input.value)) { draft.error = 'Odkaz musí začínať https://'; return drawComposer(); }
      act(backend.add([{ action: 'mark', topic: draft.topic, language: a.lang, network: a.net, url: input.value, at: new Date() }]), close);
    } }, 'Už je zverejnené')];
}

function preview(a) {
  const video = model.of('YouTube', a?.lang ?? 'sk', draft.topic).find(e => e.state === 'public')?.url?.match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/)?.[1];
  const thumb = raw.thumbs?.[draft.topic];
  const media = draft.play && video ? el('iframe', { src: `https://www.youtube-nocookie.com/embed/${video}?autoplay=1`, title: 'Ukážka videa', allow: 'autoplay; encrypted-media' })
    : thumb ? el('img', { src: thumb, alt: '' }) : 'Bez náhľadu';
  return el('div', { className: 'side' }, el('h3', {}, 'Náhľad'), el('div', { className: 'phone' },
    a && el('div', { className: 'who' }, logo(a.net), model.account(a.net, a.lang).meno ?? LANG[a.lang]),
    el('div', { className: 'media' }, media),
    el('div', { className: 'body', id: 'preview-text' }, a ? textOf(a) : 'Vyber účet.')),
  video && !draft.play && el('button', { type: 'button', className: 'plain small', onclick: () => { draft.play = true; drawComposer(); } }, 'Prehrať video'));
}

function drawComposer() {
  const active = draft.chosen.find(a => id(a) === draft.active), automatic = draft.chosen.filter(ready), left = draft.chosen.length - automatic.length;
  const counter = el('span', { className: 'muted counter' });
  const count = () => {
    const length = textLength(active.net, textOf(active)), most = TEXT_LIMITS[active.net];
    counter.textContent = `${length} / ${most}`;
    counter.classList.toggle('bad', length > most);
  };
  if (active) count();
  const at = new Date(`${draft.day}T${draft.clock}`);
  const crowded = automatic.filter(a => model.onDay(a.net, a.lang, at).some(e => e.request?.id !== draft.request?.id || !e.request));
  const topicSelect = el('select', { id: 'topic', disabled: Boolean(draft.request), onchange: e => {
    Object.assign(draft, { topic: e.target.value, chosen: [], active: null, texts: {}, titles: {}, error: '', sure: false, play: false });
    drawComposer();
  } }, [...model.shorts].reverse().map(t => el('option', { value: t, selected: t === draft.topic }, model.names[t])));
  dialog.replaceChildren(el('div', { className: 'compose' }, el('div', {},
    head(draft.request ? 'Upraviť príspevok' : 'Nový príspevok'),
    el('label', { htmlFor: 'topic' }, 'Video', topicSelect), picker(),
    draft.chosen.length > 1 && el('div', { className: 'tabs' }, draft.chosen.map(a => el('button', pressed(id(a) === draft.active,
      { onclick: () => { draft.active = id(a); draft.play = false; drawComposer(); } }), logo(a.net), a.lang.toUpperCase()))),
    active?.net === 'YouTube' && el('label', { htmlFor: 'yt-title' }, 'Názov', el('input', { id: 'yt-title', maxLength: 100, value: titleOf(active),
      oninput: e => { draft.titles[id(active)] = e.target.value; } })),
    active && el('label', { htmlFor: 'post-text' }, `Text pre ${who(active.net, active.lang)}`, el('textarea', { id: 'post-text', value: textOf(active), oninput: e => {
      draft.texts[id(active)] = e.target.value;
      $('preview-text').textContent = e.target.value;
      count();
    } })), active && counter,
    active && UNORIGINAL.includes(id(active)) && el('p', { className: 'warning' }, 'TikTok na tomto účte už označil rovnaké videá ako neoriginálne. Radšej daj iný strih.'),
    active && !ready(active) && byHand(active),
    active && ready(active) && model.throughChrome(active.net, active.lang) && el('p', { className: 'muted' },
      `Zverejní Claude na mini cez Chrome, kde je účet prihlásený. Trvá to asi 5 až 10 minút. Ak je Chrome zavretý, skúša to ešte ${CHROME_HOURS} hodín.`),
    automatic.length > 0 && el('div', { className: 'when' },
      el('label', { htmlFor: 'day' }, 'Deň', el('input', { id: 'day', type: 'date', value: draft.day, min: dayKey(new Date()),
        onchange: e => { draft.day = e.target.value; draft.touched = true; drawComposer(); } })),
      el('label', { htmlFor: 'clock' }, 'Čas', el('input', { id: 'clock', type: 'time', value: draft.clock,
        onchange: e => { draft.clock = e.target.value; draft.touched = true; } }))),
    crowded.length > 0 && el('p', { className: 'warning' }, `V tento deň už majú video: ${crowded.map(a => who(a.net, a.lang)).join(', ')}. Bezpečnejšie je jedno denne.`),
    left > 0 && automatic.length > 0 && el('p', { className: 'muted' }, `${plural(left, 'účet treba', 'účty treba', 'účtov treba')} urobiť ručne, nájdeš ich v kartách vyššie.`),
    draft.error && el('p', { className: 'error', role: 'alert' }, draft.error),
    (automatic.length > 0 || !draft.chosen.length) && el('div', { className: 'foot' },
      !draft.request && el('button', { type: 'button', className: 'plain', disabled: draft.busy, onclick: () => send(true) },
        draft.sure ? `Naozaj zverejniť: ${plural(automatic.length, 'účet', 'účty', 'účtov')}` : 'Zverejniť teraz'),
      el('button', { type: 'button', className: 'primary', disabled: draft.busy, onclick: () => send(false) },
        draft.request ? 'Uložiť zmenu' : automatic.length > 1 ? `Naplánovať (${automatic.length})` : 'Naplánovať'))),
  preview(active)));
}

// MARK: - Start

export function start(service) {
  backend = service;
  $('new').onclick = () => model && compose({});
  dialog.addEventListener('close', () => { draft = null; });
  SMALL.addEventListener('change', () => model && render());
  $('signin').onclick = () => backend.signIn().catch(error => {
    $('login-error').textContent = `Prihlásenie sa nepodarilo (${error.code ?? error.message}).`;
    $('login-error').hidden = false;
  });
  backend.onUser(user => {
    stop?.();
    stop = null;
    $('login').hidden = Boolean(user);
    $('app').hidden = !user;
    if (user) {
      stop = backend.watch(update, error => {
        $('updated').textContent = '';
        fail(error.code === 'permission-denied' ? 'Tento účet nemá prístup. Odhlás sa a použi svoj hlavný Google účet.' : `Údaje sa nepodarilo načítať (${error.code}).`);
        if (!model) $('nav').replaceChildren(el('button', { type: 'button', className: 'out', onclick: () => backend.signOut() }, 'Odhlásiť'));
      });
    }
  });
}
