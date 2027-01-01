#!/usr/bin/env python3
"""Berlin Briefing: the top Berlin and Germany headlines on one phone-friendly page.

    python3 news.py          -> writes docs/index.html (+ docs/archive/<date>.html)

Set the DEEPL_API_KEY environment variable to enable the English version.
Uses only the Python standard library.
"""
from __future__ import annotations

import datetime as dt
import html
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
CONFIG = json.loads((ROOT / "feeds.json").read_text(encoding="utf-8"))
DOCS = ROOT / "docs"
CACHE_FILE = ROOT / "cache" / "translations.json"
SHOWN_FILE = ROOT / "cache" / "shown.json"
TZ = ZoneInfo(CONFIG["timezone"])
UA = "BerlinBriefing/1.0 (personal headline reader)"

# Topics that touch daily life in Berlin. Each regex is searched in the lowercased headline.
# (emoji, German label, English label, pattern)
TOPICS = {
    "transport": ("🚆", "Verkehr", "Transport", re.compile(
        r"\b(bvg|s-bahn|u-bahn|u\d{1,2}\b|tram|straßenbahn|bus|bahn\b|deutsche bahn|zug\b|züge|"
        r"streik|warnstreik|sperrung|gesperrt|baustelle|vbb|deutschlandticket|ticket|"
        r"flughafen|ber\b|verkehr|stau|ausfall|ausfälle|a100|autobahn|radweg)")),
    "money": ("💶", "Wohnen & Geld", "Housing & money", re.compile(
        r"\b(miet|wohnung|wohnen|nebenkosten|heizkosten|strom|gaspreis|energie|inflation|teurer|"
        r"steuer|rente|mindestlohn|bürgergeld|kosten|gebühr|löhne|gehalt|sparpaket|haushalt)|preis")),
    "rules": ("📋", "Regeln", "Rules", re.compile(
        r"verbot|\b(gesetz|neue regel|pflicht|bürgeramt|behörde|ämter|aufenthalt|visum|visa\b|"
        r"einbürgerung|ausländerbehörde|lea\b|frist|reform|beschl|senat|abgeordnetenhaus|ab januar)")),
    "safety": ("⚠️", "Wetter & Sicherheit", "Weather & safety", re.compile(
        r"\b(wetter|unwetter|sturm|orkan|glätte|glatteis|schnee|frost|hitze|gewitter|unwetterwarnung|warnung|"
        r"dwd|polizei|feuerwehr|brand\b|brände|feuer|evakuier|bombe|blindgänger|messer|angriff|"
        r"unfall|razzia|festnahme)")),
}

# Sections for the "more" feeds in feeds.json: (emoji, German label, English label).
SECTIONS = {
    "world":    ("🌍", "Welt", "World"),
    "economy":  ("📈", "Wirtschaft", "Economy"),
    "science":  ("🔬", "Wissen", "Science"),
    "tech":     ("💻", "Digital", "Tech"),
    "panorama": ("📰", "Panorama", "Panorama"),
    "culture":  ("🎭", "Kultur", "Culture"),
    "sport":    ("⚽", "Sport", "Sport"),
}

STOPWORDS = set("""
aber alle als also auch auf aus bei beim bis dass dem den der des die dies diese doch durch ein eine
einem einen einer eines für gegen hat haben hier ihre im immer ist jetzt kann kein mehr mit nach nicht
noch nur oder sich sie sind so soll über um und uns unter vom von vor war was weil wenn werden wie
wieder will wird wo zum zur zwei drei neue neuen neuer berlin berliner berlins""".split())


# ── Fetching & parsing ────────────────────────────────────────────────────────

def fetch(url: str) -> bytes:
    with urlopen(Request(url, headers={"User-Agent": UA}), timeout=20) as resp:
        return resp.read()


def local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def clean(text: str) -> str:
    text = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def shorten(text: str, limit: int = 200) -> str:
    """Keep the first one or two sentences of a feed summary, without the author byline."""
    text = re.sub(r"\s*(Von|Ein Kommentar von|Eine Analyse von) [A-ZÄÖÜ][\w.\- ]{2,60}\.?$", "", text)
    sentences = re.split(r"(?<=[.!?])\s+(?=[A-ZÄÖÜ„\"0-9])", text)
    out = ""
    for sentence in sentences[:2]:
        if out and len(out) + len(sentence) > limit:
            break
        out = f"{out} {sentence}".strip()
    if len(out) > limit + 60:  # one very long sentence: cut at a word
        out = out[:limit].rsplit(" ", 1)[0].rstrip(",;:–-") + " …"
    return out


def parse_date(raw: str | None) -> dt.datetime | None:
    if not raw:
        return None
    try:
        d = parsedate_to_datetime(raw)
    except (TypeError, ValueError):
        try:
            d = dt.datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            return None
    return d if d.tzinfo else d.replace(tzinfo=TZ)


def parse_feed(data: bytes, feed: dict) -> list[dict]:
    """Turn RSS or Atom XML into a list of story dicts, in the feed's own order."""
    root = ET.fromstring(data)
    stories = []
    for el in root.iter():
        if local_name(el.tag) not in ("item", "entry"):
            continue
        fields, link = {}, None
        for child in el:
            name = local_name(child.tag)
            if name == "link" and not link:
                link = child.get("href") or (child.text or "").strip() or None
            elif name not in fields:
                fields[name] = child.text or ""
        link = link or fields.get("guid", "").strip()
        title = clean(fields.get("title", ""))
        if feed.get("strip_kicker") and ": " in title:
            kicker, rest = title.split(": ", 1)  # "Technische Probleme: VBB-Apps gestört" -> drop kicker
            if len(rest) >= 25:
                title = rest
        if not title or not link.startswith(("http://", "https://")):
            continue
        stories.append({
            "title": title,
            "summary": shorten(clean(fields.get("description") or fields.get("summary") or "")),
            "link": link,
            "source": feed["source"],
            "published": parse_date(fields.get("pubDate") or fields.get("published")
                                    or fields.get("updated") or fields.get("date")),
            "position": len(stories),
        })
    return stories


def load_feed(feed: dict) -> list[dict]:
    try:
        stories = parse_feed(fetch(feed["url"]), feed)
        print(f"  ok   {len(stories):3d}  {feed['source']:<12} {feed['url']}", file=sys.stderr)
        return stories
    except Exception as exc:  # one broken feed must never break the whole page
        print(f"  FAIL      {feed['source']:<12} {feed['url']}  ({exc})", file=sys.stderr)
        return []


# ── Analysis ──────────────────────────────────────────────────────────────────

def tokens(title: str) -> set[str]:
    return {w for w in re.findall(r"[a-zäöüß0-9-]{4,}", title.lower()) if w not in STOPWORDS}


def similar(a: set[str], b: set[str]) -> bool:
    """Two headlines are about the same story if they share enough meaningful words."""
    if not a or not b:
        return False
    common = len(a & b)
    return common >= 2 and common / min(len(a), len(b)) >= 0.34


def collect(now: dt.datetime) -> list[dict]:
    skip_titles = [s.lower() for s in CONFIG.get("skip_titles", [])]
    max_age = CONFIG["max_age_hours"]
    jobs = [(bucket, feed) for bucket in ("berlin", "germany", "more") for feed in CONFIG.get(bucket, [])]
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(lambda job: load_feed(job[1]), jobs))

    stories, seen_links = [], set()
    for (bucket, feed), items in zip(jobs, results):
        for s in items:
            lower = s["title"].lower()
            if s["link"] in seen_links or any(p in lower for p in skip_titles):
                continue
            if any(p in s["link"] for p in feed.get("skip_links", [])):
                continue
            age = (now - s["published"]).total_seconds() / 3600 if s["published"] else max_age / 2
            if age > max_age:
                continue
            seen_links.add(s["link"])
            # A national paper writing about Berlin counts as Berlin news.
            if bucket == "more":   # other topics stay in their own section
                s["bucket"], s["section"] = "more", feed["section"]
            else:
                s["bucket"] = "berlin" if bucket == "berlin" or re.search(r"\bberlin", lower) else "germany"
            s["age_hours"] = max(age, 0.0)
            s["topics"] = [key for key, (*_, rx) in TOPICS.items() if rx.search(lower)]
            s["tokens"] = tokens(s["title"])
            stories.append(s)

    # coverage = how many *other* newspapers are running the same story
    for s in stories:
        others = {o["source"] for o in stories
                  if o["source"] != s["source"] and similar(s["tokens"], o["tokens"])}
        s["coverage"] = len(others)
    return stories


def score(story: dict) -> float:
    """Higher score = more important for someone living in Berlin.

    Available fields on `story`:
      age_hours  float      hours since it was published (0 = just now)
      coverage   int        how many OTHER newspapers run the same story (0, 1, 2, ...)
      topics     list[str]  matched life topics: "transport", "money", "rules", "safety"
      position   int        rank inside its own feed (0 = the editors' top story)
      bucket     str        "berlin" or "germany"
    """
    # Life topics count most, then coverage across papers; older and lower-placed stories sink.
    return 4 * len(story["topics"]) + 3 * story["coverage"] - 0.2 * story["age_hours"] - 0.1 * story["position"]


def pick(stories: list[dict]) -> tuple[list[dict], list[dict], list[dict]]:
    for s in stories:
        s["score"] = score(s)
    ranked = sorted(stories, key=lambda s: s["score"], reverse=True)
    chosen: list[dict] = []
    min_score = CONFIG.get("min_score", -1e9)

    def take(bucket: str, n: int, per_source: int) -> list[dict]:
        picked: list[dict] = []
        for cap in (per_source, n):          # second pass relaxes the per-paper limit
            for s in ranked:
                if len(picked) >= n:
                    return picked
                if s["bucket"] != bucket or s in chosen:
                    continue
                if bucket != "more" and s["score"] < min_score:
                    continue  # too old or minor: leave the slot to another topic
                group = s.get("section", s["source"])   # "more": limit per topic, not per paper
                if sum(p.get("section", p["source"]) == group for p in picked) >= cap:
                    continue
                if any(similar(s["tokens"], c["tokens"]) for c in chosen):
                    continue  # same story already on the page
                picked.append(s)
                chosen.append(s)
        return picked

    berlin = take("berlin", CONFIG["berlin_count"], per_source=4)
    germany = take("germany", CONFIG["germany_count"] + CONFIG["berlin_count"] - len(berlin), per_source=2)
    # Not enough new Berlin/Germany headlines: fill the page from other topics.
    missing = CONFIG["berlin_count"] + CONFIG["germany_count"] - len(berlin) - len(germany)
    more = take("more", missing, per_source=1) if missing > 0 else []
    return berlin, germany, more


# ── Translation (DeepL) ───────────────────────────────────────────────────────

def translate(titles: list[str]) -> tuple[dict[str, str], bool]:
    cache = json.loads(CACHE_FILE.read_text(encoding="utf-8")) if CACHE_FILE.exists() else {}
    key = os.environ.get("DEEPL_API_KEY", "").strip()
    missing = [t for t in titles if t not in cache]
    if key and missing:
        free = "api-free.deepl.com"
        pro = "api.deepl.com"
        hosts = [free, pro] if key.endswith(":fx") else [pro, free]
        print(f"  DeepL key: {len(key)} characters, ends with ':fx': {key.endswith(':fx')}", file=sys.stderr)
        for host in hosts:  # a key sent to the wrong service gets 403, so try the other one too
            req = Request(
                f"https://{host}/v2/translate",
                data=json.dumps({"text": missing, "source_lang": "DE", "target_lang": "EN-GB"}).encode(),
                headers={"Authorization": f"DeepL-Auth-Key {key}", "Content-Type": "application/json",
                         "User-Agent": UA},
            )
            try:
                with urlopen(req, timeout=30) as resp:
                    for src, tr in zip(missing, json.load(resp)["translations"]):
                        cache[src] = tr["text"]
                print(f"  translated {len(missing)} headlines via {host}", file=sys.stderr)
                break
            except Exception as exc:
                print(f"  translation via {host} failed: {exc}", file=sys.stderr)
    # keep the cache small: the most recent 400 entries
    cache = dict(list(cache.items())[-400:])
    CACHE_FILE.parent.mkdir(exist_ok=True)
    CACHE_FILE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    return cache, all(t in cache for t in titles)


# ── Rendering ─────────────────────────────────────────────────────────────────

DAYS_DE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"]
MONTHS_DE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August",
             "September", "Oktober", "November", "Dezember"]


def bilingual(de: str, en: str, tag: str = "span") -> str:
    return f'<{tag} lang="de">{html.escape(de)}</{tag}><{tag} lang="en">{html.escape(en)}</{tag}>'


def render_item(s: dict, translations: dict[str, str]) -> str:
    en = translations.get(s["title"], s["title"])
    tags = "".join(
        f'<span class="tag">{TOPICS[t][0]} {bilingual(TOPICS[t][1], TOPICS[t][2])}</span>'
        for t in s["topics"][:2])
    if s.get("section") in SECTIONS:
        emoji, de, en = SECTIONS[s["section"]]
        tags = f'<span class="tag">{emoji} {bilingual(de, en)}</span>' + tags
    ts = int(s["published"].timestamp() * 1000) if s["published"] else ""
    summary = ""
    if s["summary"]:
        summary = bilingual(s["summary"], translations.get(s["summary"], s["summary"]), "p")
    return (
        f'<li><details><summary>'
        f'{bilingual(s["title"], en, "h3")}'
        f'<p class="meta"><span class="src">{html.escape(s["source"])}</span>'
        f'<time data-ts="{ts}"></time>{tags}</p></summary>'
        f'<div class="more">{summary}'
        f'<a href="{html.escape(s["link"])}" target="_blank" rel="noopener">'
        f'{bilingual("Zum Artikel →", "Read the full article →")}</a></div>'
        f'</details></li>'
    )


def render(berlin: list[dict], germany: list[dict], more: list[dict], translations: dict[str, str],
           all_translated: bool, now: dt.datetime) -> str:
    date_de = f"{DAYS_DE[now.weekday()]}, {now.day}. {MONTHS_DE[now.month - 1]} {now.year}"
    date_en = now.strftime("%A, %-d %B %Y")
    note = "" if all_translated else (
        '<p class="note" lang="en">English translation is not available right now, so some headlines are shown in German.</p>')
    if not berlin and not germany and not more:
        note += ('<p class="note"><span lang="de">Keine neuen Nachrichten seit dem letzten Update.</span>'
                 '<span lang="en">No new headlines since the last update.</span></p>')
    sections = []
    start = 1
    for de, en, items in (("Berlin", "Berlin", berlin), ("Deutschland", "Germany", germany),
                           ("Weitere Themen", "More topics", more)):
        if items:
            body = "".join(render_item(s, translations) for s in items)
            sections.append(f'<section><h2>{bilingual(de, en)}</h2>'
                            f'<ol start="{start}">{body}</ol></section>')
            start += len(items)
    return (TEMPLATE
            .replace("{{TITLE}}", html.escape(CONFIG["title"]))
            .replace("{{REPO}}", os.environ.get("GITHUB_REPOSITORY", "nathan-h-le/daily-paper"))
            .replace("{{DATE}}", bilingual(date_de, date_en))
            .replace("{{UPDATED}}", str(int(now.timestamp() * 1000)))
            .replace("{{NOTE}}", note)
            .replace("{{SECTIONS}}", "".join(sections)))


TEMPLATE = """<!DOCTYPE html>
<html lang="de" data-lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{{TITLE}}</title>
<meta name="apple-mobile-web-app-title" content="{{TITLE}}">
<meta name="theme-color" content="#f5f2ea" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#16150f" media="(prefers-color-scheme: dark)">
<link rel="apple-touch-icon" href="icon.png">
<link rel="icon" href="icon.png">
<link rel="stylesheet" href="words.css">
<script src="words.js" defer></script>
<script>
  (function () {
    var l = "de";
    try { l = localStorage.getItem("lang") || "de"; } catch (e) {}
    document.documentElement.dataset.lang = l;
    document.documentElement.lang = l;
  })();
</script>
<style>
  :root {
    --bg: #f5f2ea; --ink: #1b1a17; --muted: #6f6a5f; --rule: #dcd6c8;
    --accent: #c8102e; --chip: #ebe6da;
    --serif: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif;
    --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #16150f; --ink: #ece8dd; --muted: #9a9486; --rule: #2e2c25; --accent: #ff5a5f; --chip: #25231c; }
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    margin: 0 auto; max-width: 640px; background: var(--bg); color: var(--ink);
    font-family: var(--sans); line-height: 1.35;
    padding: max(16px, env(safe-area-inset-top)) 18px max(28px, env(safe-area-inset-bottom));
  }
  html[data-lang="de"] [lang="en"], html[data-lang="en"] [lang="de"] { display: none; }
  header { border-bottom: 3px double var(--ink); padding-bottom: 10px; margin-bottom: 6px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h1 { font-family: var(--serif); font-size: 30px; letter-spacing: -0.01em; margin: 0; }
  h1 b { color: var(--accent); font-weight: inherit; }
  .date { margin: 4px 0 0; color: var(--muted); font-size: 14px; }
  .lang { display: flex; border: 1px solid var(--ink); border-radius: 999px; overflow: hidden; flex: none; }
  .lang button {
    font: 600 13px var(--sans); padding: 7px 13px; border: 0; background: none; color: var(--ink);
    min-width: 44px; min-height: 34px; cursor: pointer;
  }
  .lang button[aria-pressed="true"] { background: var(--ink); color: var(--bg); }
  h2 {
    font: 700 12px var(--sans); letter-spacing: 0.12em; text-transform: uppercase;
    color: var(--accent); margin: 22px 0 2px;
  }
  ol { list-style: none; margin: 0; padding: 0; counter-reset: n calc(var(--start, 1) - 1); }
  li { counter-increment: n; border-bottom: 1px solid var(--rule); }
  summary {
    display: grid; grid-template-columns: 28px 1fr; column-gap: 8px;
    padding: 13px 0; cursor: pointer; list-style: none; -webkit-tap-highlight-color: transparent;
  }
  summary::-webkit-details-marker { display: none; }
  summary::before {
    content: counter(n); grid-row: span 2; font: 600 15px var(--serif);
    color: var(--muted); padding-top: 2px;
  }
  summary:active h3, details[open] h3 { color: var(--accent); }
  .more { margin: -4px 0 0 36px; padding-bottom: 14px; animation: open .18s ease-out; }
  .more p { margin: 0 0 8px; font: 16px/1.45 var(--serif); }
  .more a { font: 600 13.5px var(--sans); color: var(--accent); text-decoration: none; }
  @keyframes open { from { opacity: 0; transform: translateY(-4px); } }
  h3 { font: 600 18px/1.3 var(--serif); margin: 0; }
  .meta {
    margin: 5px 0 0; font-size: 12.5px; color: var(--muted);
    display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px;
  }
  .src { font-weight: 600; }
  time:not(:empty)::before { content: "· "; }
  .tag { background: var(--chip); border-radius: 4px; padding: 1px 6px; font-size: 11.5px; }
  .note { font-size: 13px; color: var(--muted); background: var(--chip); padding: 8px 10px; border-radius: 6px; }
  footer { margin-top: 22px; font-size: 12.5px; color: var(--muted); text-align: center; }
  .refresh {
    display: block; margin: 12px auto 0; font: 600 13px var(--sans); color: var(--ink);
    background: none; border: 1px solid var(--ink); border-radius: 999px;
    padding: 8px 16px; min-height: 36px; cursor: pointer;
  }
  .refresh:disabled { opacity: .55; cursor: default; }
  #status:not(:empty) { display: block; margin-top: 8px; }
</style>
</head>
<body>
<header>
  <div class="top">
    <h1>{{TITLE}}</h1>
    <div class="lang" role="group" aria-label="Sprache / Language">
      <button type="button" data-set="de">DE</button>
      <button type="button" data-set="en">EN</button>
    </div>
  </div>
  <p class="date">{{DATE}}</p>
</header>
{{NOTE}}
<main>{{SECTIONS}}</main>
<footer>
  <span lang="de">Aktualisiert</span><span lang="en">Updated</span>
  <span id="updated" data-ts="{{UPDATED}}"></span>
  <button type="button" class="refresh" id="refresh">
    <span lang="de">↻ Jetzt aktualisieren</span><span lang="en">↻ Update now</span>
  </button>
  <span id="status" role="status"></span>
</footer>
<script>
  var root = document.documentElement;
  document.querySelectorAll("ol[start]").forEach(function (ol) { ol.style.setProperty("--start", ol.start); });

  function ago(ms, de) {
    var m = Math.max(1, Math.round((Date.now() - ms) / 60000));
    if (m < 60) return de ? "vor " + m + " Min." : m + " min ago";
    var h = Math.round(m / 60);
    if (h < 24) return de ? "vor " + h + " Std." : h + " h ago";
    var d = Math.round(h / 24);
    return de ? "vor " + d + (d === 1 ? " Tag" : " Tagen") : d + (d === 1 ? " day ago" : " days ago");
  }

  function paint() {
    var de = root.dataset.lang === "de";
    document.querySelectorAll("time[data-ts]").forEach(function (t) {
      t.textContent = t.dataset.ts ? ago(+t.dataset.ts, de) : "";
    });
    var u = document.getElementById("updated");
    u.textContent = new Date(+u.dataset.ts).toLocaleString(de ? "de-DE" : "en-GB", {
      timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit"
    }) + " (" + ago(+u.dataset.ts, de) + ")";
    document.querySelectorAll(".lang button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.set === root.dataset.lang));
    });
  }

  document.querySelectorAll(".lang button").forEach(function (b) {
    b.addEventListener("click", function () {
      root.dataset.lang = root.lang = b.dataset.set;
      try { localStorage.setItem("lang", b.dataset.set); } catch (e) {}
      paint();
    });
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) paint(); });
  paint();

  // ── "Update now": starts the GitHub workflow, then waits for the new page ──
  // The GitHub token is asked for once and kept only in this browser (localStorage),
  // never in the published page.
  var REPO = "{{REPO}}", KEY = "gh-token";
  var btn = document.getElementById("refresh"), statusEl = document.getElementById("status");

  function say(de, en) { statusEl.textContent = root.dataset.lang === "de" ? de : en; }

  // What to tell the reader when GitHub refuses, and whether the saved token is bad.
  // Returns {de: "...", en: "...", forget: true|false}.
  // rateLimited: GitHub said no requests are left for now (X-RateLimit-Remaining: 0).
  function explain(code, rateLimited) {
    if ((code === 403 || code === 429) && rateLimited) return { de: "Zu viele Anfragen – bitte in einer Stunde erneut versuchen.", en: "Too many requests – please try again in an hour.", forget: false };
    if (code === 403) return { de: "Token hat nicht das Recht „Actions: Read and write“ – bitte Token prüfen und neu eingeben.", en: "Token lacks the “Actions: Read and write” permission – check it and enter it again.", forget: true };
    if (code === 401) return { de: "Token ungültig oder abgelaufen – bitte neu eingeben.", en: "Token invalid or expired – please enter it again.", forget: true };
    if (code === 404) return { de: "Token hat keinen Zugriff auf dieses Repository – bitte neu eingeben.", en: "Token can't see this repository – please enter it again.", forget: true };
    return { de: "Fehler " + code + " – bitte später erneut versuchen.", en: "Error " + code + " – please try again later.", forget: false };
  }

  // Reads the new page straight from the repository as soon as the workflow has pushed it,
  // instead of waiting ~30 s more for GitHub Pages to publish it. Checks every 3 s.
  function waitForNewPage(oldTs, token, started) {
    var secs = Math.round((Date.now() - started) / 1000);
    if (secs > 150) { say("Dauert länger als gedacht – bitte später neu laden.", "Taking longer than expected – reload later."); btn.disabled = false; return; }
    say("Neue Nachrichten werden geladen … " + secs + " s", "Fetching new headlines … " + secs + " s");
    setTimeout(function () {
      fetch("https://api.github.com/repos/" + REPO + "/contents/docs/index.html?ref=main", {
        cache: "no-store",
        headers: { "Authorization": "Bearer " + token, "Accept": "application/vnd.github.raw+json" }
      }).then(function (r) { if (!r.ok) throw r.status; return r.text(); })
        .catch(function () {   // API not reachable: fall back to the published page
          return fetch("index.html?t=" + Date.now(), { cache: "no-store" }).then(function (r) { return r.text(); });
        })
        .then(function (text) {
          var m = text.match(/id="updated" data-ts="(\\d+)"/);
          if (m && +m[1] > oldTs) { document.open(); document.write(text); document.close(); }
          else { waitForNewPage(oldTs, token, started); }
        }).catch(function () { waitForNewPage(oldTs, token, started); });
    }, 3000);
  }

  btn.addEventListener("click", function () {
    var token = null;
    try { token = localStorage.getItem(KEY); } catch (e) {}
    if (!token) {
      token = (prompt(root.dataset.lang === "de"
        ? "GitHub-Token einfügen (wird nur auf diesem Gerät gespeichert):"
        : "Paste your GitHub token (saved on this device only):") || "").trim();
      if (!token) return;
      try { localStorage.setItem(KEY, token); } catch (e) {}
    }
    btn.disabled = true;
    say("Wird gestartet …", "Starting …");
    fetch("https://api.github.com/repos/" + REPO + "/actions/workflows/update.yml/dispatches", {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "Accept": "application/vnd.github+json" },
      body: JSON.stringify({ ref: "main" })
    }).then(function (r) {
      if (r.status === 204) {
        waitForNewPage(+document.getElementById("updated").dataset.ts, token, Date.now());
        return;
      }
      var e = explain(r.status, r.headers.get("x-ratelimit-remaining") === "0");
      if (e.forget) { try { localStorage.removeItem(KEY); } catch (x) {} }
      say(e.de, e.en);
      btn.disabled = false;
    }).catch(function () {
      say("Keine Verbindung.", "No connection.");
      btn.disabled = false;
    });
  });
</script>
</body>
</html>
"""


# ── Already-shown stories ─────────────────────────────────────────────────────
# Each update shows only headlines that were not on an earlier page, and no other
# paper's version of the same story. cache/shown.json maps link -> [first shown
# (unix time), headline]; entries older than max_age_hours are dropped, because
# collect() skips stories that old anyway.

def load_shown(now: dt.datetime) -> dict[str, list]:
    try:
        shown = json.loads(SHOWN_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        shown = {}
    # Also count the links on the page that is live right now (covers the first run).
    try:
        page = (DOCS / "index.html").read_text(encoding="utf-8")
        for link in re.findall(r'<a href="([^"]+)" target="_blank"', page):
            shown.setdefault(html.unescape(link), [now.timestamp(), ""])
    except OSError:
        pass
    cutoff = now.timestamp() - CONFIG["max_age_hours"] * 3600
    return {link: v for link, v in shown.items() if v[0] >= cutoff}


def unseen(stories: list[dict], shown: dict[str, list]) -> list[dict]:
    """Stories whose link was never shown and that are not the same story as one shown."""
    by_link = {s["link"]: s["title"] for s in stories}
    seen = [tokens(title or by_link.get(link, "")) for link, (_, title) in shown.items()]
    return [s for s in stories
            if s["link"] not in shown and not any(similar(s["tokens"], t) for t in seen)]


def save_shown(shown: dict[str, list], stories: list[dict], now: dt.datetime) -> None:
    for s in stories:
        shown[s["link"]] = [now.timestamp(), s["title"]]
    SHOWN_FILE.parent.mkdir(exist_ok=True)
    SHOWN_FILE.write_text(json.dumps(shown, indent=1, sort_keys=True, ensure_ascii=False), encoding="utf-8")


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> int:
    now = dt.datetime.now(TZ)
    print("Fetching feeds…", file=sys.stderr)
    stories = collect(now)
    if not stories:
        print("No stories found; keeping the previous page.", file=sys.stderr)
        return 1
    shown = load_shown(now)
    fresh = unseen(stories, shown)
    print(f"{len(stories)} stories, {len(stories) - len(fresh)} already shown before", file=sys.stderr)
    berlin, germany, more = pick(fresh)
    page_stories = berlin + germany + more
    translations, all_translated = translate([t for s in page_stories for t in (s["title"], s["summary"]) if t])
    page = render(berlin, germany, more, translations, all_translated, now)
    save_shown(shown, page_stories, now)

    (DOCS / "archive").mkdir(parents=True, exist_ok=True)
    (DOCS / ".nojekyll").touch()
    (DOCS / "index.html").write_text(page, encoding="utf-8")
    (DOCS / "archive" / f"{now:%Y-%m-%d}.html").write_text(
        page.replace('="words.', '="../words.'), encoding="utf-8")

    print(f"\nWrote docs/index.html: {len(berlin)} Berlin + {len(germany)} Germany + {len(more)} more", file=sys.stderr)
    for i, s in enumerate(page_stories, 1):
        print(f"{i:2d}. [{s['score']:5.1f}] {s['source']:<12} {s['title']}  {s['topics']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
