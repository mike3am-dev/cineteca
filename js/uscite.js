const Uscite = (() => {
  const box = document.querySelector('#uscite');
  const elenco = box.querySelector('.uscite-elenco');
  const altri = box.querySelector('.uscite-altre');
  let film = [];
  let presentazioni = {};
  let ricerca = '';
  let limite = 6;
  let stato = 'caricamento';

  function affinita(m) {
    if (['Robert Eggers', 'David Fincher', 'Denis Villeneuve', 'Christopher Nolan', 'Aaron Sorkin'].includes(m.director))
      return [3, `La regia è di ${m.director}, tra gli autori che segui.`];
    const genere = m.genres.find(g => ['Horror', 'Thriller'].includes(g));
    if (genere) return [2, null];
    if (m.saga) return [2, `Fa parte della saga ${m.saga.replace(/ - (Collezione|Collection)$/i, '')}.`];
    if (m.genres.includes('Dramma')) return [1, null];
    return [0, null];
  }

  let ultimoElenco;
  function render() {
    if (box.hidden) return;
    const oggi = Programmazione.oggi();
    const disponibili = film.filter(m => !Store.haFilm(m.tmdbId) && !Store.scartato(m.tmdbId)
      && (ricerca ? [m.title, m.originalTitle, m.director, ...m.cast].some(v => v?.toLocaleLowerCase('it').includes(ricerca))
        : Store.inProgrammazione(m) || (m.suggeribile !== false && m.release > oggi)));
    disponibili.sort((a, b) => {
      const sala = Number(Store.inProgrammazione(b)) - Number(Store.inProgrammazione(a));
      return sala || (a.release || '9999').localeCompare(b.release || '9999') || a.title.localeCompare(b.title, 'it');
    });
    const testo = { caricamento: 'Caricamento delle uscite…', errore: 'Calendario non disponibile. Riapri Scopri per riprovare.',
      pronto: ricerca ? 'Nessun altro film nel catalogo Scopri.' : 'Hai esaminato tutte le uscite disponibili.' };
    let gruppo;
    const html = disponibili.slice(0, limite).map(m => {
      const periodo = Store.inProgrammazione(m) ? 'In sala oggi' : m.release
        ? new Date(m.release + 'T12:00:00').toLocaleDateString('it-IT', {month:'long',year:'numeric'})
        : 'Da definire';
      const intestazione = periodo !== gruppo && !ricerca
        ? `<h3 class="mese">${F.esc(periodo)}</h3>` : '';
      gruppo = periodo;
      const immagine = F.poster(m, 'w342');
      const data = Store.inProgrammazione(m) ? 'In sala oggi' : m.release ? F.dataLunga(new Date(m.release + 'T00:00:00')) : 'Data da definire';
      const lista = Store.inProgrammazione(m) || m.release > oggi ? 'cinema' : 'casa';
      const presentazione = presentazioni[`tmdb-${m.tmdbId}`];
      const trama = presentazione?.trama || m.plot || '';
      // La prima frase resta visibile; il seguito compare solo nei dettagli.
      const testoTrama = trama.trim();
      const fineFrase = testoTrama.search(/[.!?](?=\s|$)/);
      const breve = fineFrase < 0 ? testoTrama : testoTrama.slice(0, fineFrase + 1);
      const seguito = fineFrase < 0 ? '' : testoTrama.slice(fineFrase + 1).trim();
      const motivo = presentazione?.contesto || affinita(m)[1];
      const cast = (m.cast || []).slice(0, 2).join(', ');
      const dati = [...m.genres.slice(0, 2), m.runtime && F.durata(m.runtime)].filter(Boolean);
      return `${intestazione}<article class="uscita">
        ${immagine ? `<img class="uscita-luce" loading="lazy" src="${F.esc(immagine)}" alt="" onerror="this.remove()">` : ''}
          <div class="uscita-poster">${immagine ? `<img loading="lazy" src="${F.esc(immagine)}" alt="" onerror="this.remove()">` : ''}</div>
          <div class="uscita-info">
            <small class="${Store.inProgrammazione(m) ? 'in-sala' : ''}">${F.esc(data)}${!Store.inProgrammazione(m) && F.distanza(m.release) ? ' · ' + F.distanza(m.release) : ''}</small>
            <h3>${F.esc(m.title)}</h3>
            <p class="uscita-generi">${F.esc(dati.join(' · '))}</p>
            ${m.director ? `<p><span>Regia</span> ${F.esc(m.director)}</p>` : ''}
            ${cast ? `<p><span>Con</span> ${F.esc(cast)}</p>` : ''}
            ${m.countries?.length ? `<p class="uscita-paesi">${F.esc(m.countries.join(', '))}</p>` : ''}
          </div>
        <div class="uscita-testo">
        ${breve ? `<p>${F.esc(breve)}</p>` : ''}
        <details><summary>Dettagli</summary>
        ${motivo ? `<p>${F.esc(motivo)}</p>` : ''}
        ${seguito ? `<p>${F.esc(seguito)}</p>` : ''}
        ${(m.cast || []).length > 2 ? `<p>Nel cast anche ${F.esc(m.cast.slice(2).join(', '))}</p>` : ''}
        <a target="_blank" rel="noopener" href="https://www.themoviedb.org/movie/${Number(m.tmdbId)}">TMDB</a>
        ${m.fonteIt ? ` · <a target="_blank" rel="noopener" href="${F.esc(m.fonteIt)}">Data confermata da MYmovies</a>` : ''}</details>
        </div>
        <div class="uscita-azioni"><button class="btn btn-primary" data-aggiungi="${m.tmdbId}" data-lista="${lista}">+ ${lista === 'cinema' ? 'Al cinema' : 'Sul divano'}</button>
        ${m.trailer ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="${F.esc(m.trailer)}"><span aria-hidden="true"></span> Trailer</a>` : ''}
        <button class="uscita-salta" data-salta="${m.tmdbId}">Non mi interessa</button></div></article>`;
    }).join('') || `<p>${testo[stato]}</p>`;
    if (html !== ultimoElenco) {
      elenco.innerHTML = html;
      ultimoElenco = html;
    }
    altri.hidden = disponibili.length <= limite;
  }

  async function carica() {
    stato = 'caricamento';
    render();
    try {
      const [risposta, testi] = await Promise.all([
        fetch('data/uscite.json', { cache: 'no-cache' }),
        fetch('data/presentazioni.json', { cache: 'no-cache' }).catch(() => null)
      ]);
      if (testi?.ok) presentazioni = await testi.json();
      if (!risposta.ok) throw new Error();
      film = await risposta.json();
      stato = 'pronto';
    } catch { stato = 'errore'; }
    render();
  }

  altri.onclick = () => { limite += 6; render(); };
  elenco.onclick = evento => {
    const btn = evento.target.closest('button');
    if (!btn) return;
    const id = Number(btn.dataset.aggiungi || btn.dataset.salta);
    const m = film.find(m => m.tmdbId === id);
    if (!m || Store.haFilm(id) || Store.scartato(id)) return;
    if (btn.dataset.aggiungi) {
      const aggiunto = Store.aggiungi(m, btn.dataset.lista);
      Avviso.mostra(`${F.esc(m.title)} aggiunto alla libreria`, 'Annulla', () => Store.disfaAggiunta(aggiunto));
    } else {
      Store.scarta(id, m);
      Avviso.mostra('Proposta nascosta', 'Annulla', () => Store.riammetti(id));
    }
  };
  return { mostra(visibile, query) {
    if (query.toLocaleLowerCase('it') !== ricerca) limite = 6;
    ricerca = query.toLocaleLowerCase('it');
    const apertura = visibile && box.hidden;
    box.hidden = !visibile;
    if (apertura) carica();
    else render();
  } };
})();
