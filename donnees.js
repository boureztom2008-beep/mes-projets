// Garde les projets dans cet appareil (localStorage). L'envoi vers le dépôt privé se fait dans synchro.js.
// Chaque élément porte `mod`, la date de son dernier changement ; `gone` retient la date des suppressions.
// KEY est la version actuelle, KEY-secours la précédente, KEY-abime une version illisible mise de côté.
window.Donnees = (() => {
  const KEY = 'mes-projets', KINDS = ['projects', 'tasks', 'notes', 'ideas', 'seances', 'exos', 'jours'];
  const FIELDS = {
    projects: { name: 's', desc: 's', status: 's', link: 's', where: 's', created: 'n', touched: 'n', mod: 'n' },
    tasks: { project: 's', text: 's', done: 'b', doneAt: 'n', ord: 'n', created: 'n', mod: 'n' },
    notes: { project: 's', text: 's', at: 'n', mod: 'n' },
    ideas: { project: 's', text: 's', at: 'n', mod: 'n' },
    // La salle : une séance a ses jours ("1,4" = lundi et jeudi), ses exos, et un « jour » par séance faite.
    seances: { name: 's', days: 's', ord: 'n', created: 'n', mod: 'n' },
    exos: { seance: 's', name: 's', kg: 'n', per: 's', reps: 's', ord: 'n', created: 'n', mod: 'n' },
    jours: { seance: 's', day: 's', sets: 'm', mod: 'n' }
  };
  const TYPES = { s: 'string', n: 'number', b: 'boolean' };
  const listeners = {};
  const empty = () => ({ ...Object.fromEntries(KINDS.map(k => [k, {}])), gone: {} });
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
    if (raw === old) return;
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
    return d;
  }
  const edit = fn => change(fn).then(() => { api.onEdit?.() });
  const sets = m => Object.fromEntries(Object.entries(m && typeof m === 'object' ? m : {}).filter(([id, v]) => /^[\w-]{1,64}$/.test(id) && id !== '__proto__' && v && typeof v === 'object')
    .map(([id, v]) => [id, { ...(typeof v.kg === 'number' && { kg: v.kg }), ...(typeof v.reps === 'string' && { reps: v.reps }) }]));
  // Ne garde que les champs connus d'un élément venu d'ailleurs, ou null s'il est inutilisable.
  function clean(k, id, x) {
    if (!/^[\w-]{1,64}$/.test(id) || id === '__proto__' || !x || typeof x !== 'object') return null;
    const y = {};
    for (const [f, t] of Object.entries(FIELDS[k])) if (typeof x[f] === TYPES[t]) y[f] = x[f];
    if (k === 'jours') y.sets = sets(x.sets);
    const need = { projects: ['name'], seances: ['name'], exos: ['name', 'seance'], jours: ['seance', 'day'] }[k] || ['text', 'project'];
    return need.every(f => y[f]) ? y : null;
  }
  addEventListener('storage', e => { if (e.key === KEY) tell(load()) });

  const api = {
    ok() { try { localStorage.setItem(KEY + '-test', '1'); localStorage.removeItem(KEY + '-test'); return true } catch { return false } },
    doc(path) {
      const [k, id] = path.split('/');
      return {
        set: x => edit(d => { d[k][id] = { ...x, mod: Date.now() }; delete d.gone[path] }),
        update: x => edit(d => { if (!d[k][id]) throw { code: 'invalid_argument' }; d[k][id] = { ...d[k][id], ...x, mod: Date.now() } }),
        delete: () => edit(d => { delete d[k][id]; d.gone[path] = Date.now() })
      };
    },
    collection: k => ({ onSnapshot(fn) { listeners[k] = fn; fn(snap(k, load())) } }),

    copy: () => JSON.stringify({ app: KEY, v: 1, date: Date.now(), data: load() }, null, 1),
    // Réunit cet appareil et la version en ligne : pour chaque élément, le changement le plus récent gagne.
    merge: far => change(d => {
      if (!far) return;
      for (const [p, t] of Object.entries(far.gone || {})) if (/^[a-z]+\/[\w-]{1,64}$/.test(p) && KINDS.includes(p.split('/')[0]) && typeof t === 'number') d.gone[p] = Math.max(t, d.gone[p] || 0);
      for (const k of KINDS) {
        for (const [id, x] of Object.entries(far[k] || {})) {
          const y = clean(k, id, x), mine = Object.hasOwn(d[k], id) ? d[k][id] : null;
          if (y && (!mine || (y.mod || 0) > (mine.mod || 0))) d[k][id] = y;
        }
        for (const [id, x] of Object.entries(d[k])) {
          const p = k + '/' + id;
          if (d.gone[p] === undefined) continue;
          if (d.gone[p] >= (x.mod || 0)) delete d[k][id]; else delete d.gone[p];
        }
      }
    }),

    // Ajoute ce qui manque et garde toujours la version la plus récente. Renvoie de quoi annuler, ou null si le fichier n'est pas une copie.
    async restore(text) {
      let c; try { c = JSON.parse(text) } catch { return null }
      if (c?.app !== KEY || !c.data || !c.data.projects || typeof c.data.projects !== 'object') return null;
      const old = [];
      await edit(d => {
        for (const k of KINDS) for (const [id, x] of Object.entries(c.data[k] || {})) {
          const y = clean(k, id, x), p = k + '/' + id;
          if (!y) continue;
          const mine = Object.hasOwn(d[k], id) ? d[k][id] : null;
          if (mine && (y.mod || 0) <= (mine.mod || 0)) continue;
          if (d.gone[p] !== undefined) { y.mod = Date.now(); delete d.gone[p] } // supprimé ici, mais la copie le ramène
          d[k][id] = y; old.push([k, id, mine]);
        }
      });
      return { n: old.length, undo: () => edit(d => { for (const [k, id, mine] of old) if (mine) d[k][id] = { ...mine, mod: Date.now() }; else { delete d[k][id]; d.gone[k + '/' + id] = Date.now() } }) };
    }
  };
  return api;
})();
