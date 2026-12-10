const Uscite = (() => {
  const box = document.querySelector('#uscite');
  const elenco = box.querySelector('.uscite-elenco');
  const altri = box.querySelector('.uscite-altre');
  let film = [];
  let ricerca = '';
  let limite = 6;
  let stato = 'caricamento';

  function affinita(m) {
    if (['Robert Eggers', 'David Fincher', 'Denis Villeneuve', 'Christopher Nolan', 'Aaron Sorkin'].includes(m.director))
      return [3, `La regia è di ${m.director}, tra gli autori che segui.`];
    const genere = m.genres.find(g => ['Horror', 'Thriller'].includes(g));
    if (genere) return [2, `Un ${genere.toLowerCase()} per la tua prossima serata in sala.`];
    if (m.saga) return [2, `Fa parte della saga ${m.saga.replace(/ - (Collezione|Collection)$/i, '')}.`];
    if (m.genres.includes('Dramma')) return [1, 'Un dramma da valutare se hai voglia di cambiare ritmo.'];
    return [0, 'Fuori dai tuoi generi abituali.'];
  }

  function render() {
    if (box.hidden) return;
    const oggi = Programmazione.oggi();
    const disponibili = film.filter(m => !Store.haFilm(m.tmdbId) && !Store.scartato(m.tmdbId)
      && (ricerca ? [m.title, m.originalTitle, m.director, ...m.cast].some(v => v?.toLocaleLowerCase('it').includes(ricerca))
        : Store.inProgrammazione(m) || (m.suggeribile !== false && m.release > oggi)));
    const testo = { caricamento: 'Caricamento delle uscite…', errore: 'Calendario non disponibile. Riapri Scopri per riprovare.',
      pronto: ricerca ? 'Nessun altro film nel catalogo Scopri.' : 'Hai esaminato tutte le uscite disponibili.' };
    elenco.innerHTML = disponibili.slice(0, limite).map(m => {
      const immagine = F.poster(m, 'w185');
      const data = Store.inProgrammazione(m) ? 'In sala oggi' : m.release ? F.dataLunga(new Date(m.release + 'T00:00:00')) : 'Data da definire';
      const lista = Store.inProgrammazione(m) || m.release > oggi ? 'cinema' : 'casa';
      return `<article class="uscita">
        ${immagine ? `<img loading="lazy" src="${F.esc(immagine)}" alt="">` : ''}
        <div><small>${F.esc(data)} · Italia</small><h3>${F.esc(m.title)}</h3>
        <p>${F.esc([m.director, ...m.genres.slice(0,2)].filter(Boolean).join(' · '))}</p>
        <p>${F.esc(affinita(m)[1])}</p>
        <details><summary>Trama e dettagli</summary><p>${F.esc(m.plot || 'Trama in arrivo.')}</p>
        <p>${F.esc(m.cast.slice(0,3).join(', '))}</p>
        <a target="_blank" rel="noopener" href="https://www.themoviedb.org/movie/${Number(m.tmdbId)}">TMDB</a>
        ${m.fonteIt ? ` · <a target="_blank" rel="noopener" href="${F.esc(m.fonteIt)}">Data confermata da MYmovies</a>` : ''}</details>
        <div class="uscita-azioni"><button class="btn btn-primary" data-aggiungi="${m.tmdbId}" data-lista="${lista}">+ ${lista === 'cinema' ? 'Al cinema' : 'Sul divano'}</button>
        ${m.trailer ? `<a class="btn btn-ghost" target="_blank" rel="noopener" href="${F.esc(m.trailer)}">Trailer</a>` : ''}
        <button class="btn btn-ghost" data-salta="${m.tmdbId}">Non mi interessa</button></div></div></article>`;
    }).join('') || `<p>${testo[stato]}</p>`;
    altri.hidden = disponibili.length <= limite;
  }

  async function carica() {
    stato = 'caricamento';
    render();
    try {
      const risposta = await fetch('data/uscite.json', { cache: 'no-cache' });
      if (!risposta.ok) throw new Error();
      film = (await risposta.json()).sort((a,b) => affinita(b)[0] - affinita(a)[0] || (a.release || '').localeCompare(b.release || ''));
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
      Store.scarta(id);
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
