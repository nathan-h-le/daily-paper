// Tap a German word of an opened story: meaning, word parts, how to remember it, word family, look-alikes.
// Everything is looked up in the browser (Wiktionary, Google Translate); there is no key and no server.
//
// The lookups are SubTrans' study.js, dictionary.js and roots.js (github.com/nathan-h-le/subtrans), almost
// unchanged, so fixes there can be copied over. The popup at the end belongs to this page.
// One function around it all: "Update now" writes the new page into the same window, which runs this again.
(() => {
'use strict';

// ── Lookups, from SubTrans ────────────────────────────────────────────────────

/** The noun templates of a page's German section: {{de-noun|f,,^e}}, one for each gender or meaning. */
function nounTemplates(wikitext) {
  const start = wikitext.indexOf('==German==');
  if (start < 0) return [];
  const rest = wikitext.slice(start + 10);
  const end = rest.search(/\n==[^=]/);
  return (end < 0 ? rest : rest.slice(0, end)).match(/\{\{de-(?:noun|proper noun)\|[^{}]*\}\}/g) ?? [];
}

/**
 * Gender and plural from a noun template that Wiktionary itself has filled in. Its rules (umlauts,
 * weak nouns, default endings) are too many to do over again here.
 * @param {string} expanded  … <span class="gender">…m…</span> (…, <i>plural</i> <b>[[:Tage#German|Tage]]</b>)
 * @returns {{ gender: 'm'|'f'|'n'|'p'|null, plural: string|null }}
 */
function nounFromTemplate(expanded) {
  const gender = expanded.match(/title="(masculine|feminine|neuter|plural)/)?.[1]?.[0] ?? null;
  const plural = expanded.match(/<i>plural<\/i>[\s\S]{0,300}?\[\[(?:[^\]|]*\|)?([^\]|]+)\]\]/)?.[1] ?? null;
  return { gender, plural: gender === 'p' ? null : plural };
}

// Dictionary lookups (German or English words) via English Wiktionary (free, no key).
// Gives: part of speech, base form (weiß → wissen, went → go), German noun gender (der/die/das), meanings.
// Loaded by background.js (importScripts) and by Node for testing (module.exports).

const WIKT = 'https://en.wiktionary.org';
const WIKT_HEADERS = { 'Api-User-Agent': 'BerlinBriefing/1.0 (headline reader)' };
const ARTICLE = { m: 'der', f: 'die', n: 'das', p: 'die (Pl.)' };
const PRONOUNS = {
  de: new Set(['ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'man']),
  en: new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they']),
};
// After the verb: "Das weiß ich nicht". Without "sie" and "ihr", which can also be objects or "her".
const PRONOUN_AFTER_VERB = new Set(['ich', 'du', 'er', 'es', 'wir', 'man']);
const POS_DE = {
  Noun: 'Substantiv', 'Proper noun': 'Eigenname', Verb: 'Verb', Adjective: 'Adjektiv',
  Adverb: 'Adverb', Pronoun: 'Pronomen', Preposition: 'Präposition', Conjunction: 'Konjunktion',
  Article: 'Artikel', Determiner: 'Determinativ', Particle: 'Partikel', Interjection: 'Interjektion',
  Numeral: 'Numerale', Contraction: 'Kontraktion', Participle: 'Partizip',
};
const POS_VI = {
  Noun: 'Danh từ', 'Proper noun': 'Danh từ riêng', Verb: 'Động từ', Adjective: 'Tính từ',
  Adverb: 'Trạng từ', Pronoun: 'Đại từ', Preposition: 'Giới từ', Conjunction: 'Liên từ',
  Article: 'Mạo từ', Determiner: 'Hạn định từ', Particle: 'Tiểu từ', Interjection: 'Thán từ',
  Numeral: 'Số từ', Contraction: 'Từ rút gọn', Participle: 'Phân từ',
};

// Grammar terms: a fixed glossary beats machine translation ("accusative" ≠ "buộc tội").
// English verb forms first, so "simple past" isn't caught by the German "past participle" rule.
const GRAMMAR_VI_EN = [
  [/simple past( tense)?/g, 'quá khứ đơn (V2)'], [/past participle/g, 'quá khứ phân từ (V3)'],
  [/present participle/g, 'hiện tại phân từ (V-ing)'], [/simple present/g, 'hiện tại đơn'],
  [/indicative/g, ''], [/third-person/g, 'ngôi 3'], [/singular/g, 'số ít'], [/plural/g, 'số nhiều'],
  [/comparative/g, 'so sánh hơn'], [/superlative/g, 'so sánh nhất'],
];
const GRAMMAR_VI = [
  [/first\/third-person/g, 'ngôi 1/3'], [/first\/second\/third-person/g, 'ngôi 1/2/3'],
  [/first-person/g, 'ngôi 1'], [/second-person/g, 'ngôi 2'], [/third-person/g, 'ngôi 3'],
  [/singular/g, 'số ít'], [/plural/g, 'số nhiều'],
  [/nominative/g, 'chủ cách (Nom.)'], [/accusative/g, 'đối cách (Akk.)'],
  [/dative/g, 'tặng cách (Dat.)'], [/genitive/g, 'sở hữu cách (Gen.)'],
  [/subjunctive II/g, 'giả định II (Konjunktiv II)'], [/subjunctive I/g, 'giả định I (Konjunktiv I)'],
  [/past participle/g, 'phân từ II (Partizip II)'], [/present participle/g, 'phân từ I (Partizip I)'],
  [/preterite/g, 'quá khứ (Präteritum)'], [/present/g, 'hiện tại (Präsens)'],
  [/imperative/g, 'mệnh lệnh (Imperativ)'], [/infinitive/g, 'nguyên mẫu'],
  [/strong/g, 'mạnh'], [/weak/g, 'yếu'], [/mixed/g, 'hỗn hợp'],
  [/masculine/g, 'giống đực'], [/feminine/g, 'giống cái'], [/neuter/g, 'giống trung'],
  [/comparative/g, 'so sánh hơn'], [/superlative/g, 'so sánh nhất'],
  [/degree/g, ''],
];
// Labels both languages share. Whole words: "nonstandard" has an "and" in it.
const LABELS_VI = [
  [/\b(alternative|obsolete|archaic|informal|nonstandard|colloquial) (form|spelling|letter-case form)\b/g, (_, kind, what) =>
    `${what === 'spelling' ? 'cách viết' : 'dạng'} ${{ alternative: 'khác', obsolete: 'cũ', archaic: 'cổ' }[kind] ?? 'thông tục'}`],
  [/\bcontraction\b/g, 'dạng rút gọn'], [/\babbreviation\b/g, 'viết tắt'], [/\bmisspelling\b/g, 'viết sai chính tả'],
  [/\b(nonstandard|colloquial|informal)\b/g, 'thông tục'], [/\bform\b/g, 'dạng'], [/\band\b/g, 'và'],
];
const grammarVi = (t, sl) =>
  [...(sl === 'en' ? GRAMMAR_VI_EN : GRAMMAR_VI), ...LABELS_VI].reduce((s, [re, vi]) => s.replace(re, vi), t).replace(/\s+/g, ' ').trim();

/** 'Noun' (Wiktionary) or 'noun' (Google) in the learner's language */
const posName = (pos, tl) => ({ vi: POS_VI, de: POS_DE }[tl]?.[pos.replace(/^./, (c) => c.toUpperCase())] ?? pos);

const stripHtml = (h) =>
  h.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const dictCache = new Map();

// Cache the promise, but forget failures (e.g. HTTP 429) so a later click can retry.
function cached(key, load, fallback) {
  if (!dictCache.has(key)) {
    dictCache.set(
      key,
      load().catch(() => {
        dictCache.delete(key);
        return fallback;
      })
    );
  }
  return dictCache.get(key);
}

async function getJson(url) {
  const r = await fetch(url, { headers: WIKT_HEADERS });
  if (!r.ok) throw new Error(`Wiktionary HTTP ${r.status}`);
  return r.json();
}

// The REST response is keyed by language code: { de: [...], en: [...], ... }
async function wiktDefinitions(word, sl = 'de') {
  return cached(
    `def|${sl}|${word}`,
    async () => {
      try {
        return (await getJson(`${WIKT}/api/rest_v1/page/definition/${encodeURIComponent(word)}`))[sl] ?? [];
      } catch (e) {
        if (/HTTP 404/.test(e.message)) return []; // word simply not in Wiktionary: cache that
        throw e;
      }
    },
    []
  );
}

// The wikitext of a page ('' if there is none), from the English or the German Wiktionary. Failures
// are not kept, and reach the caller.
const pageCache = new Map();
function wiktPage(word, edition = 'en') {
  const key = `${edition}|${word}`;
  if (!pageCache.has(key)) {
    const url = `https://${edition}.wiktionary.org/w/api.php?format=json&formatversion=2&origin=*&action=parse&prop=wikitext&page=${encodeURIComponent(word)}`;
    const page = getJson(url).then((r) => r.parse?.wikitext ?? '');
    page.catch(() => pageCache.delete(key));
    pageCache.set(key, page);
  }
  return pageCache.get(key);
}

// Genders and plurals of a noun: "Gehalt" → [{ gender: 'm', … }, { gender: 'n', plural: 'Gehälter' }].
// The page only holds a short template; Wiktionary is asked to fill it in (see study.js).
const nounTools = { nounTemplates, nounFromTemplate };
async function wiktNoun(word) {
  return cached(
    'noun|' + word,
    async () => {
      const api = `${WIKT}/w/api.php?format=json&formatversion=2&origin=*`;
      const templates = nounTools.nounTemplates(await wiktPage(word));
      if (!templates.length) return [];
      const text = templates.slice(0, 8).join('@@');
      const filled = await getJson(
        `${api}&action=expandtemplates&prop=wikitext&title=${encodeURIComponent(word)}&text=${encodeURIComponent(text)}`
      );
      return (filled.expandtemplates?.wikitext ?? '').split('@@').map(nounTools.nounFromTemplate);
    },
    []
  );
}

/** Which entry is meant? The one with the gender the line shows; otherwise name every article. */
function articleAndPlural(nouns, gender) {
  const known = nouns.filter((n) => n.gender);
  const fits = known.find((n) => n.gender === gender);
  const list = fits ? [fits] : known;
  const genders = [...new Set(list.map((n) => n.gender))];
  return {
    article: genders.length ? genders.map((g) => ARTICLE[g]).join('/') : null,
    plural: genders.length === 1 ? list.find((n) => n.plural)?.plural ?? null : null,
  };
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Turn Wiktionary entries into groups: { pos, headword, lemma, texts[], nth }
// nth: which noun of the page it is. "der See" (lake) and "die See" (sea) are two entries.
function groupEntries(entries, headword) {
  const groups = new Map();
  let nouns = 0;
  for (const e of entries) {
    let nth = null;
    for (const d of e.definitions ?? []) {
      const html = d.definition ?? '';
      let text = stripHtml(html);
      if (!text) continue;
      // "female equivalent of Freund: girlfriend" is a word of its own: die Freundin, not der Freund.
      const equivalent = text.match(/^(?:fe)?male equivalent of [^:(]+[:(]?\s*(.*?)\)?$/);
      if (equivalent?.[1]) text = equivalent[1];
      const lemma = !equivalent && html.includes('form-of-definition')
        ? html.match(/form-of-definition-link[\s\S]*?title="([^"]+)"/)?.[1] ?? null
        : null;
      if (lemma) text = text.replace(new RegExp(`\\s+of\\s+${escapeRegex(lemma)}.*$`), ''); // "… present of wissen" → "… present"
      else if (/noun/i.test(e.partOfSpeech)) nth ??= nouns++;
      const k = `${e.partOfSpeech}|${headword}|${lemma ?? nth ?? ''}`;
      if (!groups.has(k)) groups.set(k, { pos: e.partOfSpeech, headword, lemma, texts: [], nth: lemma ? null : nth });
      const g = groups.get(k);
      if (g.texts.length < 8 && !g.texts.includes(text)) g.texts.push(text);
    }
  }
  return [...groups.values()];
}

// Cheap context ranking: "ich weiß" → verb first; "das Weiß" (capitalised mid-sentence) → noun first.
// English: "I left" → verb first. (Capitalisation says nothing about nouns in English.)
function rankGroups(groups, word, ctx, sl = 'de') {
  const midSentence = !ctx.sentenceStart;
  const prev = ctx.prev?.toLowerCase(); // "Ich liebe dich": the pronoun may open the sentence
  const capital = sl === 'de' && midSentence && /^\p{Lu}/u.test(word); // surely a noun: "ob er Essen kauft"
  const besidePronoun = !capital && (PRONOUNS[sl]?.has(prev) || (sl === 'de' && PRONOUN_AFTER_VERB.has(ctx.next?.toLowerCase())));
  const score = (g) => {
    let s = 0;
    if (g.headword === word) s += 1;
    // "I saw him": the past of a common verb comes before a rare verb "to saw".
    if (besidePronoun && g.pos === 'Verb') s += sl === 'en' && g.lemma ? 4 : 3;
    // "das Leben": "life", not just "gerund of leben".
    if (/^gerund\b/.test(g.texts[0])) s -= 2;
    if (sl !== 'de') return s;
    const isNoun = /noun/i.test(g.pos);
    if (midSentence && /^\p{Lu}/u.test(word) && isNoun) s += 2;
    if (midSentence && /^\p{Ll}/u.test(word) && isNoun) s -= 2;
    return s;
  };
  return groups
    .map((g, i) => ({ g, i, s: score(g) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.g);
}

/**
 * Wiktionary often starts with a rare meaning: "aufhören" with "to listen up", "Gehalt" with
 * "content". The one Google's translation agrees with is the usual one: put it first.
 * @param {string[]} texts  meanings, in English
 * @param {string} usual    Google's English translation of the word ("stop", "salary")
 */
function usualFirst(texts, usual) {
  const word = (usual ?? '').toLowerCase().replace(/^(to|the|an?) /, '').trim();
  if (!word) return texts;
  const re = new RegExp(`(?<![\\p{L}])${escapeRegex(word)}(?![\\p{L}])`, 'iu');
  // In front of a bracket or a comma-long explanation the word counts, inside "[with …]" it doesn't.
  const fits = (t) => re.test(t.replace(/\[[^\]]*\]|\([^)]*\)/g, ''));
  return [...texts.filter(fits), ...texts.filter((t) => !fits(t))];
}

/**
 * "turnover, revenue, sales" is "doanh thu" three times in Vietnamese: each meaning once, over all lines.
 * Commas in brackets belong to an explanation.
 */
function onceEach(texts) {
  const seen = new Set();
  return texts.flatMap((text) => {
    const senses = text.split(/[,;](?![^([]*[)\]])/).map((t) => t.trim()).filter(Boolean);
    const fresh = senses.filter((t) => {
      const key = t.toLowerCase().replace(/^để /, '');
      return !seen.has(key) && seen.add(key);
    });
    return fresh.length === senses.length ? [text] : fresh.length ? [fresh.join(', ')] : [];
  });
}

/**
 * @param {string} word
 * @param {{prev?: string, next?: string, sentenceStart?: boolean, gender?: 'm'|'f'|'n'}} ctx
 *   the words beside it, and the gender the line was coloured with
 * @param {string} sl  word language: 'de' | 'en'
 * @param {string} tl  'vi' | 'en' | 'de'
 * @param {(texts: string[], sl: string, tl: string) => Promise<string[]>} translate
 */
async function lookupDictionary(word, ctx, sl, tl, translate) {
  // Try the word as written plus the other capitalisation (sentence-initial "Morgen" vs "morgen").
  // English only needs the lower-case form ("Went" at the start of a line → "went").
  const alt =
    sl === 'en'
      ? word.toLowerCase()
      : /^\p{Lu}/u.test(word) ? word.toLowerCase() : word[0].toUpperCase() + word.slice(1);
  const variants = alt === word ? [word] : [word, alt];
  const pages = await Promise.all(variants.map((v) => wiktDefinitions(v, sl)));
  const all = variants.flatMap((v, i) => groupEntries(pages[i], v));
  const groups = rankGroups(all, word, ctx, sl).slice(0, 4);
  if (!groups.length) return { found: false, groups: [] };

  const bases = [...new Set(groups.map((g) => g.lemma ?? g.headword))];
  const usualMeanings = translate(bases, sl, 'en').catch(() => []);

  // Fill in base-form meaning (wissen: "to know") and noun gender (der Hund).
  await Promise.all(
    groups.map(async (g) => {
      const isNoun = /noun/i.test(g.pos);
      const usual = (await usualMeanings)[bases.indexOf(g.lemma ?? g.headword)];
      if (g.lemma) {
        // "gelesen" is listed as a participle (or adjective), its base form "lesen" as a verb.
        const lemmaGroups = groupEntries(await wiktDefinitions(g.lemma, sl), g.lemma).filter((lg) => !lg.lemma);
        lemmaGroups.sort((a, b) => (b.pos === g.pos) - (a.pos === g.pos) || (b.pos === 'Verb') - (a.pos === 'Verb'));
        if (!/^(Participle|Noun)$/.test(g.pos)) lemmaGroups.splice(0, Infinity, ...lemmaGroups.filter((lg) => lg.pos === g.pos));
        g.lemmaTexts = usualFirst(lemmaGroups[0]?.texts ?? [], usual).slice(0, 2);
      } else {
        const sorted = usualFirst(g.texts, usual);
        g.usual = sorted[0] !== g.texts[0] || usualFirst(['', g.texts[0]], usual)[0] !== '';
        // "female equivalent of Freund" says little: the translation first, then that.
        g.texts = /^(fe)?male equivalent of/.test(sorted[0]) && usual ? [usual, ...sorted] : sorted;
      }
      g.texts = g.texts.slice(0, 3);
      if (isNoun && sl === 'de') {
        const nouns = await wiktNoun(g.lemma ?? g.headword);
        // As many templates as entries: they stand in the same order, so each entry has its own article.
        const entries = all.filter((x) => x.nth !== null && x.headword === g.headword).length;
        const own = g.nth !== null && nouns.length === entries ? [nouns[g.nth]] : nouns;
        Object.assign(g, articleAndPlural(own, ctx.gender));
      }
      g.posLabel = posName(g.pos, tl);
    })
  );

  // "die See" in the line: the entry with that article comes before "der See". Without a gender,
  // the entry with the usual meaning: "das Gehalt", salary.
  const firstNoun = groups.findIndex((g) => /noun/i.test(g.pos));
  const meant = groups.findIndex((g) => /noun/i.test(g.pos) && (ctx.gender ? g.article === ARTICLE[ctx.gender] : g.usual));
  if (firstNoun >= 0 && meant > firstNoun) groups.splice(firstNoun, 0, ...groups.splice(meant, 1));

  // Wiktionary is in English: translate the glosses into the target language.
  // Vietnamese grammar descriptions use the fixed glossary; German ones go through Google.
  if (tl !== 'en') {
    const viaGlossary = (g) => g.lemma && tl === 'vi';
    const glosses = groups.flatMap((g) => [...(viaGlossary(g) ? [] : g.texts), ...(g.lemmaTexts ?? [])]);
    const out = glosses.length ? await translate(glosses, 'en', tl).catch(() => glosses) : [];
    let k = 0;
    for (const g of groups) {
      g.texts = viaGlossary(g) ? g.texts.map((t) => grammarVi(t, sl)) : onceEach(g.texts.map(() => out[k++]));
      if (g.lemmaTexts) g.lemmaTexts = onceEach(g.lemmaTexts.map(() => out[k++]));
    }
  }
  return { found: true, groups };
}

/**
 * Split verbs: which of these is a verb? "aufhörst" is one, "aufnicht" isn't. Wiktionary knows.
 * @param {string[]} compounds  particle + word, for each word that could be the verb
 * @returns {Promise<{ index: number, groups: object[] } | null>}
 */
async function lookupSeparable(compounds, tl, translate) {
  // Commands lack an ending and have no page of their own: "Hör auf!" → aufhören
  const titles = compounds.flatMap((c, index) => [c, `${c}en`].map((title) => ({ title, index })));
  const url = `${WIKT}/w/api.php?format=json&formatversion=2&origin=*&action=query&titles=${encodeURIComponent(titles.map((t) => t.title).join('|'))}`;
  const { query } = await getJson(url);
  const missing = new Set((query?.pages ?? []).filter((p) => p.missing || p.invalid).map((p) => p.title));
  for (const { title, index } of titles.filter((t) => !missing.has(t.title))) {
    const { groups } = await lookupDictionary(title, { prev: 'ich' }, 'de', tl, translate);
    const verb = groups.find((g) => g.pos === 'Verb');
    if (verb) return { index, groups: [verb] };
  }
  return null;
}

// Where a German word comes from: der Landwirt = das Land + der Wirt, its family (die Landwirtschaft)
// and the words it is easily mixed up with (der Gastwirt).
// From English Wiktionary (the parts, with their meanings) and German Wiktionary (more words).
// Loaded by background.js after dictionary.js, and by Node for testing.

const rootTools = { wiktPage, getJson, cached, wiktDefinitions, groupEntries, usualFirst };

// What the common prefixes and endings do. Wiktionary mostly leaves that out.
const AFFIXES = {
  vi: {
    'ver-': 'thay đổi, làm sai, hoàn tất', 'be-': 'tác động lên cái gì', 'ent-': 'tách ra, bắt đầu', 'er-': 'đạt được, trở nên',
    'zer-': 'vỡ ra, hỏng', 'miss-': 'sai, xấu', 'un-': 'không', 'ur-': 'gốc, rất xưa', 'ge-': 'tập hợp, kết quả',
    'ab-': 'rời ra, xuống', 'an-': 'vào, bắt đầu', 'auf-': 'lên, mở ra', 'aus-': 'ra ngoài, hết', 'bei-': 'bên cạnh, góp vào',
    'ein-': 'vào trong', 'mit-': 'cùng', 'nach-': 'theo sau, lại', 'vor-': 'trước', 'zu-': 'về phía, đóng lại', 'um-': 'quanh, đổi',
    'über-': 'qua, quá mức', 'unter-': 'dưới', 'durch-': 'xuyên qua', 'wider-': 'chống lại', 'wieder-': 'lại', 'zurück-': 'trở lại',
    'weg-': 'đi mất', 'her-': 'về phía này', 'hin-': 'về phía kia', 'los-': 'rời ra, bắt đầu', 'zusammen-': 'cùng nhau',
    '-ung': 'danh từ chỉ việc, kết quả', '-heit': 'danh từ chỉ tính chất', '-keit': 'danh từ chỉ tính chất', '-igkeit': 'danh từ chỉ tính chất',
    '-schaft': 'nhóm, mối quan hệ', '-tum': 'tình trạng, lĩnh vực', '-nis': 'danh từ chỉ kết quả', '-er': 'người, vật làm việc đó',
    '-ler': 'người làm việc đó', '-in': 'nữ', '-chen': 'nhỏ, đáng yêu', '-lein': 'nhỏ, đáng yêu', '-ei': 'nơi làm, việc làm',
    '-erei': 'nơi làm, việc làm', '-ling': 'người, vật có tính chất đó', '-lich': 'có tính chất', '-ig': 'có tính chất', '-isch': 'thuộc về',
    '-bar': 'có thể được', '-los': 'không có', '-sam': 'có tính', '-haft': 'giống như', '-voll': 'đầy', '-frei': 'không có, miễn',
    '-weise': 'theo cách', '-erweise': 'theo cách', '-reich': 'nhiều, giàu', '-mäßig': 'theo kiểu', '-wärts': 'về hướng', '-en': 'thành động từ', '-n': 'thành động từ', '-ieren': 'thành động từ', '-eln': 'thành động từ', '-ern': 'thành động từ',
  },
  en: {
    'ver-': 'change, wrongly, completely', 'be-': 'acting on something', 'ent-': 'away, starting', 'er-': 'achieving, becoming',
    'zer-': 'to pieces', 'miss-': 'wrongly', 'un-': 'not', 'ur-': 'original', 'ge-': 'collection, result',
    'ab-': 'off, down', 'an-': 'on, starting', 'auf-': 'up, open', 'aus-': 'out', 'bei-': 'beside', 'ein-': 'into', 'mit-': 'with',
    'nach-': 'after', 'vor-': 'before', 'zu-': 'towards, shut', 'um-': 'around, changing', 'über-': 'over', 'unter-': 'under',
    'durch-': 'through', 'wider-': 'against', 'wieder-': 'again', 'zurück-': 'back', 'weg-': 'away', 'her-': 'towards here',
    'hin-': 'towards there', 'los-': 'off, starting', 'zusammen-': 'together',
    '-ung': 'noun: action, result', '-heit': '-ness', '-keit': '-ness', '-igkeit': '-ness', '-schaft': '-ship', '-tum': '-dom',
    '-nis': 'noun: result', '-er': 'person or thing that does it', '-ler': 'person who does it', '-in': 'female', '-chen': 'little', '-lein': 'little',
    '-ei': 'place, activity', '-erei': 'place, activity', '-ling': 'person or thing like that', '-lich': '-ly, -like', '-ig': '-y',
    '-isch': '-ish', '-bar': '-able', '-los': '-less', '-sam': '-some', '-haft': '-like', '-voll': '-ful', '-frei': '-free',
    '-weise': '-wise', '-erweise': '-ly', '-reich': 'rich in', '-mäßig': 'in the way of', '-wärts': '-wards', '-en': 'makes a verb', '-n': 'makes a verb', '-ieren': 'makes a verb', '-eln': 'makes a verb', '-ern': 'makes a verb',
  },
};

const foldWord = (s) =>
  s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}]/gu, '');
const isAffix = (w) => /^-|-$/.test(w);
const unlink = (s) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');

/** The German part of an English Wiktionary page. */
function germanSection(wikitext) {
  const rest = wikitext.split(/^==German==\s*$/m)[1] ?? '';
  return rest.split(/^==[^=]/m)[0];
}

const PART_TEMPLATES = /^(compound|com\+?|affix|af\+?|prefix|pre|suffix|suf|confix|con|surf|surface analysis|univ|univerbation|ety)$/;

/** {{compound|de|Land|Wirt|t1=land|t2=host}} → [{ word: 'Land', gloss: 'land' }, …] */
function partsOfTemplate(template) {
  const [name, lang, ...args] = template.slice(2, -2).split('|').map((s) => s.trim());
  if (lang !== 'de' || !PART_TEMPLATES.test(name)) return [];
  if (name === 'ety' && !/^:af/.test(args.shift() ?? '')) return [];
  const named = Object.fromEntries(args.filter((a) => /^\w+=/.test(a)).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]));
  const plain = args.filter((a) => !/^\w+=/.test(a) && a);
  return plain.map((a, i) => {
    let word = a.replace(/<.*$/, '').replace(/^[a-z-]{2,8}:/, '').trim();
    // Only {{affix}} writes the hyphens itself.
    const last = i === plain.length - 1;
    if (!isAffix(word)) {
      if (/^(prefix|pre)$/.test(name) && !last) word += '-';
      if (/^(suffix|suf)$/.test(name) && i) word = '-' + word;
      if (/^(confix|con)$/.test(name)) word = i === 0 ? word + '-' : last ? '-' + word : word;
    }
    return { word, gloss: a.match(/<t:([^<>]*)>/)?.[1] ?? named[`t${i + 1}`] ?? named[`gloss${i + 1}`] ?? '' };
  });
}

/** @param {string} pos  Wiktionary's part of speech: a page can have several words with their own origins */
function partsFromEnglish(wikitext, word, pos) {
  const origins = germanSection(wikitext).split(/^===Etymology(?: \d+)?===\s*$/m).slice(1);
  const own = origins.find((o) => pos && new RegExp(`^=+${pos}=+\\s*$`, 'm').test(o)) ?? origins[0] ?? '';
  const text = unlink(own.split(/^==/m)[0]);
  for (const t of text.match(/\{\{[^{}]*\}\}/g) ?? []) {
    const parts = partsOfTemplate(t);
    // Not the parts of some other word the text mentions.
    if (parts.length > 1 && foldWord(parts[0].word).slice(0, 2) === foldWord(word).slice(0, 2)) return parts;
  }
  return [];
}

/** "Determinativkompositum aus den Substantiven ''[[Gast]]'' und ''[[Wirt]]''" → Gast, Wirt */
function partsFromGerman(wikitext, word) {
  const line = wikitext.match(/\{\{Herkunft\}\}\s*\n([^\n]*)/)?.[1] ?? '';
  if (!/komposit|zusammensetzung|ableitung|derivat/i.test(line)) return [];
  const parts = [...line.matchAll(/''\[\[(?:[^\]|]*\|)?([^\]]+)\]\][,;.]?''/g)].map((m) => ({ word: m[1], gloss: '' }));
  // They have to spell the word: other words are mentioned there too.
  const whole = foldWord(word);
  const placed = [];
  let at = 0;
  for (const p of parts) {
    const w = foldWord(p.word);
    const stem = !isAffix(p.word) && /^\p{Ll}/u.test(p.word) ? w.replace(/e?n$/, '') : w; // wohn(en) + -ung
    const found = stem ? whole.indexOf(stem, at) : -1;
    if (found < 0 || found - at > 2) continue; // up to two letters between them: Arbeit-s-Platz
    placed.push(p);
    at = found + stem.length;
  }
  if (placed.length < 2 || whole.length - at > 2) return [];
  return placed.map((p, i) => (/^-[^-]+$/.test(p.word) && i && i < placed.length - 1 ? { ...p, word: `${p.word}-` } : p)); // Familie-n-Betrieb
}

/**
 * Neither Wiktionary says, but the form does: ankommen = an- + kommen, Entscheidung = entscheiden + -ung.
 * and unmöglich = un- + möglich. Only if what is left is a word of its own, so "erben" stays whole.
 */
async function partsFromForm(word) {
  const isA = async (pos, w) =>
    rootTools.groupEntries(await rootTools.wiktDefinitions(w), w).some((g) => g.pos === pos && !g.lemma);
  const isVerb = (w) => isA('Verb', w);
  if (/^un\p{Ll}{4,}$/u.test(word) && (await isA('Adjective', word.slice(2)))) return ['un-', word.slice(2)].map((w) => ({ word: w, gloss: '' }));
  if (/^\p{Lu}.{3,}ung$/u.test(word)) {
    const stem = word.slice(0, -3).toLowerCase();
    for (const verb of [`${stem}en`, `${stem}n`]) if (await isVerb(verb)) return [verb, '-ung'].map((w) => ({ word: w, gloss: '' }));
  }
  if (/^\p{Ll}+n$/u.test(word)) {
    const prefixes = Object.keys(AFFIXES.vi).filter((a) => /-$/.test(a) && !/^(un|ur|ge)-$/.test(a) && word.startsWith(a.slice(0, -1)));
    for (const prefix of prefixes.sort((a, b) => b.length - a.length)) {
      const verb = word.slice(prefix.length - 1);
      if (verb.length > 3 && (await isVerb(verb))) return [prefix, verb].map((w) => ({ word: w, gloss: '' }));
    }
  }
  return [];
}

// Nouns made from a verb by changing its vowel: Ausgabe, ausgeben. For pages that do not name the verb.
const VERB_OF = {
  satz: 'setzen', gabe: 'geben', trag: 'tragen', gang: 'gehen', zug: 'ziehen', stand: 'stehen', fahrt: 'fahren', kunft: 'kommen',
  sicht: 'sehen', schluss: 'schließen', bruch: 'brechen', spruch: 'sprechen', sprache: 'sprechen', wurf: 'werfen', griff: 'greifen',
  nahme: 'nehmen', lage: 'legen', stieg: 'steigen', schnitt: 'schneiden', schied: 'scheiden', fall: 'fallen', lauf: 'laufen',
  schlag: 'schlagen', ruf: 'rufen', druck: 'drücken', trieb: 'treiben', flug: 'fliegen', schrift: 'schreiben', tritt: 'treten',
};

/**
 * The verb a noun with a prefix comes from: Einsatz → einsetzen, not ein- + Satz (sentence).
 * @returns {Promise<{ verb: string, parts: {word, gloss}[] } | null>}
 */
async function verbBehind(word, english, german) {
  const split = /^\p{Lu}/u.test(word) && !/(?:ung|heit|keit|schaft|nis)$/.test(word) && splitPrefix(word);
  if (!split) return null;
  const { prefix, rest } = split;
  // The origin on both pages, only words that are linked there as German ones
  const origin = german.match(/\{\{Herkunft\}\}\s*\n([\s\S]*?)(?=\n\{\{|\n\n|(?![\s\S]))/)?.[1] ?? '';
  const etymology = germanSection(english).match(/^===Etymology[^=]*===\s*\n([\s\S]*?)(?=^==|(?![\s\S]))/m)?.[1] ?? '';
  const named = [...origin.matchAll(/\[\[(?:[^\]|]*\|)?([^\]|]+)\]\]/g), ...etymology.matchAll(/\|de\|([^{}|<]+)/g)].map((m) => m[1].trim());
  const initial = foldWord(rest.replace(/^ge(?=[^\Wh]{3})/, ''))[0]; // Angebot: anbieten
  const verbs = named.filter((v) => {
    const base = v.startsWith(prefix) ? v.slice(prefix.length) : '';
    return /^\p{Ll}{2,}(?:en|eln|ern)$/u.test(base) && [initial, rest[0]].includes(foldWord(base)[0]) && Math.abs(v.length - word.length) <= 4;
  });
  if (VERB_OF[rest] && prefix !== 'ge') verbs.push(prefix + VERB_OF[rest]);
  if (!verbs.length) return null;
  const sizes = await pageSizes([...new Set(verbs.flatMap((v) => [v, v.slice(prefix.length)]))]);
  const real = (w) => sizes.get(w) > 1500;
  const verb = verbs.find(real);
  if (!verb) return null;
  const base = verb.slice(prefix.length); // "ginnen" is no word
  return { verb, parts: real(base) ? [`${prefix}-`, base].map((w) => ({ word: w, gloss: '' })) : [] };
}

/** The words listed under the given headings of a page. */
function listedWords(section) {
  const text = unlink(section)
    .replace(/\{\{(?:q|qual|qualifier|gloss|gl|i|lb)\|[^{}]*\}\}/g, '')
    .replace(/<[^>]*>|\([^()]*\)|\[[^\]]*\]/g, ''); // "[1, 2] Gastwirt"
  return text.split(/[|{}*\n;,:]|''/).map((s) => s.trim()).filter((s) => /^\p{L}{4,}$/u.test(s));
}
const derivedWords = (english, german) => [
  ...new Set([
    ...[...germanSection(english).matchAll(/^=+(?:Derived|Related) terms=+\s*$([\s\S]*?)(?=^==|(?![\s\S]))/gm)].flatMap((m) => listedWords(m[1])),
    ...[...german.matchAll(/\{\{(?:Wortbildungen|Unterbegriffe)\}\}([\s\S]*?)(?=\n\{\{|\n==|(?![\s\S]))/g)].flatMap((m) => listedWords(m[1])),
  ]),
];

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// Words the user keeps mixing up. They come first, whatever the score says: add a line for more.
const MIXED_UP = [
  ['verstehen', 'entstehen', 'bestehen', 'gestehen'],
  ['Aufgabe', 'Ausgabe'],
  ['Vortrag', 'Antrag', 'Vertrag'],
  ['Kirche', 'Kirsche'],
  ['drücken', 'drucken'],
  ['zählen', 'zahlen'],
  ['fördern', 'fordern'],
  ['erhalten', 'behalten', 'enthalten'],
  ['versprechen', 'entsprechen', 'widersprechen'],
];

const PREFIXES = Object.keys(AFFIXES.vi).filter((a) => /-$/.test(a) && !/^(un|ur)-$/.test(a)).map((a) => a.slice(0, -1)).sort((a, b) => b.length - a.length);
const UNSTRESSED = /^(ver|be|ent|er|ge|zer|miss)$/; // never split off, and with no clear meaning of their own

/** "Vortrag" → { prefix: 'vor', rest: 'trag' }, null for "geben" */
function splitPrefix(word) {
  const w = word.toLowerCase();
  const prefix = PREFIXES.find((p) => w.startsWith(p) && w.length - p.length > 2);
  const rest = prefix && w.slice(prefix.length);
  return rest && !/^.en$/.test(rest) ? { prefix, rest } : null;
}

/** Words that would look like it, real or not: another prefix (Vortrag, Vertrag), an umlaut (fordern, fördern). */
function twinsOf(word) {
  const like = (w) => (/^\p{Lu}/u.test(word) ? w[0].toUpperCase() + w.slice(1) : w);
  const split = splitPrefix(word);
  const swapped = split ? PREFIXES.filter((p) => p !== split.prefix).map((p) => like(p + split.rest)) : [];
  const UMLAUT = { a: 'ä', o: 'ö', u: 'ü', ä: 'a', ö: 'o', ü: 'u' };
  const w = word.toLowerCase();
  const umlauts = [...w].flatMap((c, i) => (UMLAUT[c] ? [like(w.slice(0, i) + UMLAUT[c] + w.slice(i + 1))] : []));
  return [...umlauts, ...swapped];
}

// A picture or a typical phrase for words that are easily mixed up: [vi, en, de].
// The best ones are your own: add a line for more.
const HOOKS = {
  Vorbereitung: ['làm TRƯỚC (vor): ôn trước kỳ thi', 'done beforehand (vor): before the exam', 'VOR der Prüfung'],
  Zubereitung: ['nấu nướng: chế biến món ăn', 'cooking: preparing a meal', 'in der Küche: Essen'],
  Aufbereitung: ['xử lý cho dùng được: nước, dữ liệu', 'made usable: water, data', 'Wasser, Daten nutzbar machen'],
  vorbereiten: ['làm TRƯỚC (vor): ôn trước kỳ thi', 'do it beforehand (vor): before the exam', 'VOR der Prüfung'],
  zubereiten: ['nấu nướng: chế biến món ăn', 'cooking: prepare a meal', 'in der Küche: Essen'],
  verstehen: ['hiểu: Ich verstehe dich', 'understand: Ich verstehe dich', 'im Kopf: Ich verstehe dich'],
  entstehen: ['ent- = bắt đầu: cái mới hình thành', 'ent- = start: something new begins', 'etwas Neues beginnt'],
  bestehen: ['đỗ: die Prüfung bestehen', 'pass: die Prüfung bestehen', 'die Prüfung bestehen'],
  gestehen: ['thú nhận: der Täter gesteht', 'confess: der Täter gesteht', 'der Täter gesteht'],
  Aufgabe: ['việc được giao: Hausaufgabe', 'what you are given to do: Hausaufgabe', 'Hausaufgabe'],
  Ausgabe: ['aus = ra: tiền chi ra, sách in ra', 'aus = out: money or a book goes out', 'Geld oder Buch geht HINAUS'],
  Vortrag: ['vor = phía trước: nói trước khán giả', 'vor = in front of: an audience', 'VOR Publikum sprechen'],
  Antrag: ['gửi đến cơ quan: einen Antrag stellen', 'goes to an office: einen Antrag stellen', 'einen Antrag stellen'],
  Vertrag: ['hai bên cùng ký: Mietvertrag', 'two sides sign it: Mietvertrag', 'zwei unterschreiben: Mietvertrag'],
  // The spelling as a picture: what the two dots or the extra letter stand for
  Kirche: ['CH như CHurch: nhà thờ', 'CH as in CHurch', 'CH wie CHristus'],
  Kirsche: ['chữ S cong như cuống quả anh đào', 'the S is the curved stem of a cherry', 'das S ist der Stiel der Frucht'],
  drücken: ['hai chấm ü = hai ngón tay ấn nút', 'the dots of ü: two fingers pressing', 'ü: zwei Finger auf dem Knopf'],
  drucken: ['der Drucker = máy in', 'der Drucker = the printer', 'mit dem Drucker'],
  zählen: ['hai chấm ä = đếm: một, hai', 'the dots of ä: count one, two', 'ä: eins, zwei Punkte'],
  zahlen: ['ở quán: „Zahlen, bitte!“ = trả tiền', 'in a café: "Zahlen, bitte!" = pay', 'im Café: „Zahlen, bitte!“'],
  fördern: ['hai chấm ö = hai tay nâng đỡ', 'the dots of ö: two hands lifting up', 'ö: zwei Hände helfen hoch'],
  fordern: ['đòi hỏi: mehr Geld fordern', 'demand: mehr Geld fordern', 'mehr Geld fordern'],
  erhalten: ['nhận được: einen Brief erhalten', 'receive: einen Brief erhalten', 'einen Brief erhalten'],
  behalten: ['giữ luôn: Behalt das Geld!', 'keep: Behalt das Geld!', 'Behalt das Geld!'],
  enthalten: ['chứa bên trong: enthält Milch', 'contain: enthält Milch', 'auf der Packung: enthält Milch'],
  versprechen: ['hứa: Ich verspreche es dir', 'promise: Ich verspreche es dir', 'Ich verspreche es dir'],
  entsprechen: ['khớp với: der Wahrheit entsprechen', 'match: der Wahrheit entsprechen', 'der Wahrheit entsprechen'],
  widersprechen: ['wider = chống: nói ngược lại', 'wider = against: speak against', 'wider = gegen: dagegen sprechen'],
};
const ENDING_ARTICLE = { '-ung': 'die', '-heit': 'die', '-keit': 'die', '-igkeit': 'die', '-schaft': 'die', '-in': 'die', '-chen': 'das', '-lein': 'das', '-ling': 'der' };

/** Where `word` differs from `other`, as [from, to]: its prefix, its first part (Land|wirt) or one letter. */
function differsAt(word, other, head) {
  const [a, b] = [splitPrefix(word), splitPrefix(other)];
  if (a && b && a.rest === b.rest) return [0, a.prefix.length];
  const [w, o] = [word.toLowerCase(), other.toLowerCase()];
  if (editDistance(w, o) === 1) {
    let from = 0;
    while (from < w.length && w[from] === o[from]) from++;
    let end = 0;
    while (end < Math.min(w.length, o.length) - from && w.at(-1 - end) === o.at(-1 - end)) end++;
    return [from, w.length - end];
  }
  if (head && w !== head && w.endsWith(head) && o.endsWith(head)) return [0, w.length - head.length];
  return null;
}

/**
 * How to keep the word apart from those like it.
 * @returns {{ contrast: {word, from, to, hint, piece}[], article: string }}  hint: from HOOKS, or ''; piece: what its prefix does
 */
function memoryTip({ word, parts, alike }, tl) {
  const hook = (w) => HOOKS[w]?.[['vi', 'en', 'de'].indexOf(tl)] ?? '';
  const last = parts.at(-1)?.word ?? '';
  const head = isAffix(last) ? '' : last.toLowerCase();
  const entry = (w, other) => {
    const at = differsAt(w, other, head);
    if (!at) return null;
    const affix = `${w.slice(...at).toLowerCase()}-`;
    const meaning = splitPrefix(w)?.prefix === affix.slice(0, -1) && AFFIXES[tl]?.[affix];
    return { word: w, from: at[0], to: at[1], hint: hook(w), piece: meaning ? `${affix} = ${meaning}` : '' };
  };
  const others = alike.map((o) => entry(o.word, word)).filter(Boolean);
  return {
    contrast: others.length ? [entry(word, others[0].word), ...others] : [],
    article: (/^\p{Lu}/u.test(word) && ENDING_ARTICLE[last]) || '',
  };
}

/**
 * How easily is `other` taken for `word`? The highest scores are shown under "Dễ nhầm".
 * Alike counts more than common: "bestehen" for "verstehen", not the rare "erstehen".
 * @param {number} size  length of its page in German Wiktionary: common words have long ones
 */
function mixUpScore(word, other, size) {
  const [a, b] = [splitPrefix(word), splitPrefix(other)];
  let distance = editDistance(foldWord(word), foldWord(other));
  // ver-, be-, ent-…: as easy to mix up as a single letter
  if (a && b && a.rest === b.rest && UNSTRESSED.test(a.prefix) && UNSTRESSED.test(b.prefix)) distance = Math.min(distance, 1);
  return size / (1 + distance) ** 2;
}

/**
 * Family or easily mixed up? "missverstehen" has all of "verstehen" in it: family. "bestehen" only
 * shares its end: another word.
 */
function sortRelatives(word, parts, words) {
  const whole = foldWord(word);
  const head = foldWord(parts.filter((p) => !isAffix(p.word)).at(-1)?.word ?? '');
  // What the family has in common: "landwirt", "freund" (+ -schaft), "verst" (Verstand, Verständnis).
  const shared = /^-/.test(parts.at(-1).word)
    ? foldWord(parts.find((p) => !isAffix(p.word))?.word ?? word).replace(/(?<=.{3})e?n$/, '')
    : /-$/.test(parts[0].word) ? whole.slice(0, foldWord(parts[0].word).length + 2) : whole;
  const endsAlike = !/^-/.test(parts.at(-1).word) && head;
  const family = [];
  const alike = [];
  for (const w of words) {
    const f = foldWord(w);
    if (f === whole || f === head || f === `${whole}in` || f === `${whole}d`) continue;
    if (parts.some((p) => foldWord(p.word) === f)) continue;
    if (endsAlike && f.endsWith(head) && !f.includes(whole)) alike.push(w);
    else if (f.includes(shared)) family.push(w);
  }
  return { family, alike };
}

/**
 * English meanings of words Wiktionary gave none for. Google alone takes "Freudenhaus" for a "house of
 * joy": the dictionary's meanings, and Google only to tell which of them is the usual one.
 */
async function glossesOf(words, translate) {
  const { getJson, usualFirst } = rootTools;
  // All pages at once: one request for each word is more than Wiktionary likes.
  const url = `${EN_API}&action=query&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(words.join('|'))}`;
  const [usual, pages] = await Promise.all([
    translate(words, 'de', 'en').catch(() => []),
    getJson(url).then((r) => new Map((r.query?.pages ?? []).map((p) => [p.title, p.revisions?.[0]?.slots?.main?.content ?? ''])), () => new Map()),
  ]);
  return words.map((w, i) => {
    const text = usualFirst(meaningsIn(pages.get(w) ?? ''), usual[i])[0];
    return text && text.length <= 60 ? text : (usual[i] ?? '').replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());
  });
}

/** "# {{lb|de|transitive}} to [[understand]] {{q|speech}}" → "to understand" */
function meaningsIn(wikitext) {
  const lines = germanSection(wikitext).match(/^#+ .*$/gm) ?? [];
  return lines
    .map((line) => {
      let t = unlink(line.replace(/^#+ /, '')).replace(/\{\{(?:l|m|w)\|(?:en\|)?([^{}|]*)[^{}]*\}\}/g, '$1');
      for (let before = ''; before !== t; ) t = (before = t).replace(/\{\{[^{}]*\}\}/g, '');
      return t.replace(/'{2,}|<[^>]*>|\([^)]*\)/g, '').replace(/\s+/g, ' ').replace(/\s+(?=[,;.])/g, '').replace(/^[\s,;:]+|[\s,;:.]+$/g, '');
    })
    .filter(Boolean);
}

/** "Đất" → "đất" (unless the English has a capital too), "để xác thực" → "xác thực", "hiểu sai, hiểu sai" → once */
function tidyMeaning(text, english) {
  const senses = text.split(/[;,/]/).map((t) => t.trim().replace(/^để /i, '')).filter(Boolean);
  const once = [...new Map(senses.map((t) => [t.toLowerCase(), t])).values()].join(', ');
  return /^\p{Lu}/u.test(english) ? once : once.replace(/^\p{Lu}(?!\p{Lu})/u, (c) => c.toLowerCase());
}

const firstSense = (s) => s.split(/[;,(]/)[0].trim();

/** Hand + Schuh → "giày tay": Vietnamese names the thing first, English last. */
function literalMeaning(parts, tl) {
  const words = parts.filter((p) => !/^-.*-$/.test(p.word));
  if (words.length !== 2 || words.some((p) => isAffix(p.word) || !p.meaning)) return '';
  if (words.some((p) => /^\p{Ll}{1,3}$/u.test(p.word))) return ''; // trotz + dem: "cái mặc dù" explains nothing
  const [first, second] = words.map((p) => firstSense(p.meaning));
  return tl === 'vi' ? `${second} ${first}` : `${first} ${second}`;
}

const EN_API = 'https://en.wiktionary.org/w/api.php?format=json&formatversion=2&origin=*';
const DE_API = 'https://de.wiktionary.org/w/api.php?format=json&formatversion=2&origin=*';

/** Length of each word's page in German Wiktionary; words without one are left out. */
async function pageSizes(words) {
  if (!words.length) return new Map();
  const { query } = await rootTools.getJson(`${DE_API}&action=query&prop=info&titles=${encodeURIComponent(words.slice(0, 50).join('|'))}`);
  return new Map((query?.pages ?? []).filter((p) => p.length).map((p) => [p.title, p.length]));
}

/** Words one letter away: Kirche → Kirsche. Base forms only; short words have too many (Haus, Hals, Haut). */
async function oneLetterAway(word) {
  if (word.length < 5) return new Map();
  const search = `intitle:${word}~1 incategory:"Verb (Deutsch)|Substantiv (Deutsch)|Adjektiv (Deutsch)"`;
  const { query } = await rootTools.getJson(`${DE_API}&action=query&generator=search&gsrnamespace=0&gsrlimit=50&prop=info&gsrsearch=${encodeURIComponent(search)}`);
  const w = word.toLowerCase();
  return new Map(
    (query?.pages ?? [])
      .filter(({ title, length }) => {
        const t = title.toLowerCase();
        return length > 2000 && /^\p{Lu}/u.test(title) === /^\p{Lu}/u.test(word) && editDistance(w, t) === 1 && !t.startsWith(w) && !w.startsWith(t); // Lehrer, Lehre: family
      })
      .map((p) => [p.title, p.length])
  );
}

/** Look-alikes that no list on a page has, with the length of their pages. Without an answer: none. */
async function lookAlikes(word) {
  const [twins, near] = await Promise.all([
    pageSizes(twinsOf(word)).catch(() => new Map()),
    oneLetterAway(word).catch(() => new Map()), // the search is sometimes too busy
  ]);
  // Short pages are forms: Mutter, "Mütter"
  return new Map([...[...twins].filter(([, size]) => size > 1500), ...near]);
}

/**
 * Familie-n-Betrieb: cut wherever both sides are nouns with a page of some length. Forms ("Familien")
 * and chance finds ("Trieb") have short ones, so the cut whose shorter page is the longest wins.
 */
async function partsByCutting(word) {
  if (!/^\p{Lu}\p{Ll}{7,}$/u.test(word)) return [];
  const capital = (w) => w[0].toUpperCase() + w.slice(1);
  const bare = word.replace(/(?:e[ns]?|s|n)$/, ''); // Familienbetriebe, -en, -s
  for (const whole of new Set([word, bare])) {
    const cuts = [];
    for (let i = 3; i <= whole.length - 4; i++) {
      const head = capital(whole.slice(i));
      const first = whole.slice(0, i);
      cuts.push([first, '', head]);
      for (const link of ['s', 'n', 'en', 'es', 'er']) if (first.endsWith(link) && first.length - link.length > 2) cuts.push([first.slice(0, -link.length), link, head]);
    }
    const titles = [...new Set(cuts.flatMap(([first, , head]) => [first, head]))];
    const sizes = new Map((await Promise.all([pageSizes(titles.slice(0, 50)), pageSizes(titles.slice(50))])).flatMap((m) => [...m]));
    const worth = ([first, , head]) => Math.min(sizes.get(first) ?? 0, sizes.get(head) ?? 0);
    const best = cuts.reduce((a, b) => (worth(b) > worth(a) ? b : a), cuts[0]);
    if (worth(best) > 1500) return [best[0], best[1] && `-${best[1]}-`, best[2]].filter(Boolean).map((w) => ({ word: w, gloss: '' }));
  }
  return [];
}

/**
 * @param {string} word  base form: "Landwirt"
 * @param {string|null} pos  its part of speech in English: "Noun"
 * @param {string} tl  'vi' | 'en' | 'de'
 * @param {(texts: string[], sl: string, tl: string) => Promise<string[]>} translate
 * @returns {Promise<{ word, parts: {word, meaning}[], literal: string, verb: {word, meaning} | null, family: {word, meaning}[], alike: {word, meaning}[], memory: object } | null>}
 */
async function wordRoots(word, pos, tl, translate) {
  const roots = await rootTools.cached(`roots|${tl}|${pos}|${word}`, () => findRoots(word, pos, tl, translate), null);
  // Not kept with the rest: a new line in HOOKS counts at once, also for words looked up before.
  return roots && { ...roots, memory: memoryTip(roots, tl) };
}

async function findRoots(word, pos, tl, translate) {
  const { wiktPage } = rootTools;
  let [english, german] = await Promise.all([wiktPage(word), wiktPage(word, 'de').catch(() => '')]);
  // Not in the English one, and tapped in an inflected form: "Gastwirte" → Gastwirt
  const base = !germanSection(english) && german.match(/\{\{Grundformverweis[^|{}]*\|([^|{}]+)/)?.[1];
  if (base && base !== word) {
    word = base;
    [english, german] = await Promise.all([wiktPage(word), wiktPage(word, 'de').catch(() => '')]);
  }
  const known = german || germanSection(english);
  const looks = known ? lookAlikes(word) : new Map(); // meanwhile
  const origin = known ? verbBehind(word, english, german).catch(() => null) : null;
  let parts = partsFromEnglish(english, word, pos);
  if (!parts.length) parts = partsFromGerman(german, word);
  if (!parts.length) parts = await partsFromForm(word);
  // In no dictionary at all, as most compounds: "Familienbetrieb"
  if (!parts.length && !known) parts = await partsByCutting(word);
  const others = await looks;
  const from = await origin;
  const mixedUp = (MIXED_UP.find((group) => group.includes(word)) ?? []).filter((w) => w !== word);
  if (!parts.length && !from && !others.size && !mixedUp.length) return null;

  // The rest is extra: without it the parts are still worth showing.
  let family = [];
  const mostAlike = (sizes) => [
    ...new Set([...mixedUp, ...[...sizes.keys()].sort((a, b) => mixUpScore(word, b, sizes.get(b)) - mixUpScore(word, a, sizes.get(a)))]),
  ].slice(0, 3);
  let alike = mostAlike(others);
  // Its own page has the family; the parts only say what to look for there.
  const pieces = parts.length || !from ? parts : [`${splitPrefix(word).prefix}-`].map((w) => ({ word: w, gloss: '' }));
  if (pieces.length) try {
    const head = pieces.filter((p) => !isAffix(p.word)).at(-1)?.word;
    const headPages = head ? await Promise.all([wiktPage(head), wiktPage(head, 'de')]) : ['', ''];
    const own = derivedWords(english, german);
    const relatives = sortRelatives(word, pieces, own);
    const ofHead = sortRelatives(word, pieces, derivedWords(...headPages));
    // "Freundschaft" ends in a suffix: what comes from "Freund" is its family. Of "Landwirt" only
    // the words that end the same matter, not all the others with "Wirt" in them.
    const suffixed = /^-/.test(pieces.at(-1).word);
    if (suffixed && !/^-(chen|lein)$/.test(pieces.at(-1).word)) relatives.family.push(...ofHead.family);
    relatives.alike.push(...ofHead.alike);
    // Arbeitslosigkeit before Arbeiter; but not missverstehen before Verstand
    const holdsAll = (w) => suffixed && foldWord(w).includes(foldWord(word));
    // One of "abkommen" and "Abkommen" is enough.
    const once = (list) => [...new Map(list.map((w) => [foldWord(w), w])).values()];
    const near = once(relatives.alike).sort((a, b) => editDistance(foldWord(word), foldWord(a)) - editDistance(foldWord(word), foldWord(b))).slice(0, 25);
    const kin = once(relatives.family).sort((a, b) => holdsAll(b) - holdsAll(a) || a.length - b.length).slice(0, 25);
    const sizes = await pageSizes([...near, ...kin]);
    family = kin.filter((w) => sizes.has(w) && w !== from?.verb).sort((a, b) => holdsAll(b) - holdsAll(a) || sizes.get(b) - sizes.get(a)).slice(0, 3);
    alike = mostAlike(new Map([...others, ...near.filter((w) => sizes.has(w)).map((w) => [w, sizes.get(w)])]));
  } catch {}

  // Meanings: the affix list, Wiktionary's own gloss (it fits this word), else Google.
  const items = [from?.parts ?? parts, from ? [{ word: from.verb }] : [], family.map((w) => ({ word: w })), alike.map((w) => ({ word: w }))].map((list) =>
    list.map(({ word: w, gloss = '' }) => ({ word: w, gloss, meaning: AFFIXES[tl]?.[w] ?? '' }))
  );
  const open = tl === 'de' ? [] : items.flat().filter((p) => !p.meaning && !isAffix(p.word));
  const bare = open.filter((p) => !p.gloss);
  if (bare.length) (await glossesOf(bare.map((p) => p.word), translate)).forEach((gloss, i) => (bare[i].gloss = gloss));
  const glosses = open.map((p) => p.gloss.split(/[;,]/).slice(0, 2).map((t) => t.trim()).filter(Boolean).join(', '));
  const out = tl === 'en' || !open.length ? glosses : await translate(glosses, 'en', tl).catch(() => glosses);
  open.forEach((p, i) => (p.meaning = tidyMeaning(out[i] || glosses[i], glosses[i])));
  const [p, [verb = null], f, a] = items.map((list) => list.map(({ word: w, meaning }) => ({ word: w, meaning })));
  return { word, parts: p, literal: literalMeaning(p, tl), verb, family: f, alike: a };
}

// ── Popup ─────────────────────────────────────────────────────────────────────

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`); // all text here comes from the web
const LETTERS = /\p{L}+/gu;

/** Translations by Google, one answer per text. */
async function translate(texts, sl, tl) {
  return Promise.all(texts.map((text) =>
    cached(`tr|${sl}|${tl}|${text}`, async () => {
      const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&dt=t&sl=${sl}&tl=${tl}&q=${encodeURIComponent(text)}`);
      if (!r.ok) throw new Error(`Translate HTTP ${r.status}`);
      return ((await r.json())?.[0] ?? []).map((s) => s[0] ?? '').join('').trim();
    }, '')));
}

/** word → 'der' | 'die' | 'das', from German Wiktionary. Left out: no noun, or several genders. */
async function articlesOf(words) {
  const nouns = [...new Set(words)].filter((w) => /^\p{Lu}/u.test(w)).slice(0, 50);
  if (!nouns.length) return new Map();
  const { query } = await getJson(`${DE_API}&action=query&prop=revisions&rvprop=content&rvslots=main&titles=${encodeURIComponent(nouns.join('|'))}`);
  return new Map((query?.pages ?? []).flatMap((p) => {
    const text = p.revisions?.[0]?.slots?.main?.content ?? '';
    const genders = new Set([...text.matchAll(/\|\s*Genus(?: \d)?\s*=\s*([mfn])\b/g)].map((m) => m[1]));
    return genders.size === 1 ? [[p.title, ARTICLE[[...genders][0]]]] : [];
  }));
}

const art = (a) => (a ? `<span class="w-art w-${esc(a.slice(0, 3))}">${esc(a)}</span> ` : '');
const meaningOf = (res) => {
  const g = res.groups[0];
  const text = (g ? (g.lemma ? g.lemmaTexts?.[0] : g.texts[0]) : '') || res.translation || g?.texts[0] || '';
  return text.replace(/\s*\([^()]{40,}\)/g, '') || text; // no whole explanation on a card
};

function renderEntries(word, res) {
  const entries = res.groups.map((g) => {
    const plural = g.plural ? ` <span class="w-dim">· plural: <b>die ${esc(g.plural)}</b></span>` : '';
    const body = g.lemma
      ? `<div class="w-form">${g.texts.map(esc).join(' · ')}</div>${g.lemmaTexts?.length ? `<div>${g.lemmaTexts.map(esc).join('; ')}</div>` : ''}`
      : `<div>${g.texts.map(esc).join('; ')}</div>`;
    return `<div class="w-entry"><div class="w-head">${esc(g.posLabel)}</div>${art(g.article)}<b>${esc(g.lemma ?? g.headword)}</b>${plural}${body}</div>`;
  });
  return `<div class="w-title"><b>${esc(word)}</b> → ${esc(meaningOf(res) || 'not in the dictionary')}</div>${entries.join('')}`;
}

function renderRoots({ word, parts, literal, verb, family, alike, memory }, meaning, articles) {
  const named = (w) => `${art(articles.get(w))}<b>${esc(w)}</b>`;
  const dim = (t) => (t ? ` <span class="w-dim">${esc(t)}</span>` : '');
  const chips = parts.map((p) => /^-.*-$/.test(p.word)
    ? `<span class="w-dim">${esc(p.word)}</span>` // the -s- in Geburtstag only joins
    : `<span class="w-part"><span>${named(p.word)}</span>${p.meaning ? `<small>${esc(p.meaning)}</small>` : ''}</span>`);
  const list = (label, words) => words.length
    ? `<div class="w-sub">${label}</div>${words.map((w) => `<div>${named(w.word)}${dim(w.meaning)}</div>`).join('')}` : '';

  // What sets it apart from similar words, and where its article comes from
  const meanings = new Map([[word, meaning], ...alike.map((w) => [w.word, w.meaning])]);
  let tips = memory.contrast.filter(Boolean)
    .map((c) => ({ ...c, text: c.hint || [c.piece, meanings.get(c.word)].filter(Boolean).join(' → ') }))
    .filter((c) => c.text)
    .map((c) => `<div><b>${esc(c.word.slice(0, c.from))}<mark>${esc(c.word.slice(c.from, c.to))}</mark>${esc(c.word.slice(c.to))}</b>${dim(c.text)}</div>`);
  if (tips.length < 2) tips = []; // nothing to compare with
  const last = parts.at(-1)?.word ?? '';
  const own = articles.get(word);
  if (memory.article && (!own || own === memory.article)) tips.push(`<div><b>${esc(last)}</b>${dim('This ending always takes')} ${art(memory.article)}</div>`);
  else if (own && articles.get(last) === own) tips.push(`<div><span class="w-dim">The last word gives the gender:</span> ${named(last)} → ${named(word)}</div>`);

  return (chips.length || verb ? '<div class="w-head">🧩 Word parts</div>' : '') +
    (verb ? `<div><span class="w-dim">from the verb</span> <b>${esc(verb.word)}</b>${dim(verb.meaning)}</div>` : '') +
    (chips.length ? `<div class="w-parts">${chips.join('<span class="w-dim">+</span>')}</div>` : '') +
    (literal ? `<div class="w-form">literally: ${esc(literal)}${meaning ? ` → ${esc(meaning)}` : ''}</div>` : '') +
    (tips.length ? `<div class="w-sub">💡 How to remember it</div>${tips.join('')}` : '') +
    list('👪 Word family', family) + list("⚠️ Don't confuse with", alike);
}

const pop = document.createElement('div');
pop.id = 'word-pop';
pop.hidden = true;
pop.lang = 'en-x-words'; // not "en": the page hides that in German
pop.setAttribute('role', 'dialog');
pop.setAttribute('aria-label', 'Dictionary');
document.body.append(pop);
let anchor = null; // the word tapped
let asked = 0; // counts lookups: an answer to an earlier one is dropped

/** Below the word, or above it when there is more room. */
function place() {
  const r = anchor.getBoundingClientRect();
  const below = innerHeight - r.bottom;
  const up = below < 340 && r.top > below;
  pop.style.maxHeight = `${Math.max(160, Math.min(520, (up ? r.top : below) - 20))}px`;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - pop.offsetWidth / 2), document.documentElement.clientWidth - pop.offsetWidth - 8);
  pop.style.left = `${left + scrollX}px`;
  pop.style.top = `${(up ? r.top - 8 - pop.offsetHeight : r.bottom + 8) + scrollY}px`;
}

function closePop() {
  asked++;
  pop.hidden = true;
  anchor?.classList.remove('w-on');
  anchor = null;
}

async function open(el, word, ctx, example) {
  closePop();
  const mine = asked;
  anchor = el;
  el.classList.add('w-on');
  pop.innerHTML = `<div class="w-title"><b>${esc(word)}</b> …</div>`;
  pop.hidden = false;
  pop.scrollTop = 0;
  place();
  const [found, [translation]] = await Promise.all([
    lookupDictionary(word, ctx, 'de', 'en', translate).catch(() => ({ groups: [] })),
    translate([word], 'de', 'en'),
  ]);
  if (mine !== asked) return;
  const res = { groups: found.groups, translation };
  const g = res.groups[0];
  const base = g ? g.lemma ?? g.headword : word;
  pop.innerHTML = renderEntries(word, res) + '<div class="w-roots w-dim">🧩 looking for the word parts…</div>';
  const entry = { word: base, article: g?.article ?? '', plural: g?.plural ?? '', meaning: meaningOf(res), parts: '' };
  pop.append(saveButton(entry, example));
  place();
  const roots = await wordRoots(base, g?.pos ?? null, 'en', translate);
  const words = roots ? [roots.word, ...[roots.parts, roots.family, roots.alike].flat().map((w) => w.word)] : [];
  const articles = await articlesOf(words).catch(() => new Map());
  entry.parts = (roots?.parts ?? []).map((p) => p.word + (p.meaning ? ` (${p.meaning})` : '')).join(' + ');
  // A compound no dictionary has: its last word gives the article
  const last = roots?.parts.at(-1)?.word ?? '';
  if (!g && roots) entry.article = articles.get(roots.word) ?? (last && base.endsWith(last.toLowerCase()) ? articles.get(last) : '') ?? '';
  // Saved before all this was there: add it
  const list = savedWords();
  const saved = list.find((w) => w.word === base);
  if (saved && !saved.parts && entry.parts) storeWords(list.map((w) => (w === saved ? { ...w, parts: entry.parts, article: w.article || entry.article } : w)));
  if (mine !== asked) return;
  const box = pop.querySelector('.w-roots');
  const html = roots && renderRoots(roots, meaningOf(res), articles);
  if (html) {
    box.classList.remove('w-dim');
    box.innerHTML = html;
  } else box.remove();
  place();
}

// ── Saved words, for Anki (kept in this browser only) ─────────────────────────
// { word, article, plural, meaning, parts, examples: [{ form, text, tr, url }] }

const WORDS_KEY = 'words';
function savedWords() {
  try {
    const list = JSON.parse(localStorage.getItem(WORDS_KEY));
    return Array.isArray(list) ? list.filter((w) => w?.word && Array.isArray(w.examples)) : [];
  } catch { return []; }
}
/** @returns {boolean} false if the browser refused */
function storeWords(list) {
  try { localStorage.setItem(WORDS_KEY, JSON.stringify(list)); } catch { return false; }
  listSaved();
  return true;
}

/** ☆ Save word → ★ Saved, or "add this sentence" for a word saved from another one. */
function saveButton(entry, example) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'w-save';
  const label = () => {
    const old = savedWords().find((w) => w.word === entry.word);
    const isNew = example && !old?.examples.some((x) => x.text === example.text);
    button.textContent = !old ? '☆ Save word' : isNew ? '✓ Saved already · add this sentence' : '★ Saved';
    button.disabled = !!old && !isNew;
  };
  button.addEventListener('click', () => {
    const list = savedWords();
    const old = list.find((w) => w.word === entry.word);
    const word = { ...old, ...entry, examples: [...(old?.examples ?? []), ...(example ? [example] : [])] };
    if (storeWords([word, ...list.filter((w) => w !== old)])) label();
    else button.textContent = 'Not saved: this browser does not allow it';
  });
  label();
  return button;
}

/** One line for each word. Anki reads the # lines itself: nothing to set up, and a second import updates the cards. */
function ankiFile(list) {
  const field = (html) => html.replace(/\s+/g, ' ').trim();
  const bold = ({ text, form }) => esc(text).replace(new RegExp(`(?<!\\p{L})${form}(?!\\p{L})`, 'u'), '<b>$&</b>');
  const rows = list.map((w) => [
    `berlin-briefing-${w.word}`,
    `${esc(`${w.article ? `${w.article} ` : ''}${w.word}`)}${w.examples.map((x) => `<br><br>${bold(x)}`).join('')}`,
    [
      `<b>${esc(w.meaning)}</b>`,
      w.plural && `plural: die ${esc(w.plural)}`,
      w.parts && esc(w.parts),
      ...w.examples.map((x) => [esc(x.tr), /^https?:/.test(x.url) && `<a href="${esc(x.url)}">Artikel</a>`].filter(Boolean).join(' · ')),
    ].filter(Boolean).join('<br><br>'),
  ]);
  return ['#separator:tab', '#html:true', '#guid column:1', '#columns:ID\tFront\tBack', '#tags:BerlinBriefing', ...rows.map((r) => r.map(field).join('\t'))].join('\n') + '\n';
}

async function exportWords() {
  const name = `berlin-briefing-${new Date().toLocaleDateString('sv')}.txt`;
  const file = new File([ankiFile(savedWords())], name, { type: 'text/plain' });
  // On a phone: the share sheet, straight to AnkiMobile or to Files
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const savedBox = document.createElement('details');
savedBox.id = 'saved-words';
document.querySelector('footer').before(savedBox);
function listSaved() {
  const list = savedWords();
  savedBox.hidden = !list.length;
  savedBox.innerHTML = `<summary>★ <span lang="de">Meine Wörter</span><span lang="en">My words</span> (${list.length})</summary>` +
    '<button type="button" class="refresh" data-export><span lang="de">Für Anki exportieren</span><span lang="en">Export for Anki</span></button>' +
    list.map((w) => `<div class="w-row"><div>${art(w.article)}<span class="w" role="button" tabindex="0">${esc(w.word)}</span> <span class="w-dim">${esc(w.meaning)}</span>` +
      w.examples.map((x) => `<p class="w-dim">${esc(x.text)}</p>`).join('') +
      `</div><button type="button" data-remove="${esc(w.word)}" aria-label="Remove ${esc(w.word)}">✕</button></div>`).join('');
}
savedBox.addEventListener('click', (e) => {
  if (e.target.closest('[data-export]')) return exportWords();
  const word = e.target.closest('[data-remove]')?.dataset.remove;
  if (word && confirm(document.documentElement.dataset.lang === 'de' ? `„${word}“ löschen?` : `Remove “${word}”?`)) storeWords(savedWords().filter((w) => w.word !== word));
});

/** The sentences of a text. "31. Dezember" is not the end of one. */
function sentencesOf(text, lang) {
  const out = [];
  const parts = Intl.Segmenter ? [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)].map((s) => s.segment) : [text];
  for (const s of parts) {
    if (/\d\.\s*$/.test(out.at(-1) ?? '')) out[out.length - 1] += s;
    else out.push(s);
  }
  return out;
}

/** The sentence the word stands in, with its translation if the page has one. */
function exampleOf(span) {
  const block = span.parentElement;
  const text = block.textContent;
  let at = 0;
  for (let n = span.previousSibling; n; n = n.previousSibling) at += n.textContent.length;
  const all = sentencesOf(text, 'de');
  let end = 0;
  const i = all.findIndex((s) => (end += s.length) > at);
  const other = block.nextElementSibling?.lang === 'en' ? block.nextElementSibling.textContent : '';
  const english = other && other !== text ? sentencesOf(other, 'en') : [];
  return {
    form: span.textContent,
    text: all[i].trim(),
    tr: (english.length === all.length ? english[i] : other !== text ? other : '').trim(), // not sentence by sentence: all of it
    url: span.closest('li')?.querySelector('.more a')?.href ?? '',
  };
}

// ── Words of the page ─────────────────────────────────────────────────────────

/** Makes each German word of an opened story tappable. */
function wrapWords(story) {
  if (story.dataset.words) return;
  story.dataset.words = '1';
  for (const el of story.querySelectorAll('h3[lang="de"], .more p[lang="de"]')) {
    const text = el.textContent;
    el.textContent = '';
    let at = 0;
    for (const m of text.matchAll(LETTERS)) {
      const span = document.createElement('span');
      span.className = 'w';
      span.textContent = m[0];
      el.append(text.slice(at, m.index), span);
      at = m.index + m[0].length;
    }
    el.append(text.slice(at));
  }
}

/** The words beside it, to tell "ich weiß" from "das Weiß". */
function contextOf(span) {
  const before = span.previousSibling?.textContent ?? '';
  const beside = (el) => (el?.classList.contains('w') ? el.textContent : undefined);
  const prev = beside(span.previousElementSibling);
  return { prev, next: beside(span.nextElementSibling), sentenceStart: !prev || /[.!?:„"“»«]/.test(before) };
}

document.addEventListener('toggle', (e) => {
  if (e.target.matches?.('li > details') && e.target.open) wrapWords(e.target);
}, true);

document.addEventListener('click', (e) => {
  if (pop.contains(e.target)) return;
  const span = e.target.closest?.('.w');
  const story = span?.closest('li > details');
  // The first tap on a headline opens the story, as before; once it is open, its words can be tapped.
  if (!span || (story && !story.open)) {
    if (!pop.hidden) {
      e.preventDefault(); // a tap beside the popup only closes it
      closePop();
    }
    return;
  }
  e.preventDefault();
  if (span === anchor) closePop();
  else open(span, span.textContent, story ? contextOf(span) : { sentenceStart: false }, story ? exampleOf(span) : null);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePop();
  if (e.key === 'Enter' && e.target.matches?.('.w')) e.target.click();
});
addEventListener('resize', () => { if (anchor) place(); });
listSaved();
})();
