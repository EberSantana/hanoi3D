# Treino registrado para pesquisa: partida anônima vai para a aba Treino, aparece no
# Desempenho ("Só treino") e na exportação anonimizada; o professor pode desligar o registro.
# Requer o servidor local: node tools/dev_server.mjs 8787
import asyncio, json, sys, pathlib, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import e2e
from e2e import check, results
from e2e_campeonato import nova_pagina, aba, API, BASE, SENHA
from e2e_aula import jogar3, post
from playwright.async_api import async_playwright

def treino_rows(): return [r for r in json.load(urllib.request.urlopen(BASE + '/planilha')).get('Treino', [])[1:] if r and r[0]]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=e2e.CHROME, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 1000, 'height': 760})
        print('\n[A] Treino anônimo é registrado')
        pg, errs = await nova_pagina(ctx, '#treino')
        check('texto do treino avisa do registro anônimo', 'anônima' in (await pg.text_content('#modoTxt') or ''))
        antes = len(treino_rows())
        msg = await jogar3(pg)
        check('mensagem de vitória: registrado de forma anônima', 'anônima' in msg, msg)
        rows = treino_rows()
        check('uma linha nova na aba Treino', len(rows) == antes + 1, len(rows))
        r = rows[-1]
        check('linha: 3 discos, mínimo 7, 7 movimentos, 100%', r[6] == 3 and r[7] == 7 and r[8] == 7 and r[9] == 100, r[:12])
        check('linha anônima (sem aluno)', not r[5])
        print('\n[B] Desempenho e exportação')
        await pg.close(); pg, errs2 = await nova_pagina(ctx, '#professor'); errs += errs2
        await pg.fill('#iSenha', SENHA); await pg.click('#fLogin button[type=submit]')
        await pg.wait_for_selector('#profPanel:not([hidden])')
        await aba(pg, 'desemp')
        await pg.select_option('#dFonte', 'treino')
        await pg.wait_for_function("document.querySelector('#dAlunos').textContent.includes('Anônimo')", timeout=10000)
        check('Desempenho "Só treino" mostra o participante anônimo', True)
        d = post({'acao': 'admin', 'senha': SENHA, 'op': 'pesquisa', 'anonimo': True})
        tr = [l for l in d.get('linhas', []) if l['fonte'] == 'treino']
        check('exportação de pesquisa traz o treino com código P###', d.get('ok') and tr and tr[-1]['participante'].startswith('P') and tr[-1]['eficiencia'] == 100, tr[-1:] )
        async with pg.expect_download() as dl:
            await pg.click('#pBaixar')
        path = await (await dl.value).path()
        csv = open(path, encoding='utf-8-sig').read()
        check('CSV baixado com cabeçalho e linha do treino', csv.startswith('Fonte;Data') and '\ntreino;' in csv.replace('\r\n', '\n'), csv[:120])
        print('\n[C] Professor desliga o registro')
        await aba(pg, 'camp')
        await pg.evaluate("document.querySelector('#cTreino').checked=false")
        await pg.click('#bCfg'); await pg.wait_for_timeout(1200)
        t2, _ = await nova_pagina(ctx, '#treino')
        n0 = len(treino_rows())
        msg = await jogar3(t2)
        check('desligado: nada gravado e mensagem antiga', len(treino_rows()) == n0 and 'anônima' not in msg, msg)
        await aba(pg, 'camp'); await pg.evaluate("document.querySelector('#cTreino').checked=true"); await pg.click('#bCfg'); await pg.wait_for_timeout(800)
        check('sem erros de JS', not errs, errs)
        await b.close()
    ok = sum(1 for r in results if r[1]); print(f'\nRESULTADO: {ok}/{len(results)} verificações passaram'); sys.exit(0 if ok == len(results) else 1)

asyncio.run(main())
