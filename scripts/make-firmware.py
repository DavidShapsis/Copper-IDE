"""Builds resources/firmware.json. Usage: python3 scripts/make-firmware.py <micropython checkout> <thonny data folder>
MicroPython boards come from its own board.json files. Maker builds and CircuitPython come from the lists Thonny (MIT) publishes."""
import json, pathlib, sys
mp, th = map(pathlib.Path, sys.argv[1:3]); out = {'micropython': [], 'maker': [], 'circuitpython': []}
for port in ('rp2', 'esp32', 'samd'):
    for f in sorted((mp / 'ports' / port / 'boards').glob('*/board.json')):
        d = json.loads(f.read_text()); b = {'id': f.parent.name, 'vendor': d['vendor'], 'name': d['product'], 'mcu': d['mcu'], 'port': port}
        if d.get('variants'): b['variants'] = d['variants']
        if port == 'esp32': b['offset'] = d['deploy_options']['flash_offset']
        out['micropython'].append(b)
for key, name in (('maker', 'micropython-variants-uf2'), ('circuitpython', 'circuitpython-variants-uf2')):
    for x in json.loads((th / f'{name}.json').read_text()):
        if key == 'maker' and x['info_url'].startswith('https://micropython.org/'): continue
        dl = [{'version': v['version'], 'url': v['url']} for v in x['downloads'] if v['url'].startswith('https://') and v['url'].endswith('.uf2')][:4]
        if x['family'] in ('rp2', 'samd21', 'samd51', 'esp32s2', 'esp32s3', 'nrf52') and dl: out[key].append({'vendor': x['vendor'], 'name': x['model'], 'mcu': x['family'], 'info': x['info_url'], 'files': dl})
pathlib.Path(__file__).parent.joinpath('../plugins/copper/resources/firmware.json').write_text(json.dumps(out, separators=(',', ':')))
print({k: len(v) for k, v in out.items()})
