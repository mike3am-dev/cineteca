/* ══════════════════════════════════════════════════════════
   store.js — catalogo + stato personale (localStorage)

   Il catalogo arriva da data/movies.json (arricchito con TMDB)
   con fallback a data/seed.json (export da Notion).
   Lo stato personale — visto, preferito, voto, note — vive
   solo nel browser ed è la fonte di verità dell'app.
   ══════════════════════════════════════════════════════════ */

const Store = (() => {
  const KEY = 'cineteca:v1';

  let catalog = [];
  let storicoSale = [];
  let spettacoli = new Map();
  let state = { movies: {}, updatedAt: null };
  const listeners = new Set();

  /* ── persistenza ─────────────────────────────────────── */
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) state = { ...state, ...JSON.parse(raw) };
    } catch (err) {
      console.warn('Stato locale illeggibile, riparto da zero.', err);
    }
  }

  function save() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (err) {
      console.warn('Salvataggio fallito (quota o modalità privata).', err);
    }
    listeners.forEach(fn => fn());
  }

  /* ── stato per singolo film ──────────────────────────── */
  const blank = () => ({
    seen: false, fav: false, myRating: 0, note: '',
    rewatch: false,          // visto al cinema, aspetto che esca per rivederlo
    pronto: false,           // ce l'ho a portata di mano: si guarda quando voglio
    rimosso: false,          // tolto dalla libreria: non mi interessa più
    listaScelta: null,       // sposto io dove sta: 'cinema' | 'casa' | null
    addedAt: null, seenAt: null
  });

  /* Valore di partenza del film: quelli dell'archivio nascono già visti.
     Deve valere anche alla prima modifica, altrimenti mettere una stella
     a un film visto lo farebbe tornare "da vedere". */
  function predefinito(id) {
    const m = catalog.find(x => x.id === id);
    return { ...blank(), seen: m?.lista === 'visto', rewatch: Boolean(m?.rivedere) };
  }

  function userState(id) {
    return { ...predefinito(id), ...(state.movies[id] || {}) };
  }

  function patch(id, changes) {
    const next = { ...userState(id), ...changes };
    if (!next.addedAt) next.addedAt = new Date().toISOString();
    // Serve a fondere due dispositivi: a parità di film vince il più recente.
    const precedente = Date.parse(next.updatedAt || next.addedAt) || 0;
    next.updatedAt = new Date(Math.max(new Date().getTime(), precedente + 1)).toISOString();
    state.movies[id] = next;
    save();
    return next;
  }

  /* ── azioni ──────────────────────────────────────────── */
  const toggleSeen = id => {
    const seen = !userState(id).seen;
    return patch(id, { seen, seenAt: seen ? new Date().toISOString() : null });
  };
  const toggleFav = id => patch(id, { fav: !userState(id).fav });
  const togglePronto = id => patch(id, { pronto: !userState(id).pronto });
  const rimuovi      = id => patch(id, { rimosso: true });
  const ripristina   = id => patch(id, { rimosso: false });
  /* Sposta un film fra cinema e divano senza toccare il catalogo. */
  const spostaIn     = (id, lista) => patch(id, { listaScelta: lista });

  /* Segnare "da rivedere" implica averlo visto. */
  const toggleRewatch = id => {
    const u = userState(id);
    return patch(id, { rewatch: !u.rewatch, seen: u.rewatch ? u.seen : true });
  };
  const setRating = (id, myRating) => patch(id, { myRating });
  const setNote   = (id, note)     => patch(id, { note });

  /* ── catalogo ────────────────────────────────────────── */

  /** Rilegge il catalogo da disco/rete senza toccare lo stato personale. */
  let ultimoCatalogo, ultimeSale;
  let offerte = {};
  async function refresh() {
    const nuoveOfferte = fetch('data/offerte.json', { cache:'no-cache' })
      .then(res => res.ok ? res.json() : null).catch(() => null);
    const nuovaProgrammazione = fetch('data/programmazione.json', { cache: 'no-cache' })
      .then(res => res.ok ? res.json() : null)
      .catch(() => null);
    let data = null;
    for (const url of ['data/movies.json', 'data/seed.json']) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) continue;
        data = await res.json();
        break;
      } catch (err) { /* provo la sorgente successiva */ }
    }
    if (!data) throw new Error('Nessun catalogo caricabile (data/movies.json o data/seed.json).');

    // Ignora i timestamp di generazione e conserva il cartellone se la rete manca.
    const datiSale = await nuovaProgrammazione;
    const filmJSON = JSON.stringify(data.movies);
    const saleJSON = datiSale ? JSON.stringify(datiSale) : ultimeSale;
    const prezzi = await nuoveOfferte;
    const prezziCambiati = prezzi && JSON.stringify(prezzi) !== JSON.stringify(offerte);
    if (prezziCambiati) offerte = prezzi;
    const cambiato = !!prezziCambiati || filmJSON !== ultimoCatalogo || saleJSON !== ultimeSale;
    const info = { cambiato, enriched: Boolean(data.enrichedAt), enrichedAt: data.enrichedAt || null, source: data.generatedFrom };
    if (!cambiato) return info;

    catalog = (data.movies || []).map(m => ({
      ...m,
      genres:    m.genres    || [],
      countries: m.countries || [],
      cast:      m.cast      || [],
      releaseDate: m.release ? new Date(`${m.release}T00:00:00`) : null
    }));
    if (datiSale) {
      spettacoli = Programmazione.indicizza(datiSale);
      storicoSale = Programmazione.storia(datiSale);
    }
    ultimoCatalogo = filmJSON;
    ultimeSale = saleJSON;
    return info;
  }

  /* Fino alla v2 il valore di partenza "visto" non veniva applicato
     quando si creava il record: mettere una stella a un film
     dell'archivio lo faceva tornare "da vedere". Qui li recupero. */
  function riparaArchivio() {
    if (state.schema >= 2) return;
    let riparati = 0;
    for (const m of catalog) {
      const r = state.movies[m.id];
      if (m.lista === 'visto' && r && r.seen === false && !r.seenAt) {
        r.seen = true;
        riparati++;
      }
    }
    state.schema = 2;
    if (riparati) console.info(`Ripristinati ${riparati} film dell'archivio tornati per errore fra i "da vedere".`);
    save();
  }

  async function init() {
    load();
    const info = await refresh();
    riparaArchivio();
    return info;
  }

  /* Una scelta Cinema resta salvata anche quando il film passa a Da vedere.
     Se torna in programmazione, torna visibile in Cinema. */
  function conStato(m, oggi) {
    const user = userState(m.id);
    const listaScelta = user.listaScelta || m.lista;
    const statoCinema = Programmazione.stato(m, spettacoli, oggi);
    const lista = !user.seen && listaScelta === 'cinema' && !statoCinema ? 'casa' : listaScelta;
    const avvisoSale = !user.seen && listaScelta === 'cinema' && statoCinema !== 'in-uscita'
      ? Programmazione.avviso(m, storicoSale, oggi) : null;
    return { ...m, lista, listaScelta, statoCinema, avvisoSale, user, offerte: offerte[m.tmdbId] };
  }
  /* ── i film aggiunti da te ───────────────────────────────
     Dal trailer alla libreria con un tocco: il film non sta nel
     catalogo del sito, sta nel tuo stato (e quindi si sincronizza
     come tutto il resto). Ha la stessa forma di un film del catalogo
     perché il resto dell'app non deve accorgersi della differenza. */
  const extra = () => Object.values(state.extra || {}).map(x => ({
    ...x, genres: x.genres || [], countries: x.countries || [], cast: x.cast || [],
    releaseDate: x.release ? new Date(`${x.release}T00:00:00`) : null, extra: true
  }));

  /* lista: 'cinema' | 'casa' | 'visto'. "Visto" è un film che entra
     direttamente fra quelli già guardati — la cineteca virtuale si
     costruisce così, un film alla volta — e per l'app è un film da
     casa con la spunta: dove l'avresti visto non conta più. */
  function aggiungi(film, lista) {
    const id = `tmdb-${film.tmdbId}`;
    const visto = lista === 'visto';
    const dove = visto ? 'casa' : lista;
    state.extra = state.extra || {};
    if (!state.extra[id]) {
      const { perche, motivi, origine, youtube, trailerTipo, trailerLingua, trailerPubblicato, contesto, fonte, categoria, proposto, ...dati } = film;
      state.extra[id] = { ...dati, id, lista: dove, addedAt: new Date().toISOString() };
    }
    // Se l'avevi scartato e ora lo vuoi, il ripensamento vince.
    if (scartato(film.tmdbId)) riabilita(id);
    if (state.movies[id]?.annullato) {
      state.movies[id] = { updatedAt: state.movies[id].updatedAt };
    }
    patch(id, visto
      ? { listaScelta: dove, rimosso: false, annullato: false, seen: true, seenAt: new Date().toISOString() }
      : { listaScelta: dove, rimosso: false, annullato: false });
    return id;
  }
  /* L'"annulla" di un'aggiunta appena fatta: il film aggiunto da te
     sparisce del tutto, come se non fosse mai entrato — così una
     proposta torna proponibile. Per un film del catalogo, che non si
     può cancellare, resta il vecchio "tolto dalla libreria". */
  function disfaAggiunta(id) {
    if ((state.extra || {})[id]) { delete state.extra[id]; patch(id, { annullato: true, rimosso: true }); }
    else rimuovi(id);
  }
  const haFilm = tmdbId => catalog.some(m => m.tmdbId === tmdbId) || Boolean((state.extra || {})[`tmdb-${tmdbId}`]);
  const idDiTmdb = tmdbId => catalog.find(m => m.tmdbId === tmdbId)?.id || ((state.extra || {})[`tmdb-${tmdbId}`] ? `tmdb-${tmdbId}` : null);

  /* ── i film che non ti interessano ───────────────────────
     Un "no" detto a un trailer o a una proposta vale per sempre:
     quel film non torna né fra i trailer né fra le scoperte. È
     stato personale come il resto, quindi viaggia con la sincronia. */
  function scarta(tmdbId, film) {
    const id = `tmdb-${tmdbId}`;
    state.scartati ||= {};
    if (film?.title) {
      state.titoliEsclusi ||= {};
      state.titoliEsclusi[id] = film.title;
    }
    const precedente = Date.parse(state.riammessi?.[id]) || 0;
    state.scartati[id] = new Date(Math.max(new Date().getTime(), precedente + 1)).toISOString();
    save();
  }
  function riabilita(id) {
    state.riammessi ||= {};
    state.riammessi[id] = new Date(Math.max(new Date().getTime(), Date.parse(state.scartati[id]) || 0)).toISOString();
    delete state.scartati[id];
  }
  const riammetti = tmdbId => { if (scartato(tmdbId)) { riabilita(`tmdb-${tmdbId}`); save(); } };
  const scartato  = tmdbId => Boolean((state.scartati || {})[`tmdb-${tmdbId}`]);
  const quantiScartati = () => Object.keys(state.scartati || {}).length;

  /* Compresi quelli tolti: serve solo a poterli ripescare. */
  const tutti = () => {
    const oggi = Programmazione.oggi();
    const presenti = new Set(catalog.map(m => m.id));
    return [...catalog, ...extra().filter(m => !presenti.has(m.id))].map(m => conStato(m, oggi));
  };
  const all = () => tutti().filter(m => !m.user.rimosso);
  const byId = id => tutti().find(m => m.id === id) || null;

  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };

  /* ── ponte verso il cloud ────────────────────────────────
     Il sync non deve conoscere la struttura interna: gli do
     lo stato grezzo e un modo per rimpiazzarlo o fonderlo. */

  const stato = () => JSON.parse(JSON.stringify(state));

  /** Quanti film hai davvero toccato: serve al cloud per non
      sovrascrivere un archivio pieno con uno vuoto. */
  const quantiToccati = () => Object.keys(state.movies || {}).length;

  /** Fonde uno stato remoto con quello locale, film per film:
      a parità di titolo vince la modifica più recente. */
  function fondi(remoto) {
    if (!remoto || !remoto.movies) return false;
    let cambiato = false;

    for (const [id, loro] of Object.entries(remoto.movies)) {
      const mio = state.movies[id];
      if (!mio) { state.movies[id] = loro; cambiato = true; continue; }

      const quandoLoro = Date.parse(loro.updatedAt || loro.addedAt || 0) || 0;
      const quandoMio  = Date.parse(mio.updatedAt  || mio.addedAt  || 0) || 0;
      if (quandoLoro > quandoMio) { state.movies[id] = loro; cambiato = true; }
    }

    // Un annullamento più recente prevale su una vecchia copia del film.
    state.extra ||= {};
    for (const [id, film] of Object.entries(remoto.extra || {})) {
      if (!state.extra[id] && !state.movies[id]?.annullato) { state.extra[id] = film; cambiato = true; }
    }
    for (const id of Object.keys(state.extra)) {
      if (state.movies[id]?.annullato) { delete state.extra[id]; cambiato = true; }
    }
    for (const [id, titolo] of Object.entries(remoto.titoliEsclusi || {})) {
      state.titoliEsclusi ||= {};
      if (!state.titoliEsclusi[id]) { state.titoliEsclusi[id] = titolo; cambiato = true; }
    }
    for (const campo of ['scartati', 'riammessi']) {
      state[campo] ||= {};
      for (const [id, quando] of Object.entries(remoto[campo] || {})) {
        if (quando > (state[campo][id] || '')) { state[campo][id] = quando; cambiato = true; }
      }
    }
    for (const [id, quando] of Object.entries(state.riammessi)) {
      if (state.scartati[id] && quando >= state.scartati[id]) delete state.scartati[id];
    }
    if (remoto.schema > (state.schema || 0)) state.schema = remoto.schema;
    if (cambiato) save();
    return cambiato;
  }

  return { inProgrammazione: m => Programmazione.stato(m, spettacoli) === 'in-sala', init, refresh, all, tutti, byId, userState, aggiungi, disfaAggiunta, haFilm, idDiTmdb,
           scarta, riammetti, scartato, quantiScartati,
           toggleSeen, toggleFav, toggleRewatch, togglePronto, rimuovi, ripristina, spostaIn, setRating, setNote, subscribe,
           stato, fondi, quantiToccati, riparaArchivio };
})();
