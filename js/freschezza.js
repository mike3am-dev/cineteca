/* La stessa finestra di 168 ore vale sul server e sulla PWA, anche offline. */
globalThis.Freschezza = (() => {
  const settimana = 7 * 86400000;
  function valida(data, ora = Date.now()) {
    if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(data)) return false;
    const t = Date.parse(data);
    return t <= ora && ora - t < settimana;
  }

  function filtra(d, ora = Date.now()) {
    const notizie = (d.notizie || []).filter(n => valida(n.data, ora));
    const perLink = new Map(notizie.map(n => [n.link, n]));
    const linkValidi = links => (links || []).filter(l => perLink.has(l));
    const temi = (d.temi || []).map(t => {
      const link = linkValidi(t.link);
      const testate = new Set(link.map(l => perLink.get(l).fonte)).size;
      return { ...t, link, quante: link.length, testate };
    }).filter(t => t.quante > 0);
    const out = { ...d, notizie, temi,
      apertura: perLink.has(d.apertura) ? d.apertura : notizie[0]?.link ?? null,
      trailer: (d.trailer || []).filter(t => valida(t.trailerPubblicato, ora)),
      segnalazioniPrevendita: (d.segnalazioniPrevendita || []).filter(s => perLink.has(s.link))
    };
    for (const k of ['ultime','radar','libreria','approfondimenti','curiosita','passato','altre']) {
      out[k] = linkValidi(d[k]);
    }
    return out;
  }

  function scadenza(d) {
    const date = [...d.notizie.map(n => n.data), ...d.trailer.map(t => t.trailerPubblicato)];
    return Math.min(...date.map(data => Date.parse(data) + settimana));
  }
  return { valida, filtra, scadenza };
})();
