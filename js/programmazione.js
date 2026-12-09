/* La programmazione è pubblica. La lista scelta e lo stato Visto restano personali. */
const Programmazione = (() => {
  const sale = [
    'uci-bicocca', 'the-space-vimercate', 'notorious-merlata', 'notorious-sesto'
  ];
  const calendario = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome' });
  const oggi = (adesso = new Date()) => calendario.format(adesso);

  function chiave(titolo) {
    return (titolo || '').normalize('NFD').replace(/\p{M}/gu, '')
      .toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  const dataValida = data => typeof data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(data)
    && new Date(data).toJSON()?.slice(0, 10) === data;

  function indicizza(dati) {
    const finoAl = new Map();
    for (const id of sale) {
      const film = dati?.sale?.[id];
      if (!Array.isArray(film)) continue;
      for (const voce of film) {
        if (typeof voce?.titolo !== 'string' || !dataValida(voce.finoAl)) continue;
        const titolo = chiave(voce.titolo);
        if (titolo && voce.finoAl > (finoAl.get(titolo) || '')) finoAl.set(titolo, voce.finoAl);
      }
    }
    return finoAl;
  }

  function stato(film, indice, giorno = oggi()) {
    if ([film.title, film.originalTitle].some(t => (indice.get(chiave(t)) || '') >= giorno)) return 'in-sala';
    if (dataValida(film.release) && film.release > giorno) return 'in-uscita';
    return null;
  }

  return { oggi, indicizza, stato };
})();
