import re, base64, hashlib, os
src = os.path.expanduser('~/workspace/your_files/xia-shuo/xia-shuo.html')
outdir = os.path.expanduser('~/workspace/your_files/xia-shuo')
html = open(src, encoding='utf-8').read()
pat = re.compile(r'data:application/(javascript|octet-stream);base64,([A-Za-z0-9+/=]+)')
items = []
for m in pat.finditer(html):
    data = base64.b64decode(m.group(2))
    items.append((m, data))
print('found', len(items), [(len(d)) for _, d in items])
# classify
def classify(data):
    if data[:4] == b'\x00asm':
        return 'quickjs.wasm'
    text = data[:200000].decode('utf-8', 'ignore')
    if text.startswith('window.__ENGINE_SOURCE__') or '__ENGINE_SOURCE__' in text[:200]:
        return 'engine.js'
    if 'importScripts' in text[:2000]:
        return 'engine-worker.js'
    # tabs vs qjs-host vs quickjs by size/content markers
    if 'QuickJS' in text[:5000] and len(data) < 30000 and 'qjs' not in text[:200].lower():
        pass
    return None
named = {}
for m, data in items:
    name = classify(data)
    if name:
        named[name] = data
# remaining JS: quickjs (~20k), qjs-host (~18k), tabs (~107k)
rest = [d for m, d in items if d not in named.values()]
rest.sort(key=len)
print('rest sizes', [len(d) for d in rest])
# largest = tabs.js
tabs = max(rest, key=len); named['tabs.js'] = tabs; rest.remove(tabs)
# distinguish quickjs vs qjs-host by content
for d in rest:
    t = d.decode('utf-8','ignore')
    if 'wasm' in t.lower() and ('compileStreaming' in t or 'WebAssembly' in t):
        named['quickjs.js'] = d
    else:
        named['qjs-host.js'] = d
print({k: len(v) for k, v in named.items()})
assert len(named) == 6, named.keys()
def h12(data): return hashlib.sha256(data).hexdigest()[:12]
# rewrite worker importScripts to versioned root paths first
worker = named['engine-worker.js'].decode('utf-8')
worker = re.sub(r'importScripts\([^)]*\)',
    f'importScripts("/quickjs.js?v={h12(named["quickjs.js"])}","/engine.js?v={h12(named["engine.js"])}")', worker, count=1)
named['engine-worker.js'] = worker.encode('utf-8')
# replace data URIs in html
def repl(m):
    data = base64.b64decode(m.group(2))
    if data[:4] == b'\x00asm':
        return 'assets/quickjs.wasm'
    for name, d in named.items():
        if name == 'engine-worker.js':
            continue
        if d == data:
            return f'/{name}?v={h12(d)}'
    # worker (rewritten)
    return f'/engine-worker.js?v={h12(named["engine-worker.js"])}'
html2 = pat.sub(repl, html)
assert 'data:application' not in html2
for name, data in named.items():
    open(os.path.join(outdir, name), 'wb').write(data)
open(os.path.join(outdir, 'index-split.html'), 'w', encoding='utf-8').write(html2)
print('index', len(html2.encode('utf-8')), hashlib.md5(html2.encode('utf-8')).hexdigest())
for name in sorted(named):
    print(name, len(named[name]), h12(named[name]))
