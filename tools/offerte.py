"""Offerte italiane per ID TMDB. Nessuna credenziale viene inviata a JustWatch."""
import concurrent.futures
import datetime as dt
import json
import os
from pathlib import Path
import re
import time
import unicodedata
from urllib.parse import urlencode
from urllib.request import urlopen

DATA = Path(__file__).resolve().parents[1] / 'data'
JW = 'https://www.justwatch.com/it/film/'
ARCHIVIO = DATA / 'offerte.json'


def slug(nome):
    testo = unicodedata.normalize('NFKD', nome or '').encode('ascii', 'ignore').decode()
    return re.sub('[^a-z0-9]+', '-', testo.lower()).strip('-')


def estrai(pagina, film):
    """Verifica l'identità prima di leggere le offerte pubbliche Movie/WatchAction."""
    for blocco in re.findall(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', pagina, re.S):
        for movie in json.loads(blocco).get('@graph', []):
            if movie.get('@type') != 'Movie' or not movie.get('@id', '').startswith(JW):
                continue
            imdb = re.search(r'"ExternalIds","(tt\d+)"', pagina)
            if imdb and film.get('imdbId'):
                if imdb[1] != film['imdbId']:
                    continue
            else:
                titoli = {slug(film.get(k)) for k in ('title', 'originalTitle')} - {''}
                registi = {slug(x.get('name')) for x in movie.get('director', [])} - {''}
                if slug(movie.get('name')) not in titoli or slug(film.get('director')) not in registi:
                    continue
            inclusi, noleggi, gratis = set(), {}, set()
            for azione in movie.get('potentialAction', []):
                off = azione.get('expectsAcceptanceOf') or {}
                if off.get('eligibleRegion', {}).get('name') != 'IT' or off.get('availability') != 'https://schema.org/InStock':
                    continue
                nome = off.get('offeredBy', {}).get('name')
                if not nome:
                    continue
                tipo = off.get('businessFunction', '').split('#')[-1]
                prezzo = off.get('price')
                if tipo == 'LeaseOut' and off.get('priceCurrency') == 'EUR' and isinstance(prezzo, (float, int)) and prezzo > 0:
                    cent = round(prezzo * 100)
                    noleggi[nome] = min(cent, noleggi.get(nome, cent))
                if tipo == 'ProvideService':
                    if any(p.get('name') == 'BillingPeriod' for p in off.get('additionalProperty', [])):
                        inclusi.add(nome)
                    elif prezzo == 0:
                        gratis.add(nome)
            return dict(url=movie['@id'], inclusi=sorted(inclusi), gratis=sorted(gratis), noleggi=noleggi)


def cerca(film, vecchio):
    anno = (film.get('release') or '')[:4]
    nomi = [slug(film.get(k)) for k in ('originalTitle', 'title')]
    percorsi = [vecchio.get('url', '')] + [JW + s for s in dict.fromkeys(nomi + [n+'-'+anno for n in nomi]) if len(s) > 1]
    for url in dict.fromkeys(percorsi):
        if not url.startswith(JW):
            continue
        time.sleep(.35)
        try:
            with urlopen(url, timeout=9) as risposta:
                dati = estrai(risposta.read().decode(), film)
            if dati:
                return dati
        except Exception as errore:
            if getattr(errore, 'code', None) != 404:
                break
    return None


def aggiorna(coppia):
    film, precedente = coppia
    dati = cerca(film, precedente)
    if not dati and os.getenv('TMDB_KEY'):
        query = urlencode({'api_key': os.environ['TMDB_KEY']})
        try:
            with urlopen(f"https://api.themoviedb.org/3/movie/{int(film['tmdbId'])}/watch/providers?{query}", timeout=10) as r:
                it = json.load(r)['results'].get('IT', {})
            if it.get('link'):
                dati = dict(url=it['link'], inclusi=[x['provider_name'] for x in it.get('flatrate', [])],
                            gratis=[x['provider_name'] for x in it.get('free', []) + it.get('ads', [])],
                            noleggi={x['provider_name']: None for x in it.get('rent', [])})
        except Exception:
            pass
    if dati:
        dati['verifica'] = dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
    return str(film['tmdbId']), dati or precedente


def main():
    precedenti = json.loads(ARCHIVIO.read_text()) if ARCHIVIO.exists() else {}
    films = json.loads((DATA / 'movies.json').read_text())['movies']
    uscite = json.loads((DATA / 'uscite.json').read_text())
    oggi = dt.date.today().isoformat()
    indice = {str(m['tmdbId']): m for m in uscite + films
              if m.get('tmdbId') and m.get('lista') != 'visto' and (m.get('release') or '') <= oggi}
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        risultati = pool.map(aggiorna, [(m, precedenti.get(k, {})) for k, m in indice.items()])
        out = {k: v for k, v in risultati if v}
    if not out:
        raise RuntimeError('Nessuna fonte disponibile')
    ARCHIVIO.write_text(json.dumps(out, indent=2, ensure_ascii=False, sort_keys=True) + '\n')
    print(f'{len(out)}/{len(indice)} schede italiane, {sum(bool(v["noleggi"]) for v in out.values())} con noleggi')


if __name__ == '__main__':
    main()
