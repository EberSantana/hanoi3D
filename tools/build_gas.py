"""Gera apps-script/Code.gs injetando o MESMO motor do index.html (regras e pontuação idênticas)."""
import pathlib
root = pathlib.Path(__file__).resolve().parent.parent
html = (root / 'index.html').read_text(encoding='utf-8')
engine = html.split('/*ENGINE*/')[1].split('/*/ENGINE*/')[0].strip()
tpl = (root / 'apps-script' / 'Code.template.gs').read_text(encoding='utf-8')
out = tpl.replace('/*ENGINE*/', '/* ---- motor do jogo (copiado de index.html) ---- */\n' + engine)
(root / 'apps-script' / 'Code.gs').write_text(out, encoding='utf-8')
print('apps-script/Code.gs gerado,', len(out), 'bytes')
