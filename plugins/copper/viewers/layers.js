// Which board layer a Gerber or drill file is. The label inside the file wins, then the file name.
import whatsThatGerber from 'whats-that-gerber';
export function identify(name, text) {
  const head = text.slice(0, 20000);
  const f = (/(?:%TF\.|TF\.|#@! TF\.)FileFunction,([^*\n%]+)/.exec(head) || [])[1];
  if (f) {
    const p = f.split(',');
    const side =
      /^top$/i.test(p.at(-1)) || p.includes('Top')
        ? 'top'
        : /^bot$/i.test(p.at(-1)) || p.includes('Bot')
          ? 'bottom'
          : 'inner';
    const k = p[0];
    if (k === 'Copper') {
      return { type: 'copper', side };
    }
    if (k === 'Soldermask') {
      return { type: 'soldermask', side };
    }
    if (k === 'Legend') {
      return { type: 'silkscreen', side };
    }
    if (k === 'Paste') {
      return { type: 'solderpaste', side };
    }
    if (k === 'Profile') {
      return { type: 'outline', side: 'all' };
    }
    if (/^(Plated|NonPlated|MixedPlating|Drillmap)$/.test(k)) {
      return k === 'Drillmap' ? { type: null, side: null } : { type: 'drill', side: 'all' };
    }
  }
  if (/^\s*M48/m.test(head) && !/%FS/.test(head)) {
    return { type: 'drill', side: 'all' };
  }
  const n = name.split(/[\\/]/).pop().toLowerCase();
  const side = /bottom|bot(?![a-z])|\bb[._]|b_/.test(n) ? 'bottom' : 'top'; // names used by Fusion, EAGLE and plain exports
  if (/profile|outline|edge|board.?shape|dimension/.test(n)) {
    return { type: 'outline', side: 'all' };
  }
  if (/solder.?mask|\bmask/.test(n)) {
    return { type: 'soldermask', side };
  }
  if (/silk|legend|overlay/.test(n)) {
    return { type: 'silkscreen', side };
  }
  if (/paste|stencil/.test(n)) {
    return { type: 'solderpaste', side };
  }
  if (/copper|signal/.test(n)) {
    return {
      type: 'copper',
      side: /inner|_l(?!1\b)\d+(?=\.)/.test(n) && !/top|bottom/.test(n) ? 'inner' : side,
    };
  }
  const w = whatsThatGerber([n])[n] || {};
  return { type: w.type || null, side: w.side || null };
}
