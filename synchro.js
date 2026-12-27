// Synchronise les projets avec un dépôt GitHub privé, quand il y a du réseau.
// L'appareil reste la référence : sans clé ou sans internet, l'app marche normalement.
window.Synchro = (() => {
  const API = 'https://api.github.com', REPO = 'boureztom2008-beep/mes-projets-donnees', FILE = 'projets.json';
  const URL_FILE = `${API}/repos/${REPO}/contents/${FILE}`;
  const K = 'mes-projets-cle', LAST = 'mes-projets-synchro';
  const read = k => { try { return localStorage.getItem(k) || '' } catch { return '' } };
  let running = false, again = false, timer = 0, listen = () => {};
  const state = { on: !!read(K), busy: false, error: '', last: +read(LAST) || 0 };
  const say = o => { Object.assign(state, o); listen(state) };

  // Ordre des clés fixe, pour comparer deux versions.
  const flat = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
  const encode = s => { let b = ''; for (const c of new TextEncoder().encode(s)) b += String.fromCharCode(c); return btoa(b) };
  const decode = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));

  async function call(url, key, opt = {}) {
    const stop = new AbortController, t = setTimeout(() => stop.abort(), 20000);
    try {
      return await fetch(url, { ...opt, cache: 'no-store', signal: stop.signal, headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json', ...(opt.body && { 'Content-Type': 'application/json' }) } });
    } catch { throw { code: 'reseau' } } finally { clearTimeout(t) }
  }
  const fail = r => { throw { code: r.status === 401 ? 'cle' : r.status === 404 || r.status === 403 && r.headers.get('x-ratelimit-remaining') !== '0' ? 'droits' : 'github' } };

  async function once(key) {
    const r = await call(URL_FILE, key);
    let sha, far = null;
    if (r.ok) {
      const f = await r.json();
      sha = f.sha;
      let b = f.content;
      if (!b && f.size) { const g = await call(`${API}/repos/${REPO}/git/blobs/${sha}`, key); if (!g.ok) fail(g); b = (await g.json()).content }
      try { far = JSON.parse(decode(b)) } catch { throw { code: 'fichier' } }
      if (far?.app !== 'mes-projets' || !far.data?.projects) throw { code: 'fichier' };
    } else if (r.status === 404) {
      const p = await call(`${API}/repos/${REPO}`, key); // le fichier manque, ou la clé n'a pas accès ?
      if (!p.ok) fail(p);
    } else fail(r);

    if (read(K) !== key) return true; // déconnecté entre-temps
    const mine = await Donnees.merge(far?.data);
    if (far && flat(mine) === flat(far.data)) return true;
    const w = await call(URL_FILE, key, { method: 'PUT', body: JSON.stringify({ message: 'Synchro', sha, content: encode(JSON.stringify({ app: 'mes-projets', v: 1, date: Date.now(), data: mine }, null, 1)) }) });
    if (w.status === 409 || w.status === 422) return false; // un autre appareil vient d'écrire : on recommence
    if (!w.ok) fail(w);
    return true;
  }

  async function now() {
    clearTimeout(timer); timer = 0;
    const key = read(K);
    if (!key) return;
    if (running) { again = true; return }
    running = true; again = false; say({ busy: true });
    try {
      let ok = false;
      for (let i = 0; i < 4 && !(ok = await once(key)); i++) await new Promise(r => setTimeout(r, 300 + Math.random() * 700));
      if (!ok) throw { code: 'github' };
      const t = Date.now();
      try { localStorage.setItem(LAST, t) } catch {}
      say({ busy: false, error: '', last: t });
    } catch (e) { say({ busy: false, error: e?.code || 'github' }) }
    running = false;
    if (again) later(500);
  }
  function later(ms = 2500) { clearTimeout(timer); if (read(K)) timer = setTimeout(now, ms) }

  return {
    state, now, later,
    start(fn) {
      listen = fn; fn(state); now();
      addEventListener('online', now);
      document.addEventListener('visibilitychange', () => { if (!document.hidden || timer) now() });
      setInterval(() => { if (!document.hidden) now() }, 120000);
    },
    async connect(key) {
      try { localStorage.setItem(K, key) } catch { say({ error: 'github' }); return false }
      say({ on: true, error: '' });
      await now();
      if (state.error === 'cle' || state.error === 'droits') { localStorage.removeItem(K); say({ on: false }); return false }
      return true;
    },
    disconnect() { clearTimeout(timer); localStorage.removeItem(K); localStorage.removeItem(LAST); say({ on: false, error: '', last: 0 }) }
  };
})();
