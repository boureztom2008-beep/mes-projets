// Garde les projets dans cet appareil (localStorage). Rien n'est envoyé sur internet.
// KEY est la version actuelle, KEY-secours la précédente, KEY-abime une version illisible mise de côté.
window.Donnees = (() => {
  const KEY = 'mes-projets', KINDS = ['projects', 'tasks', 'notes', 'ideas'];
  const FIELDS = {
    projects: { name: 's', desc: 's', status: 's', link: 's', where: 's', created: 'n', touched: 'n', mod: 'n' },
    tasks: { project: 's', text: 's', done: 'b', doneAt: 'n', ord: 'n', created: 'n', mod: 'n' },
    notes: { project: 's', text: 's', at: 'n', mod: 'n' },
    ideas: { project: 's', text: 's', at: 'n', mod: 'n' }
  };
  const TYPES = { s: 'string', n: 'number', b: 'boolean' };
  const listeners = {};
  const empty = () => Object.fromEntries(KINDS.map(k => [k, {}]));
  const parse = raw => { try { const d = JSON.parse(raw); return d && KINDS.every(k => !d[k] || typeof d[k] === 'object') && d.projects ? { ...empty(), ...d } : null } catch { return null } };

  function load() {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return parse(localStorage.getItem(KEY + '-secours')) || empty();
    const d = parse(raw);
    if (d) return d;
    localStorage.setItem(KEY + '-abime', raw);
    return parse(localStorage.getItem(KEY + '-secours')) || empty();
  }
  function store(d) {
    const old = localStorage.getItem(KEY), raw = JSON.stringify(d);
    localStorage.setItem(KEY, raw);
    if (old && parse(old)) try { localStorage.setItem(KEY + '-secours', old) } catch {}
  }
  const snap = (k, d) => {
    const docs = Object.entries(d[k]).map(([id, x]) => ({ id, data: () => x }));
    return { docs, empty: !docs.length, metadata: { fromCache: false } };
  };
  const tell = d => { for (const k of KINDS) listeners[k]?.(snap(k, d)) };
  // On relit avant chaque écriture : une autre fenêtre a pu changer quelque chose.
  async function change(fn) {
    const d = load();
    fn(d);
    try { store(d) } catch { throw { code: 'quota_exceeded' } }
    tell(d);
  }
  addEventListener('storage', e => { if (e.key === KEY) tell(load()) });

  return {
    ok() { try { localStorage.setItem(KEY + '-test', '1'); localStorage.removeItem(KEY + '-test'); return true } catch { return false } },
    doc(path) {
      const [k, id] = path.split('/');
      return {
        set: x => change(d => { d[k][id] = { ...x, mod: Date.now() } }),
        update: x => change(d => { if (!d[k][id]) throw { code: 'invalid_argument' }; d[k][id] = { ...d[k][id], ...x, mod: Date.now() } }),
        delete: () => change(d => { delete d[k][id] })
      };
    },
    collection: k => ({ onSnapshot(fn) { listeners[k] = fn; fn(snap(k, load())) } }),

    copy: () => JSON.stringify({ app: KEY, v: 1, date: Date.now(), data: load() }, null, 1),
    // Ajoute ce qui manque et garde toujours la version la plus récente. Renvoie de quoi annuler, ou null si le fichier n'est pas une copie.
    async restore(text) {
      let c; try { c = JSON.parse(text) } catch { return null }
      if (c?.app !== KEY || !c.data || typeof c.data.projects !== 'object') return null;
      const before = JSON.stringify(load());
      let n = 0;
      await change(d => {
        for (const k of KINDS) for (const [id, x] of Object.entries(c.data[k] || {})) {
          if (!/^[\w-]{1,64}$/.test(id) || id === '__proto__' || !x || typeof x !== 'object') continue;
          const y = {};
          for (const [f, t] of Object.entries(FIELDS[k])) if (typeof x[f] === TYPES[t]) y[f] = x[f];
          if (k === 'projects' ? !y.name : !y.text || !y.project) continue;
          const mine = Object.hasOwn(d[k], id) ? d[k][id] : null;
          if (!mine || (y.mod || 0) > (mine.mod || 0)) { d[k][id] = y; n++ }
        }
      });
      return { n, undo: () => change(d => Object.assign(d, JSON.parse(before))) };
    }
  };
})();
