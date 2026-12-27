#!/usr/bin/env python3
"""手机用的小包：进游戏要等的贴图和小模型，按手机真正用的大小先缩好，打成一个文件，手机只下这一份。

  assets/mobile/surfaces-256.bin   面层颜色贴图 256²（省内存档：手机默认）
  assets/mobile/surfaces-512.bin   面层全套贴图 512²（标准档）
  assets/mobile/props-compact.bin.gz  家具 / 绿植小模型，贴图边长缩到四分之一（省内存档的 propShift 2）
  assets/mobile/manifest.json      每个包里每张图 / 每个模型的偏移量，加上源文件的 SHA-256（tests/mobile-packs.test.js 核对有没有过期）

改了 assets/textures 或 assets/models/props 以后重跑：python3 scripts/mobile/pack.py（要 Pillow）
"""
import gzip, hashlib, io, json, pathlib, struct
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets/mobile'
sha = lambda b: hashlib.sha256(b).hexdigest()

def surfaces(cap, kinds):
    blob, index, src = bytearray(), {}, hashlib.sha256()
    for name in ('assets/textures/manifest.json', 'assets/textures/scans/manifest.json'):
        for a in json.loads((ROOT / name).read_text())['assets']:
            for kind, m in a['maps'].items():
                if kinds and kind not in kinds: continue
                raw = (ROOT / m['path']).read_bytes(); src.update(raw)
                im = Image.open(io.BytesIO(raw)); k = cap / max(im.size)
                if k < 1: im = im.resize([max(1, round(v * k)) for v in im.size], Image.LANCZOS)
                f = io.BytesIO(); im.convert('L' if kind == 'roughness' else 'RGB').save(f, 'JPEG', quality=86 if kind == 'normal' else 82, optimize=True, progressive=False, subsampling=0 if kind == 'normal' else 2)
                b = f.getvalue(); index[f"{a['id']}/{kind}"] = [len(blob), len(b)]; blob += b
    return bytes(blob), index, src.hexdigest()

def shrink_glb(raw, shift):
    """把 GLB 里的 webp 贴图缩小（和 props/library.js 的 prepareTexture 同一条规则：大于 128 的才缩，最小 64），其余字节不动"""
    n = struct.unpack('<I', raw[12:16])[0]; j = json.loads(raw[20:20 + n]); body = raw[20 + n + 8:]
    images = {i['bufferView']: i for i in j.get('images', [])}; out = bytearray()
    for v, view in enumerate(j['bufferViews']):
        ext = view.get('extensions', {}).get('EXT_meshopt_compression'); at = ext if ext else view
        if at.get('buffer', 0) != 0: raise SystemExit('没见过的缓冲布局')
        b = body[at.get('byteOffset', 0):at.get('byteOffset', 0) + at['byteLength']]
        if v in images:
            im = Image.open(io.BytesIO(b))
            if max(im.size) > 128:
                im = im.resize([max(64, s >> shift) for s in im.size], Image.LANCZOS); f = io.BytesIO(); im.save(f, 'WEBP', quality=80, method=6); b = f.getvalue()
        while len(out) % 4: out.append(0)
        at['byteOffset'] = len(out); at['byteLength'] = len(b); out += b
    while len(out) % 4: out.append(0)
    j['buffers'][0]['byteLength'] = len(out)
    t = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode(); t += b' ' * (-len(t) % 4)
    return struct.pack('<III', 0x46546C67, 2, 28 + len(t) + len(out)) + struct.pack('<II', len(t), 0x4E4F534A) + t + struct.pack('<II', len(out), 0x004E4942) + bytes(out)

def props(shift):
    blob, index, src = bytearray(), {}, hashlib.sha256()
    for m in json.loads((ROOT / 'assets/models/props/manifest.json').read_text())['props']:
        rec = []
        for name in (f"{m['id']}.glb", f"{m['id']}.lod1.glb"):
            raw = (ROOT / 'assets/models/props' / name).read_bytes(); src.update(raw)
            b = shrink_glb(raw, shift); rec += [len(blob), len(b)]; blob += b
        index[m['id']] = rec
    return bytes(blob), index, src.hexdigest()

OUT.mkdir(parents=True, exist_ok=True); man = {}
for key, file, (blob, index, src) in (('surfaces256', 'surfaces-256.bin', surfaces(256, {'color'})), ('surfaces512', 'surfaces-512.bin', surfaces(512, None)), ('propsCompact', 'props-compact.bin.gz', props(2))):
    data = gzip.compress(blob, 9, mtime=0) if file.endswith('.gz') else blob
    (OUT / file).write_bytes(data)
    man[key] = {'file': file, 'bytes': len(data), 'rawBytes': len(blob), 'sha256': sha(data), 'source': src, 'index': index}
    print(file, f'{len(data)/1e6:.2f} MB（解开 {len(blob)/1e6:.2f} MB）', len(index))
(OUT / 'manifest.json').write_text(json.dumps(man, separators=(',', ':')) + '\n')
