(() => {
  const KEY = 'nemu.v1';
  // 1) sandaran penuh localStorage (dimuat turun sebagai fail)
  const all = {}; for (const k of Object.keys(localStorage)) all[k] = localStorage[k];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' }));
  a.download = 'localstorage-backup.json'; a.click();
  // 2) data semasa
  let cur; try { cur = JSON.parse(localStorage[KEY]); } catch {}
  if (!cur || !Array.isArray(cur.tasks)) cur = { version: 2, tasks: [], countdowns: [], settings: { theme: 'auto', language: 'ms', reminderTime: '09:00', alarmMinutes: 15, name: '' } };
  cur.countdowns = cur.countdowns || [];
  const have = new Set(cur.tasks.map(t => t.id)), haveCd = new Set(cur.countdowns.map(c => c.id));
  const report = []; let total = 0;
  for (const k of Object.keys(localStorage)) {
    if (k === KEY || k.startsWith('nemu.sb') || k.includes('supabase')) continue;
    let v; try { v = JSON.parse(localStorage[k]); } catch { continue; }
    const rows = Array.isArray(v) ? v : Array.isArray(v?.tasks) ? v.tasks : Array.isArray(v?.items) ? v.items : [];
    let n = 0;
    for (const r of rows) {
      if (!r || typeof r !== 'object') continue;
      const title = r.title || r.task || r.text || r.name || r.t; if (!title) continue;
      const id = r.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      if (have.has(id)) continue; have.add(id);
      const dueAt = r.dueAt || (typeof r.due === 'string' ? r.due : null) || (typeof r.d === 'number' ? new Date(r.d).toISOString() : null);
      cur.tasks.push({ ...r, id, title: String(title).slice(0, 200), brief: r.brief || r.taskBrief || r.b || null, owner: r.owner || null,
        dueAt, dueDate: r.dueDate || (dueAt ? dueAt.slice(0, 10) : null), repeat: r.repeat || 'Does not repeat', priority: r.priority || 'Medium',
        checklist: Array.isArray(r.checklist) ? r.checklist : [], checklistDone: Array.isArray(r.checklistDone) ? r.checklistDone : [],
        labels: [], warnings: [], status: (r.status === 'done' || r.done) ? 'done' : 'open', createdAt: r.createdAt || new Date().toISOString() });
      n++; total++;
    }
    for (const c of (Array.isArray(v?.countdowns) ? v.countdowns : [])) {
      if (c?.id && c?.title && c?.date && !haveCd.has(c.id)) { haveCd.add(c.id); cur.countdowns.push(c); n++; total++; }
    }
    if (rows.length || n) report.push(`${k}: ${n} diimport`);
  }
  localStorage[KEY] = JSON.stringify(cur);
  console.log(report.length ? report : 'Tiada data lama dijumpai di alamat ini.', '| Jumlah ditambah:', total);
  if (total) setTimeout(() => location.reload(), 800);
})();
