"""Seleziona le uscite sala italiane dei prossimi 60 giorni."""
import json
import os
import re
import unicodedata
from datetime import datetime, timedelta
from html import unescape
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen
from zoneinfo import ZoneInfo

PAESI = {"US": "USA", "GB": "Regno Unito", "IT": "Italia", "FR": "Francia", "DE": "Germania", "ES": "Spagna", "JP": "Giappone", "CA": "Canada", "AU": "Australia", "KR": "Corea del Sud"}

ROOT = Path(__file__).resolve().parents[1]
MESI = "gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre".split()


def normalizza(testo):
    return "".join(c for c in unicodedata.normalize("NFKD", testo.casefold()) if c.isalnum())


def calendario(inizio, fine):
    risultati = {}
    giorni = (inizio + timedelta(days=i) for i in range((fine - inizio).days + 1))
    mesi = {(giorno.year, giorno.month) for giorno in giorni}
    for anno, mese in sorted(mesi):
        base = f"https://www.mymovies.it/film/uscita/{MESI[mese-1]}/{anno}/"
        pagina = 1
        while True:
            with urlopen(f"{base}?p={pagina}", timeout=25) as risposta:
                html = risposta.read().decode("utf-8")
            for blocco in html.split('class="schedine-titolo"')[1:]:
                titolo = re.match(r'>\s*<a href="(https://www\.mymovies\.it/film/[^"]+)" title="([^"]+)"', blocco)
                data = re.search(r'<strong>Uscita</strong>\s*<a [^>]+\?data=(\d\d/\d\d/\d{4})', blocco)
                if titolo and data:
                    giorno = datetime.strptime(data[1], "%d/%m/%Y").date().isoformat()
                    risultati[(normalizza(unescape(titolo[2])), giorno)] = titolo[1]
            pagina += 1
            if f'{base}?p={pagina}"' not in html:
                break
    return risultati


def tmdb(percorso, **parametri):
    query = urlencode(dict(language="it-IT", api_key=os.environ["TMDB_KEY"], **parametri))
    with urlopen(f"https://api.themoviedb.org/3/{percorso}?{query}", timeout=30) as risposta:
        return json.load(risposta)


def raccogli():
    oggi = datetime.now(ZoneInfo("Europe/Rome")).date()
    fine = oggi + timedelta(days=60)
    calendario_it = calendario(oggi, fine)
    candidati = {}
    for pagina in range(1, 6):
        dati = tmdb("discover/movie", region="IT", with_release_type=3, page=pagina,
                    **{"release_date.gte": oggi.isoformat(), "release_date.lte": fine.isoformat()})
        candidati.update({m["id"]: m for m in dati["results"]})
        if pagina >= dati["total_pages"]:
            break
    sale = json.loads((ROOT / "data/programmazione.json").read_text())["sale"]
    titoli = {voce["titolo"] for sala in sale.values() for voce in sala if voce["finoAl"] >= oggi.isoformat()}
    in_sala = set()
    for titolo in sorted(titoli):
        risultati = tmdb("search/movie", query=titolo, region="IT")["results"]
        esatti = [m for m in risultati if normalizza(titolo) in
                  (normalizza(m["title"]), normalizza(m["original_title"]))]
        if len(esatti) == 1:
            in_sala.add(esatti[0]["id"])
            candidati[esatti[0]["id"]] = esatti[0]
    notizie = json.loads((ROOT / "data/notizie.json").read_text())
    citati = {s["tmdbId"] for n in notizie["notizie"] for s in n.get("soggetti", [])
              if s.get("tipo") == "film" and s.get("tmdbId") and not s.get("inLibreria")}
    candidati.update(dict.fromkeys(citati))
    proposte = []
    for identita in candidati:
        d = tmdb(f"movie/{identita}", append_to_response="release_dates,credits,videos,keywords", include_video_language="it,en,null")
        date = sorted({r["release_date"][:10] for paese in d["release_dates"]["results"] if paese["iso_3166_1"] == "IT"
                       for r in paese["release_dates"] if r["type"] == 3 and ((identita in in_sala or identita in citati) or oggi.isoformat() <= r["release_date"][:10] <= fine.isoformat())})
        if not date and identita not in in_sala and identita not in citati:
            continue
        generi = [g["name"] for g in d["genres"]]
        regia = next((c["name"] for c in d["credits"]["crew"] if c["job"] == "Director"), "")
        parole = {p["name"] for p in d["keywords"]["keywords"]}
        escluso = "jumanji" in d["title"].casefold() or ("superhero" in parole and identita != 969681) or "Famiglia" in generi or ("Commedia" in generi and any(p["iso_3166_1"] == "IT" for p in d["production_countries"]))
        if escluso and identita not in in_sala and identita not in citati:
            continue
        trailer = sorted((v for v in d["videos"]["results"] if v["site"] == "YouTube" and v["type"] == "Trailer"), key=lambda v: v["iso_639_1"] != "it")
        uscita = next((data for data in date if data >= oggi.isoformat()), date[-1] if date else None)
        fonte = calendario_it.get((normalizza(d["title"]), uscita))
        cast = d["credits"]["cast"][:8]
        proposte.append(dict(tmdbId=identita, title=d["title"], originalTitle=d["original_title"], release=uscita, releaseFonte="IT" if uscita else None, suggeribile=not escluso and bool(uscita and oggi.isoformat() <= uscita <= fine.isoformat()),
                             countries=[PAESI.get(c["iso_3166_1"], c["name"]) for c in d.get("production_countries", []) if c.get("name")],
                             fonteIt=fonte, saga=(d.get("belongs_to_collection") or {}).get("name"), director=regia, genres=generi, cast=[c["name"] for c in cast], castDetail=[
                                 dict(name=c["name"], character=c["character"], profile=c["profile_path"]) for c in cast],
                             runtime=d["runtime"], plot=d["overview"], poster=d["poster_path"], backdrop=d["backdrop_path"],
                             trailer="https://www.youtube.com/watch?v="+trailer[0]["key"] if trailer else None))
    if not candidati or not calendario_it:
        raise ValueError("Fonti prive di risultati: conservo il calendario precedente")
    return sorted(proposte, key=lambda m: (m["release"] or "9999", m["title"]))


if __name__ == "__main__":
    dati = raccogli()
    (ROOT / "data/uscite.json").write_text(json.dumps(dati, ensure_ascii=False, indent=2)+"\n")
    print(f"{len(dati)} uscite italiane")
