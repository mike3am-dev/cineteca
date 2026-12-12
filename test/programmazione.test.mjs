import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const [programmazioneJS, storeJS] = await Promise.all(
  ['programmazione', 'store'].map(nome =>
    readFile(new URL(`../js/${nome}.js`, import.meta.url), 'utf8'))
);

function browser({ movies = [], sale = {}, stato = { schema: 2, movies: {} } } = {}) {
  let oggi = '2026-12-09T12:00:00Z';
  let datiSale = { sale };
  let salvataggi = 0;
  const contesto = vm.createContext({
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [oggi])); }
    },
    fetch: async url => {
      if (url.startsWith('data/programmazione.json') && !datiSale) throw new Error('Offline');
      return { ok: true, json: async () => url.startsWith('data/programmazione.json') ? datiSale : { movies } };
    },
    localStorage: {
      getItem: () => JSON.stringify(stato),
      setItem: () => { salvataggi++; }
    }
  });
  const { Programmazione, Store } = vm.runInContext(
    `${programmazioneJS}\n${storeJS}\n({ Programmazione, Store });`, contesto
  );
  return {
    Programmazione, Store,
    salvataggi: () => salvataggi,
    cambiaOra: data => { oggi = data; },
    cambiaDati: dati => { datiSale = dati; }
  };
}

test('Cinema dipende dalle sale monitorate e dalle date future, anche oltre i 70 giorni', () => {
  const { Programmazione } = browser();
  const indice = Programmazione.indicizza({ sale: {
    'uci-bicocca': [{ titolo: 'Città di notte', finoAl: '2026-12-09' }],
    'the-space-vimercate': [{ titolo: 'The Sequel', finoAl: '2026-12-11' }],
    'notorious-merlata': [{ titolo: 'Evento', finoAl: '2026-12-08' }],
    'notorious-sesto': [{ titolo: 'Ritorno', finoAl: '2026-12-09' }],
    altrove: [{ titolo: 'Altrove', finoAl: '2026-12-10' }]
  } });
  assert.equal(Programmazione.stato({ title: 'CITTA: di notte', release: '2026-01-01' }, indice), 'in-sala');
  assert.equal(Programmazione.stato({ title: 'Il seguito', originalTitle: 'The Sequel' }, indice), 'in-sala');
  assert.equal(Programmazione.stato({ title: 'Ritorno' }, indice), 'in-sala');
  assert.equal(Programmazione.stato({ title: 'Evento', release: '2026-12-07' }, indice), null);
  assert.equal(Programmazione.stato({ title: 'Altrove', release: '2026-12-09' }, indice), null);
  assert.equal(Programmazione.stato({ title: 'In arrivo', release: '2026-12-10' }, indice), 'in-uscita');
  assert.equal(Programmazione.stato({ title: 'Senza data' }, indice), null);
});

test('Il passaggio a Da vedere è automatico e non altera i record sincronizzati', async () => {
  const personale = { seen: false, fav: true, myRating: 4, note: 'nota', listaScelta: 'cinema', updatedAt: '2026-12-08' };
  const b = browser({
    movies: [
      { id: 'm', title: 'Film', lista: 'cinema', release: '2026-12-05' },
      { id: 'v', title: 'Già visto', lista: 'cinema', release: '2026-12-01' },
      { id: 'r', title: 'Rimosso', lista: 'cinema', release: '2026-12-01' }
    ],
    sale: { 'uci-bicocca': [{ titolo: 'Film', finoAl: '2026-12-09' }, { titolo: 'Extra', finoAl: '2026-12-09' }] },
    stato: { schema: 2, movies: { m: personale, v: { seen: true }, r: { rimosso: true } },
      extra: { 'tmdb-1': { id: 'tmdb-1', title: 'Extra', lista: 'cinema' } } }
  });
  const { Store } = b;
  await Store.init();
  const prima = JSON.stringify(Store.stato());
  assert.equal(Store.byId('m').lista, 'cinema');
  assert.equal(Store.byId('tmdb-1').lista, 'cinema');
  assert.equal(Store.all().some(film => film.id === 'r'), false);

  b.cambiaDati(null);
  await Store.refresh();
  assert.equal(Store.byId('m').lista, 'cinema');
  b.cambiaOra('2026-12-09T23:00:00Z');
  assert.equal(Store.byId('m').lista, 'casa');
  assert.equal(Store.byId('tmdb-1').lista, 'casa');
  assert.equal(Store.byId('v').user.seen, true);
  assert.equal(Store.byId('v').lista, 'cinema');
  assert.equal(JSON.stringify(Store.stato()), prima);
  assert.equal(b.salvataggi(), 0);

  b.cambiaDati({ sale: { 'notorious-sesto': [{ titolo: 'Film', finoAl: '2026-12-11' }] } });
  await Store.refresh();
  assert.equal(Store.byId('m').lista, 'cinema');
  Store.fondi({ movies: { m: { ...personale, listaScelta: 'casa', updatedAt: '2026-12-10' } } });
  assert.equal(Store.byId('m').lista, 'casa');
  assert.equal(Store.byId('m').user.note, 'nota');
  Store.toggleSeen('m');
  assert.equal(Store.byId('m').user.seen, true);
});

test('Ultima occasione solo con un calo osservato; uscita solo con cartellone aggiornato', () => {
  const { Programmazione: p } = browser();
  const film = { title: 'Film' };
  const serie = p.storia({ storico: {
    '2026-12-08': { Film: 3 }, '2026-12-09': { Film: 1 }
  } });
  assert.equal(p.avviso(film, serie, '2026-12-09').tipo, 'ultima');
  assert.equal(p.avviso(film, serie, '2026-12-10'), null);
  const fuori = p.storia({ storico: { '2026-12-09': { Film: 1 }, '2026-12-10': {} } });
  assert.equal(p.avviso(film, fuori, '2026-12-10').data, '2026-12-09');
  assert.equal(p.avviso({ title: 'Altro' }, fuori, '2026-12-10'), null);
});

test('Una ripresa senza novità non richiede un ridisegno, anche offline nelle sale', async () => {
  const movies = [{ id: '1', title: 'Evento', lista: 'cinema' }];
  const { Store, cambiaDati, salvataggi } = browser({ movies });
  await Store.init();
  const prima = salvataggi();
  assert.equal((await Store.refresh()).cambiato, false);
  cambiaDati({ sale: { 'uci-bicocca': [{ titolo: 'Evento', finoAl: '2026-12-11' }] } });
  assert.equal((await Store.refresh()).cambiato, true);
  cambiaDati(null);
  assert.equal((await Store.refresh()).cambiato, false);
  assert.equal(Store.inProgrammazione(movies[0]), true);
  movies[0].title = 'Nuovo titolo';
  assert.equal((await Store.refresh()).cambiato, true);
  assert.equal((await Store.refresh()).cambiato, false);
  assert.equal(salvataggi(), prima);
});
