"""Leva os arquivos prontos para resources/example e grava o tamanho e o SHA-256
no manifesto, que o programa e a compilação conferem antes de usar cada um.

python scripts/example-project/manifesto.py <base.qdpx> <com-midia.qdpx>"""
import hashlib, json, shutil, sys, zipfile
from pathlib import Path

PASTA = Path(__file__).resolve().parents[2] / 'resources' / 'example'
base, midia = map(Path, sys.argv[1:3])
p = PASTA / 'manifest.json'
m = json.loads(p.read_text(encoding='utf-8'))
shutil.copyfile(base, PASTA / m['base']['file'])
for item, arquivo in [(m['base'], base), (m['media'], midia)] + [(c, PASTA / c['file']) for c in m['coders']]:
    assert zipfile.ZipFile(arquivo).testzip() is None, arquivo
    item['size'] = arquivo.stat().st_size
    item['sha256'] = hashlib.sha256(arquivo.read_bytes()).hexdigest()
linha = lambda o: '{ ' + ', '.join(f'{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}' for k, v in o.items()) + ' }'
p.write_text('{\n  "base": ' + linha(m['base']) + ',\n  "coders": [\n    ' + ',\n    '.join(map(linha, m['coders'])) + '\n  ],\n  "media": ' + linha(m['media']) + '\n}\n', encoding='utf-8', newline='\n')
print(p.read_text(encoding='utf-8'))
