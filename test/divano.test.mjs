import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../js/freschezza.js';

const Divano = vm.runInNewContext(readFileSync(new URL('../js/divano.js', import.meta.url), 'utf8') + '\nDivano', { F: { esc: String } });

test('La rassegna scade dopo 168 ore anche se resta nella cache', () => {
  const adesso = Date.parse('2026-12-12T12:00:00Z');
  const scade = adesso - 7 * 86400000;
  const link = ['oggi', 'ieri'];
  const d = Freschezza.filtra({
    notizie: [scade+1, scade, adesso+1].map((t,i) => ({data:new Date(t).toISOString(),link:link[i] || 'futuro'})).concat([{link:'senza data'}]),
    apertura:'ieri', ultime:link, temi:[{link}], segnalazioniPrevendita:[{link:'ieri'}],
    trailer:[{trailerPubblicato:new Date(scade).toISOString()}]
  }, adesso);
  assert.deepEqual(d.ultime, ['oggi']);
  assert.equal(d.apertura, 'oggi');
  assert.equal(d.temi[0].quante, 1);
  assert.equal(d.notizie.length, 1);
  assert.equal(d.trailer.length + d.segnalazioniPrevendita.length, 0);
  assert.equal(Freschezza.scadenza(d), adesso+1);
  assert.equal(Freschezza.filtra(d, adesso+1).notizie.length, 0);
});

test('Prezzo più basso, offerte senza prezzo e scadenza', () => {
  const ora = Date.now();
  const m = { title:'Film', offerte:{ verifica:new Date(ora).toISOString(), inclusi:['Netflix'], noleggi:{A:null,B:399,C:99} } };
  assert.match(Divano.mostra(m), /prezzo-basso.*0,99.*C/);
  assert.match(Divano.mostra(m), /Incluso · Netflix/);
  assert.equal(Divano.offerte(m, ora + 48*3600000), null);
  m.offerte.noleggi = {A:null};
  assert.doesNotMatch(Divano.mostra(m), /€|prezzo-basso/);
});
