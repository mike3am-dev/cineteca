/* ══════════════════════════════════════════════════════════
   cloud.js — accesso e sincronizzazione via Supabase

   Il login è facoltativo: senza, l'app funziona esattamente
   come prima e i dati restano nel browser. Da loggato, voti e
   stato viaggiano nella tua riga di `cineteca_states` e li
   ritrovi su qualsiasi dispositivo.

   Regola di fusione: film per film vince la modifica più
   recente. Così Mac e iPhone si sommano invece di sovrascriversi.
   ══════════════════════════════════════════════════════════ */

const Cloud = (() => {
  const pronto = typeof window.supabase !== 'undefined' && typeof SUPABASE_URL !== 'undefined';
  if (!pronto) {
    document.getElementById('account').textContent = 'Solo su questo dispositivo · sincronizzazione non disponibile';
    console.warn('[cloud] Supabase non disponibile: la cineteca resta solo locale.');
    return { disponibile: false, render: () => {} };
  }

  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  const TABELLA = 'cineteca_states';

  let utente = null;
  let coda = Promise.resolve();
  let fusione = false;
  let timerPush = null;
  let stato = 'scollegato';    // scollegato | collegato | invio | errore

  const guscio = document.getElementById('account');

  // Una richiesta alla volta. Se un altro dispositivo scrive fra la
  // lettura e l'aggiornamento, rileggi prima di riprovare.
  function scarica() {
    const id = utente?.id;
    if (!id) return;
    clearTimeout(timerPush);
    timerPush = null;
    coda = coda.then(async () => {
      if (utente?.id !== id) return;
      segnala('invio');
      for (let tentativo = 0; tentativo < 3; tentativo++) {
        const { data: riga, error } = await sb.from(TABELLA)
          .select('data,updated_at').eq('user_id', id).maybeSingle();
        if (utente?.id !== id) return;
        if (error) throw error;
        const remoto = riga?.data || {};
        fusione = true;
        let cambiato;
        try { cambiato = Store.fondi({ ...remoto, movies: remoto.movies || {} }); }
        finally { fusione = false; }
        if (cambiato) {
          document.dispatchEvent(new Event('cineteca:aggiornato'));
        }
        const locale = Store.stato();
        const uguali = (a, b) => {
          if (a === b) return true;
          if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
          return Object.keys(a).length === Object.keys(b).length &&
            Object.keys(a).every(k => uguali(a[k], b[k]));
        };
        const campi = ['movies', 'extra', 'scartati', 'riammessi', 'titoliEsclusi'];
        if (campi.every(k => uguali(locale[k] || {}, remoto[k] || {}))) return segnala('collegato');
        const data = { ...remoto, ...locale };
        const scrittura = riga
          ? sb.from(TABELLA).update({ data }).eq('user_id', id).eq('updated_at', riga.updated_at)
          : sb.from(TABELLA).insert({ user_id: id, data });
        const esito = await scrittura.select('updated_at').maybeSingle();
        if (utente?.id !== id) return;
        if (esito.error?.code === '23505') continue;
        if (esito.error) throw esito.error;
        if (esito.data) return segnala('collegato');
      }
      throw new Error('Modifiche simultanee. Riprova la sincronizzazione.');
    }).catch(err => {
      if (utente?.id === id) segnala('errore', err.message);
    });
    return coda;
  }

  function programmaInvio() {
    clearTimeout(timerPush);
    timerPush = setTimeout(scarica, 350);
  }

  /* ── accesso ─────────────────────────────────────────── */
  async function entra(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    return error?.message || null;
  }

  async function registra(email, password) {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) return error.message;
    if (!data.session) return 'Ti ho mandato una mail: confermala e poi accedi.';
    return null;
  }

  async function esci() {
    await sb.auth.signOut();
  }

  async function reimposta(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href });
    return error?.message || 'Ti ho mandato una mail per reimpostare la password.';
  }

  /* ── interfaccia ─────────────────────────────────────── */
  const ETICHETTE = {
    scollegato: 'Non sincronizzato',
    collegato:  'Sincronizzato',
    invio:      'Sincronizzo…',
    errore:     'Errore di sincronia'
  };

  let messaggio = '';
  function segnala(nuovo, msg = '') {
    stato = nuovo;
    messaggio = msg;
    render();
  }

  function render() {
    if (!guscio) return;
    const aperto = guscio.querySelector('[data-acc-pannello]:not([hidden])');
    guscio.innerHTML = utente ? dentro() : fuori();
    if (utente && aperto) guscio.querySelector('[data-acc-pannello]').hidden = false;
  }

  const dentro = () => `
    <button class="acc-chip is-${stato}" data-acc="apri" title="${F.esc(utente.email)}">
      <i class="acc-spia"></i>
      <span>${F.esc(ETICHETTE[stato])}</span>
    </button>
    <div class="acc-pannello" hidden data-acc-pannello>
      <p class="acc-titolo">${F.esc(ETICHETTE[stato])}</p>
      <p class="acc-mail">${F.esc(utente.email)}</p>
      ${messaggio ? `<p class="acc-errore">${F.esc(messaggio)}</p>` : ''}
      <p class="acc-nota">Aggiunte, liste e voti si sincronizzano sui dispositivi collegati a questo account.</p>
      <div class="acc-azioni">
        <button class="btn btn-ghost" data-acc="scarica">Sincronizza ora</button>
        <button class="btn btn-ghost" data-acc="esci">Esci</button>
      </div>
    </div>`;

  const fuori = () => `
    <button class="acc-chip is-scollegato" data-acc="apri">
      <i class="acc-spia"></i><span class="acc-nome">Solo locale · Accedi</span>
    </button>
    <div class="acc-pannello" hidden data-acc-pannello>
      <p class="acc-titolo">Sincronizza la libreria</p>
      <p class="acc-nota">Senza accesso le aggiunte e i voti restano solo in questo browser.</p>
      <label class="acc-campo"><span>Email</span><input type="email" data-acc-email autocomplete="email"></label>
      <label class="acc-campo"><span>Password</span><input type="password" data-acc-pw autocomplete="current-password"></label>
      ${messaggio ? `<p class="acc-errore">${F.esc(messaggio)}</p>` : ''}
      <div class="acc-azioni">
        <button class="btn btn-primary" data-acc="entra">Accedi</button>
        <button class="btn btn-ghost" data-acc="registra">Crea account</button>
      </div>
      <button class="acc-link" data-acc="reimposta">Password dimenticata</button>
    </div>`;

  /* ── eventi ──────────────────────────────────────────── */
  document.addEventListener('click', async e => {
    const pannello = guscio?.querySelector('[data-acc-pannello]');
    const b = e.target.closest('[data-acc]');

    if (!b) {
      if (pannello && !e.target.closest('#account')) pannello.hidden = true;
      return;
    }

    const email = () => guscio.querySelector('[data-acc-email]')?.value.trim() || '';
    const pw    = () => guscio.querySelector('[data-acc-pw]')?.value || '';

    switch (b.dataset.acc) {
      case 'apri':
        pannello.hidden = !pannello.hidden;
        break;
      case 'entra': {
        const err = await entra(email(), pw());
        if (err) segnala(stato, err);
        break;
      }
      case 'registra': {
        const err = await registra(email(), pw());
        if (err) segnala(stato, err);
        break;
      }
      case 'reimposta':
        segnala(stato, await reimposta(email()));
        break;
      case 'scarica':
        await scarica();
        break;
      case 'esci':
        await esci();
        break;
    }
  });

  /* Ogni modifica locale parte verso il cloud, con un attimo di respiro
     per non fare una chiamata per ogni stella premuta. */
  Store.subscribe(() => { if (utente && !fusione) programmaInvio(); });

  window.addEventListener('online', scarica);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || timerPush) scarica();
  });
  sb.auth.onAuthStateChange((_evento, sessione) => {
    utente = sessione?.user || null;
    if (utente) { messaggio = ''; programmaInvio(); }
    else { clearTimeout(timerPush); segnala('scollegato'); }
  });

  render();
  return { disponibile: true, render, scarica };
})();
