"""Aggiorna i cartelloni giornalieri MYmovies delle quattro sale preferite."""
import json
import re
from datetime import datetime
from html import unescape
from pathlib import Path
from urllib.request import urlopen
from zoneinfo import ZoneInfo

SALE = {
    "uci-bicocca": "milano/6748",
    "the-space-vimercate": "monza/vimercate/5231",
    "notorious-merlata": "milano/24450",
    "notorious-sesto": "milano/sestosangiovanni/6079",
}


def cartellone(percorso, giorno):
    url = f"https://www.mymovies.it/cinema/{percorso}/"
    with urlopen(url, timeout=30) as risposta:
        pagina = risposta.read().decode(risposta.headers.get_content_charset() or "utf-8")
    titoli = set()
    for scheda in pagina.split('class="schedine-titolo"')[1:]:
        titolo = re.match(r'>\s*<a\b[^>]*\btitle="([^"]+)"', scheda)
        oggi = scheda.partition("OGGI AL CINEMA")[2]
        orari = oggi.partition('orari-dettaglio')[2].partition('</div></div>')[0]
        if titolo and url in oggi.partition('orari-dettaglio')[0] and re.search(r'>\d{1,2}:\d{2}</span>', orari):
            titoli.add(unescape(titolo[1]).strip())
    if not titoli:
        raise ValueError(f"Nessun orario verificabile per {url}")
    return [{"titolo": titolo, "finoAl": giorno} for titolo in sorted(titoli)]


if __name__ == "__main__":
    giorno = datetime.now(ZoneInfo("Europe/Rome")).date().isoformat()
    sale = {nome: cartellone(percorso, giorno) for nome, percorso in SALE.items()}
    for nome, titoli in sale.items():
        print(f"{nome}: {len(titoli)} titoli per {giorno}")
    destinazione = Path(__file__).resolve().parents[1] / "data/programmazione.json"
    temporaneo = destinazione.with_suffix(".tmp")
    temporaneo.write_text(json.dumps({"sale": sale}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporaneo.replace(destinazione)
