if (INFO.pop) {
  vs.setState({});
}
{
  const q = s => document.querySelector(s);
  const store = (mode, fn) =>
    new Promise((ok, no) => {
      const o = indexedDB.open('copper-drop', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('f');
      o.onerror = () => no(o.error);
      o.onsuccess = () => {
        const t = o.result.transaction('f', mode);
        const r = fn(t.objectStore('f'));
        t.oncomplete = () => {
          o.result.close();
          ok(r.result);
        };
        t.onerror = () => no(t.error);
      };
    });

  const send = async list => {
    const f = [...list];
    if (!f.length) {
      return;
    }
    const x = f[0].name.split('.').pop().toLowerCase();
    if (f.length === 1 && INFO.kinds.includes(x)) {
      await store('readwrite', s => s.put(f[0], 'x'));
      return vs.postMessage({ t: 'local', name: f[0].name });
    }
    if (f.reduce((a, x) => a + x.size, 0) > 2e8) {
      return vs.postMessage({ t: 'big' });
    }
    q('#name').textContent = 'Reading ' + f[0].name;
    vs.postMessage({
      t: 'drop',
      type: q('#type').value,
      files: await Promise.all(
        f.map(async x => ({
          name: x.name,
          data: await new Promise((ok, no) => {
            const r = new FileReader();
            r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
            r.onerror = () => no(r.error);
            r.readAsDataURL(x);
          }),
        })),
      ),
    });
  };
  q('#type').onchange = e => {
    q('#folder').hidden = e.target.value !== 'gerber';
    vs.postMessage({ t: 'type', type: e.target.value });
  };
  q('#open').onclick = () => vs.postMessage({ t: 'open', type: q('#type').value });
  q('#folder').onclick = () => vs.postMessage({ t: 'folder' });
  if (INFO.local) {
    addEventListener('load', () =>
      store('readwrite', s => {
        const r = s.get('x');
        r.onsuccess = () => s.delete('x');
        return r;
      }).then(f =>
        dispatchEvent(
          new MessageEvent('message', {
            data: { t: 'file', url: URL.createObjectURL(f), size: f.size },
          }),
        ),
      ),
    );
  }
  let n = 0;
  const b = document.body;
  addEventListener('dragenter', e => {
    e.preventDefault();
    n++;
    b.classList.add('over');
  });
  addEventListener('dragleave', () => {
    if (--n <= 0) {
      n = 0;
      b.classList.remove('over');
    }
  });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => {
    e.preventDefault();
    n = 0;
    b.classList.remove('over');
    send(e.dataTransfer.files).catch(x => vs.postMessage({ t: 'failed', m: String(x) }));
  });
}
