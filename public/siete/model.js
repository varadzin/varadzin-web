// Pure rules of the page: what is where, what is planned, what is missing. No DOM, no network.
export const LANG = { sk: 'Slovenčina', ro: 'Rumunčina', es: 'Španielčina', bg: 'Bulharčina',
  uk: 'Ukrajinčina', pl: 'Poľština', hu: 'Maďarčina' };
export const NETWORKS = { YouTube: 'youtube', TikTok: 'tiktok', Instagram: 'ig', Facebook: 'fb', X: 'x' };
export const TEXT_LIMITS = { X: 280, TikTok: 2200, Instagram: 2200, YouTube: 5000, Facebook: 5000 };
// The websites count visits by this mark in our links.
const SOURCE = { YouTube: 'yt', TikTok: 'tt', Instagram: 'ig', Facebook: 'fb', X: 'x' };
const X_LINK = 23, WIDE_FROM = 0x10FF;
const POST_HOUR = 18;

export const sum = (posts, field) => posts.reduce((n, p) => n + (p[field] ?? 0), 0);
export const dayKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Length as X counts it: a link is 23, letters outside the Latin and Cyrillic range and emoji are 2. */
export function xLength(text) {
  const links = text.match(/https?:\/\/\S+/g) ?? [];
  const rest = text.replace(/https?:\/\/\S+/g, '');
  return links.length * X_LINK + [...rest].reduce((n, c) => n + (c.codePointAt(0) > WIDE_FROM && !/[\u2000-\u200D\u2010-\u201F\u2032-\u2037]/.test(c) ? 2 : 1), 0);
}

export const textLength = (net, text) => net === 'X' ? xLength(text) : text.length;

export function createModel({ data, content, requests }) {
  const topics = data.temy.filter(t => t.typ === 'short' || t.typ === 'dlhe');
  const names = Object.fromEntries(topics.map(t => [t.id, t.nazov]));
  for (const [id, t] of Object.entries(content.topics)) names[id] ??= t.name;
  const account = (net, lang) => data.ucty[net]?.[lang] ?? { stav: 'nema' };
  const stock = (topic, lang) => content.topics[topic]?.languages[lang];
  const record = (net, lang, topic) => stock(topic, lang)?.records[NETWORKS[net]];
  // Accounts without an API: the mini posts there through a signed-in Chrome.
  const throughChrome = (net, lang) => content.browser?.[net]?.includes(lang) ?? false;
  const isAutomatic = (net, lang) => (content.automatic[net]?.includes(lang) ?? false) || throughChrome(net, lang);
  const hasVideo = (net, lang, topic) => stock(topic, lang)?.video.includes(net) ?? false;

  const key = (net, lang, topic) => `${net}|${lang}|${topic}`;
  const events = [], byKey = new Map();
  const put = event => {
    events.push(event);
    if (!event.topic) return;
    const id = key(event.net, event.lang, event.topic);
    byKey.set(id, [...(byKey.get(id) ?? []), event]);
  };
  const at = value => value.length > 10 ? new Date(value) : new Date(`${value}T12:00`);

  for (const p of data.prispevky) {
    if (p.stav === 'naplanovane' && p.datum) {
      put({ state: 'plan', net: p.siet, lang: p.jazyk, topic: p.tema, at: at(p.datum), exact: true, title: names[p.tema] ?? p.nazov, url: p.url, post: p });
    } else {
      put({ state: p.stav === 'verejne' ? 'public' : 'hidden', net: p.siet, lang: p.jazyk, topic: p.tema,
        at: p.datum ? at(p.datum) : null, exact: p.datum?.length > 10, title: names[p.tema] ?? p.nazov, url: p.url, post: p });
    }
  }
  // Requests of this page. A finished one counts only until the measured data shows the post.
  for (const r of requests) {
    const known = byKey.get(key(r.network, r.language, r.topic)) ?? [];
    const base = { net: r.network, lang: r.language, topic: r.topic, at: r.at, exact: true, title: names[r.topic] ?? r.topic, request: r };
    if (r.status === 'waiting' || r.status === 'running') put({ ...base, state: 'plan' });
    else if (r.status === 'failed' && !known.some(e => e.state === 'public')) put({ ...base, state: 'failed' });
    else if (r.status === 'done' && !known.length) put({ ...base, state: 'public', url: r.url });
  }
  // Notes next to the videos: what other tools published or planned since the last measurement.
  for (const [topic, t] of Object.entries(content.topics)) {
    for (const [lang, entry] of Object.entries(t.languages)) {
      for (const net of Object.keys(NETWORKS)) {
        const note = entry.records[NETWORKS[net]];
        const known = byKey.get(key(net, lang, topic)) ?? [];
        if (!note?.id || !note.kedy || known.some(e => e.state !== 'failed')) continue;
        const when = new Date(note.kedy.replace(' ', 'T').padEnd(16, 'T12:00'));
        if (account(net, lang).stav !== 'ok' && net !== 'YouTube') continue;
        put({ state: when > new Date() ? 'plan' : 'public', net, lang, topic, at: when, exact: note.kedy.length > 10,
          title: names[topic], url: note.url, buffer: String(note.id).startsWith('buffer:') });
      }
    }
  }

  /** public | hidden | plan | failed | missing | blocked | none */
  function status(net, lang, topic) {
    const states = (byKey.get(key(net, lang, topic)) ?? []).map(e => e.state);
    const found = ['public', 'plan', 'failed', 'hidden'].find(s => states.includes(s));
    if (found) return found;
    const stav = net === 'YouTube' ? 'ok' : account(net, lang).stav;
    return { nema: 'none', blokovany: 'blocked' }[stav] ?? 'missing';
  }

  const accounts = data.jazyky.flatMap(lang => Object.keys(NETWORKS)
    .map(net => ({ net, lang, stav: net === 'YouTube' ? 'ok' : account(net, lang).stav }))
    .filter(a => a.stav !== 'nema'));

  function missing() {
    return topics.filter(t => !t.archiv).flatMap(t => (t.jazyky ?? data.jazyky).flatMap(lang => data.siete[t.typ]
      .filter(net => status(net, lang, t.id) === 'missing').map(net => ({ net, lang, topic: t.id, kind: t.typ }))));
  }

  /** The text to start from. Only prepared texts: X never gets the long one, it would not fit. */
  function text(net, lang, topic) {
    const t = stock(topic, lang)?.texts ?? {};
    const found = net === 'X' ? t.x : t[NETWORKS[net]] ?? t.fb ?? t.youtube;
    return (found ?? '').replace(/([?&]zdroj=)\w+/g, `$1${SOURCE[net]}`);
  }

  /** First 18:00 on which none of the accounts has a video yet. */
  function freeSlot(chosen, now = new Date()) {
    const slot = new Date(now.getFullYear(), now.getMonth(), now.getDate(), POST_HOUR);
    if (slot - now < 5 * 60000) slot.setDate(slot.getDate() + 1);
    while (chosen.some(a => onDay(a.net, a.lang, slot).length)) slot.setDate(slot.getDate() + 1);
    return slot;
  }
  const onDay = (net, lang, day) => events.filter(e => e.net === net && e.lang === lang && e.at
    && ['public', 'plan'].includes(e.state) && dayKey(e.at) === dayKey(day));

  return { data, topics, names, account, accounts, events, status, missing, text, freeSlot, onDay, isAutomatic, throughChrome, hasVideo,
    of: (net, lang, topic) => byKey.get(key(net, lang, topic)) ?? [],
    uncertain: (net, lang, topic) => Boolean(record(net, lang, topic)?.neiste),
    title: (lang, topic) => stock(topic, lang)?.texts.title ?? '',
    shorts: [...new Set([...topics.filter(t => t.typ === 'short').map(t => t.id), ...Object.keys(content.topics)])]
      .filter(id => content.topics[id]) };
}
