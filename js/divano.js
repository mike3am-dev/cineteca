/* Offerte italiane. I prezzi sono in centesimi e riguardano solo il noleggio. */
const Divano = (() => {
  const euro = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
  const nomi = { 'Disney Plus':'Disney+', 'Amazon Prime Video':'Prime Video',
    'Amazon Prime Video with Ads':'Prime Video', 'Paramount Plus':'Paramount+', 'Now TV':'NOW' };
  const nome = n => nomi[n] || n;
  const elenco = v => [...new Set(v.map(nome))];
  const prezzo = cent => euro.format(cent / 100);
  function offerte(m, ora = Date.now()) {
    const o = m.offerte;
    const eta = ora - Date.parse(o?.verifica);
    if (!o || !(eta >= 0 && eta < 48 * 3600000)) return null;
    const noleggi = Object.entries(o.noleggi || {}).filter(([,p]) => p === null || (Number.isInteger(p) && p > 0))
      .sort((a,b) => (a[1] ?? Infinity) - (b[1] ?? Infinity));
    const inclusi = elenco(o.inclusi || []);
    const gratis = elenco(o.gratis || []);
    return { inclusi, gratis, noleggi, minimo:noleggi[0]?.[1] ?? null };
  }

  function mostra(m, esteso = false) {
    const o = offerte(m);
    const cerca = 'https://www.justwatch.com/it/cerca?q=' + encodeURIComponent(m.title);
    const link = /^https:\/\/(www\.justwatch\.com\/it\/film\/|www\.themoviedb\.org\/movie\/)/.test(m.offerte?.url) ? m.offerte.url : cerca;
    const righe = [];
    if (o) {
      if (o.gratis.length) righe.push('Gratis · ' + o.gratis.join(', '));
      if (o.inclusi.length) {
        const visibili = esteso ? o.inclusi : o.inclusi.slice(0, 2);
        righe.push('Incluso · ' + visibili.join(', ') + (visibili.length < o.inclusi.length ? ' +' + (o.inclusi.length - visibili.length) : ''));
      }
      if (esteso) {
        for (const [servizio, cent] of o.noleggi) righe.push('Noleggio · ' + nome(servizio) + (cent ? ' · ' + prezzo(cent) : ''));
      } else if (o.noleggi.length) {
        righe.push('Noleggio ' + (o.minimo ? 'da ' + prezzo(o.minimo) : '') + ' · ' + nome(o.noleggi[0][0]));
      }
    }
    const basso = o?.minimo != null && o.minimo <= 99;
    const testo = righe.map(r => `<span class="${basso && r.startsWith('Noleggio') && r.includes(prezzo(o.minimo)) ? 'prezzo-basso' : ''}">${F.esc(r)}</span>`).join('');
    const fonte = link.includes('themoviedb.org') ? 'TMDB · JustWatch' : 'JustWatch';
    const vai = `<a href="${F.esc(link)}" target="_blank" rel="noopener">${righe.length ? fonte : 'Cerca su ' + fonte} ↗</a>`;
    if (!esteso) return `<div class="disponibile">${testo || vai}</div>`;
    const verifica = o ? ' · Verifica del ' + F.dataBreve(new Date(m.offerte.verifica)) : '';
    return `<section class="d-section"><h4>Dove vederlo in Italia</h4>
      <div class="disponibile">${testo || 'Disponibilità da verificare.'}</div>
      <p class="fonte-offerte">${vai}${verifica}. Prezzi e piani possono cambiare.</p></section>`;
  }
  return { offerte, mostra };
})();
