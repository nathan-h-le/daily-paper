# Berlin Briefing

The top 15 headlines that matter in Berlin (10 Berlin, 5 rest of Germany), in German or English,
updated twice a day. It's a static page built by `news.py` and published with GitHub Pages.

- **Newspapers:** edit `feeds.json` (sources, how many stories, words to skip).
- **Topics ranked higher:** `TOPICS` and `score()` in `news.py`.
- **Refresh now:** GitHub → Actions → *Update news* → *Run workflow*.
- **English headlines:** add a free DeepL API key as the repository secret `DEEPL_API_KEY`.
- **Run locally:** `python3 news.py`, then open `docs/index.html`.
