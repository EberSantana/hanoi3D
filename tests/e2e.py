# Testes de ponta a ponta (navegador real, WebGL por software).
# Uso: python3 tests/e2e.py  [THREE_JS=/caminho/three.min.js] [CHROME=/usr/bin/google-chrome]
import asyncio, json, os, sys, random, pathlib
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = (ROOT / 'index.html').as_uri() + '?teste'
THREE = os.environ.get('THREE_JS', '/tmp/t3/package/build/three.min.js')
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
OUT = pathlib.Path(os.environ.get('OUT', '/tmp/e2e')); OUT.mkdir(exist_ok=True)

results = []
def check(name, cond, info=''):
    results.append((name, bool(cond), info))
    print(('  OK   ' if cond else '  FALHA ') + name + (f'  [{info}]' if info and not cond else ''))

CONSISTENT = """() => { const h=window.__H3D, S=h.S, E=h.Engine;
 const g=h.geo, pos=h.discY(); const errs=[];
 // pilhas ordenadas e com todos os discos
 const all=S.pegs.flat().sort((a,b)=>a-b); if(all.join()!==Array.from({length:S.n},(_,i)=>i+1).join()) errs.push('discos faltando/duplicados');
 S.pegs.forEach(s=>{for(let i=1;i<s.length;i++) if(s[i-1]<s[i]) errs.push('pilha fora de ordem')});
 // replay do log reproduz exatamente o estado
 const r=E.replay(S.n,S.log.join(',')); if(!r.ok) errs.push('replay falhou: '+r.erro);
 const p=E.init(S.n); S.log.forEach(t=>{const m=t.replace('u','');E.apply(p,+m[0],+m[1])});
 if(JSON.stringify(p)!==JSON.stringify(S.pegs)) errs.push('log != estado');
 if(r.mov!==S.moves) errs.push('contagem de movimentos '+r.mov+' != '+S.moves);
 if(r.und!==S.und) errs.push('contagem desfazer '+r.und+' != '+S.und);
 // posição 3D de cada disco corresponde ao pino/altura do modelo (sem animação em curso)
 if(S.busy===0 && S.sel<0) S.pegs.forEach((s,pi)=>s.forEach((k,i)=>{const d=pos.find(x=>x.k===k);
   if(Math.abs(d.x-g.PX[pi])>0.01||Math.abs(d.y-(g.baseTop+i*g.H))>0.01) errs.push('disco '+k+' fora do lugar 3D')}));
 return errs; }"""

async def settle(pg):
    await pg.wait_for_function('() => window.__H3D.S.busy===0&&window.__H3D.q()===0', timeout=30000)
    await pg.wait_for_timeout(40)

async def fresh(ctx, viewport=None):
    pg = await ctx.new_page()
    if viewport: await pg.set_viewport_size(viewport)
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: m.type == 'error' and 'Failed to load resource' not in m.text and errs.append(m.text))
    await pg.route('**/three.min.js', lambda r: r.fulfill(path=THREE, content_type='application/javascript'))
    await pg.route('https://fonts.**', lambda r: r.abort())
    await pg.goto(URL)
    await pg.wait_for_function('() => !!window.__H3D')
    await pg.evaluate("localStorage.clear()")
    await pg.reload(); await pg.wait_for_function('() => !!window.__H3D')
    await pg.wait_for_timeout(900)
    await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
    await pg.evaluate("window.__H3D.speed(60)")
    return pg, errs

async def press(pg, k):
    await pg.keyboard.press(k)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        ctx = await b.new_context(viewport={'width': 960, 'height': 700})

        print('\n[1] Carregamento')
        pg, errs = await fresh(ctx)
        check('3D inicializado (WebGL)', await pg.evaluate("window.__H3D.discY().length===3"))
        check('fase inicial 3 discos no pino A', await pg.evaluate("JSON.stringify(window.__H3D.S.pegs)==='[[3,2,1],[],[]]'"))
        check('cronômetro parado antes do 1º movimento', await pg.evaluate("!window.__H3D.S.running"))
        check('Desfazer desabilitado sem histórico', await pg.is_disabled('#bUndo'))
        check('estado consistente', not await pg.evaluate(CONSISTENT))
        dup = await pg.evaluate("(()=>{const c={};document.querySelectorAll('[id]').forEach(e=>c[e.id]=(c[e.id]||0)+1);return Object.keys(c).filter(k=>c[k]>1)})()")
        check('nenhum id duplicado no HTML', not dup, dup)

        print('\n[2] Resolver todas as fases (3 a 8 discos) jogando pelo teclado como um aluno')
        for n in [3, 4, 5, 6, 7, 8]:
            await pg.evaluate(f"window.__H3D.setFase({n})"); await settle(pg)
            keys = await pg.evaluate("""() => { const E=window.__H3D.Engine,S=window.__H3D.S, p=E.init(S.n), out=[];
                for(let m;(m=E.next(p,S.n));){E.apply(p,m[0],m[1]);out.push([m[0]+1,m[1]+1])} return out }""")
            bad = []
            for i, (a, c) in enumerate(keys):
                await press(pg, str(a)); await press(pg, str(c))
                if n <= 4 or i % 37 == 0:
                    await settle(pg); e = await pg.evaluate(CONSISTENT)
                    if e: bad.append((i, e))
            await settle(pg)
            st = await pg.evaluate("(()=>{const S=window.__H3D.S;return{done:S.done,moves:S.moves,t:S.tAcc,err:S.err,dic:S.dic,und:S.und}})()")
            check(f'{n} discos: resolvido em {2**n-1} movimentos (mínimo)', st['done'] and st['moves'] == 2**n-1, st)
            check(f'{n} discos: sem inconsistências durante o jogo', not bad, bad[:2])
            await pg.wait_for_selector('#dWin[open]', timeout=5000)
            txt = (await pg.text_content('#wPts')).strip()
            if txt.endswith(' s'):
                mm, _, ss = txt[:-2].rpartition(' min ')
                ui = (int(mm) * 60 if mm else 0) + float(ss.replace('.', '').replace(',', '.'))
                exp = await pg.evaluate(f"window.__H3D.Engine.tempoFinal({n},{st['moves']},+window.__H3D.S.tAcc.toFixed(1),0,0,0)")
                check(f'{n} discos: tempo final exibido = fórmula ({exp} s)', abs(ui - exp) < 0.051, txt)
            else:
                ui = int(txt.replace('.', '').replace(' pts', ''))
                exp = await pg.evaluate(f"window.__H3D.Engine.pts({n},{st['moves']},+window.__H3D.S.tAcc.toFixed(1),0,0,0)")
                check(f'{n} discos: pontuação exibida = fórmula ({exp})', ui == exp, txt)
            check(f'{n} discos: recorde salvo', await pg.evaluate(f"!!window.__H3D.BEST()[{n}]"))
            nxt = await pg.evaluate("document.activeElement?.id")
            check(f'{n} discos: foco no botão do diálogo de vitória', nxt in ('bWinNext', 'bWinAgain'), nxt)
            await pg.evaluate("document.querySelector('#dWin').close()")
            await press(pg, '1'); await pg.wait_for_timeout(50)
            check(f'{n} discos: clique após vitória não altera nada', await pg.evaluate(f"window.__H3D.S.moves==={2**n-1}"))
        await pg.screenshot(path=str(OUT / 'vitoria8.png'))

        print('\n[3] Regras e erros')
        await pg.evaluate("window.__H3D.setFase(3)"); await settle(pg)
        await press(pg, '1'); await press(pg, '2'); await settle(pg)   # disco 1 -> B
        await press(pg, '1'); await press(pg, '2'); await settle(pg)   # disco 2 sobre 1: inválido
        s = await pg.evaluate("(()=>{const S=window.__H3D.S;return{p:S.pegs,err:S.err,m:S.moves,sel:S.sel}})()")
        check('movimento inválido recusado e contado como erro', s['p'] == [[3, 2], [1], []] and s['err'] == 1 and s['m'] == 1 and s['sel'] == -1, s)
        check('estado consistente após erro', not await pg.evaluate(CONSISTENT))
        await press(pg, '3'); await pg.wait_for_timeout(50)
        check('selecionar pino vazio não seleciona', await pg.evaluate("window.__H3D.S.sel===-1"))
        await press(pg, '1'); await press(pg, 'Escape'); await settle(pg)
        check('Esc cancela a seleção', await pg.evaluate("window.__H3D.S.sel===-1&&window.__H3D.S.moves===1"))
        await press(pg, '1'); await press(pg, '1'); await settle(pg)
        check('clicar no mesmo pino cancela a seleção', await pg.evaluate("window.__H3D.S.sel===-1&&window.__H3D.S.moves===1"))
        check('estado consistente (3D no lugar)', not await pg.evaluate(CONSISTENT))

        print('\n[4] Desfazer')
        await press(pg, 'z'); await settle(pg)
        s = await pg.evaluate("(()=>{const S=window.__H3D.S;return{p:S.pegs,und:S.und,m:S.moves}})()")
        check('desfazer volta o disco ao pino de origem', s['p'] == [[3, 2, 1], [], []] and s['und'] == 1 and s['m'] == 2, s)
        check('Desfazer desabilita quando não há mais histórico', await pg.is_disabled('#bUndo'))
        await press(pg, 'z'); await pg.wait_for_timeout(60)
        check('desfazer sem histórico não faz nada', await pg.evaluate("window.__H3D.S.moves===2"))
        check('estado consistente após desfazer', not await pg.evaluate(CONSISTENT))

        print('\n[5] Dica')
        await press(pg, 'h'); await settle(pg)
        s = await pg.evaluate("(()=>{const S=window.__H3D.S;return{dic:S.dic,b:document.querySelector('#banner').textContent}})()")
        check('dica contada e exibida (A → C para 3 discos)', s['dic'] == 1 and 'A para C' in s['b'], s)

        print('\n[6] Entrada rápida durante animação (cliques enfileirados)')
        await pg.evaluate("window.__H3D.speed(1)")
        await pg.evaluate("window.__H3D.newRound(false)")
        for k in ['1', '3', '1', '2']: await press(pg, k)          # sem esperar animação
        await settle(pg); await pg.wait_for_timeout(200); await settle(pg)
        s = await pg.evaluate("window.__H3D.S.pegs")
        check('2 jogadas digitadas rapidamente foram executadas na ordem', s == [[3], [2], [1]], s)
        check('estado consistente após entrada rápida', not await pg.evaluate(CONSISTENT))
        await pg.evaluate("window.__H3D.speed(60)")

        print('\n[6b] Dois erros seguidos: a tremida de um disco não deixa outro fora do pino')
        await pg.evaluate("window.__H3D.speed(4)")
        await pg.evaluate("""async()=>{const h=window.__H3D,w=ms=>new Promise(r=>setTimeout(r,ms)),c=p=>h.click(p);
         h.setFase(3);await w(300);c(0);c(2);await w(400);c(0);c(1);await w(400);
         c(0);c(1);await w(140);c(1);c(2);await w(900)}""")
        await settle(pg)
        e = await pg.evaluate(CONSISTENT)
        check('discos voltam ao eixo do pino após dois erros em sequência', not e, e)
        await pg.evaluate("window.__H3D.speed(60)")

        print('\n[7] Fuzz: 1.500 ações aleatórias (teclas, botões, desfazer, dica, Esc) em todas as fases')
        rnd = random.Random(7); fails = []
        for n in [3, 4, 5, 6, 7, 8]:
            await pg.evaluate(f"window.__H3D.setFase({n})"); await settle(pg)
            for i in range(250):
                act = rnd.choice(['1', '2', '3', '1', '2', '3', 'a', 'b', 'c', 'z', 'Escape', 'btn', 'btn', 'h'])
                if act == 'btn': await pg.click(f'#pegbtns button[data-p="{rnd.randint(0,2)}"]')
                elif act == 'h':
                    if rnd.random() < .3: await press(pg, 'h')
                else: await press(pg, act)
                if i % 25 == 0:
                    await settle(pg); e = await pg.evaluate(CONSISTENT)
                    if e: fails.append((n, i, e))
                if await pg.evaluate("window.__H3D.S.done"):
                    await pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close());window.__H3D.newRound(false)")
            await settle(pg); e = await pg.evaluate(CONSISTENT)
            if e: fails.append((n, 'fim', e))
        check('nenhuma inconsistência em 1.500 ações aleatórias', not fails, fails[:3])

        print('\n[8] Reiniciar e trocar de fase pedem confirmação')
        await pg.evaluate("window.__H3D.setFase(4)"); await settle(pg)
        await press(pg, '1'); await press(pg, '2'); await settle(pg)
        await press(pg, 'r'); await pg.wait_for_selector('#dConf[open]')
        await pg.click('#cNo'); await pg.wait_for_timeout(50)
        check('cancelar reinício mantém a partida', await pg.evaluate("window.__H3D.S.moves===1"))
        await press(pg, 'r'); await pg.wait_for_selector('#dConf[open]'); await pg.click('#cYes'); await settle(pg)
        check('confirmar reinício zera e conta 1 reinício', await pg.evaluate("window.__H3D.S.moves===0&&window.__H3D.S.rein===1"))
        await press(pg, '1'); await press(pg, '2'); await settle(pg)
        await pg.click('.ph[data-n="6"]'); await pg.wait_for_selector('#dConf[open]'); await pg.click('#cNo')
        check('cancelar troca de fase mantém a fase', await pg.evaluate("window.__H3D.S.n===4&&window.__H3D.S.moves===1"))
        await pg.click('.ph[data-n="6"]'); await pg.wait_for_selector('#dConf[open]'); await pg.click('#cYes'); await settle(pg)
        check('confirmar troca de fase carrega 6 discos', await pg.evaluate("window.__H3D.S.n===6&&window.__H3D.discY().length===6"))
        await pg.click('.ph[data-n="5"]'); await pg.wait_for_timeout(100)
        check('sem movimentos, troca de fase não pede confirmação', await pg.evaluate("window.__H3D.S.n===5&&!document.querySelector('#dConf').open"))

        print('\n[9] Demonstração')
        await pg.evaluate("window.__H3D.setFase(4)"); await settle(pg)
        before = await pg.evaluate("JSON.stringify(window.__H3D.BEST())")
        await pg.click('#bDemo')
        await pg.wait_for_function("window.__H3D.S.done===true", timeout=30000)
        s = await pg.evaluate("(()=>{const S=window.__H3D.S;return{m:S.moves,demo:S.demo,win:!!document.querySelector('#dWin').open}})()")
        check('demonstração resolve 4 discos em 15 movimentos', s['m'] == 15 and not s['demo'], s)
        check('demonstração não abre vitória nem pontua', not s['win'] and await pg.evaluate("JSON.stringify(window.__H3D.BEST())") == before)
        await pg.click('#bReset'); await settle(pg)
        check('após demo, Reiniciar libera o jogo', await pg.evaluate("window.__H3D.S.moves===0&&!window.__H3D.S.done"))

        print('\n[10] Cronômetro')
        await pg.wait_for_timeout(600)
        check('cronômetro não roda antes do 1º movimento', await pg.evaluate("!window.__H3D.S.running") and (await pg.text_content('#hTempo')) == '00:00.0')
        await press(pg, '1'); await press(pg, '2'); await settle(pg); await pg.wait_for_timeout(500)
        check('cronômetro inicia no 1º movimento', await pg.evaluate("window.__H3D.S.running") and (await pg.text_content('#hTempo')) != '00:00.0')

        print('\n[11] Clique direto nos pinos da cena 3D')
        await pg.evaluate("window.__H3D.setFase(3)"); await settle(pg)
        box = await pg.locator('#stage canvas').bounding_box()
        pos = await pg.evaluate("""(()=>{const c=document.querySelector('#stage canvas');return null})()""")
        # pinos ficam em ~23%, 50% e 77% da largura, na altura da base
        y = box['y'] + box['height'] * 0.55
        await pg.mouse.click(box['x'] + box['width'] * 0.23, y); await settle(pg)
        await pg.mouse.click(box['x'] + box['width'] * 0.77, y); await settle(pg)
        check('clique 3D em A e depois C move o disco', await pg.evaluate("JSON.stringify(window.__H3D.S.pegs)==='[[3,2],[],[1]]'"), await pg.evaluate("window.__H3D.S.pegs"))
        await pg.mouse.move(box['x'] + 300, box['y'] + 200); await pg.mouse.down(); await pg.mouse.move(box['x'] + 420, box['y'] + 230, steps=6); await pg.mouse.up(); await settle(pg)
        check('arrastar gira a câmera sem mover discos', await pg.evaluate("window.__H3D.S.moves===1&&window.__H3D.S.sel===-1"))

        print('\n[12] Importação de lista de alunos')
        lst = await pg.evaluate("window.__H3D.parseLista('2025;<img src=x onerror=alert(1)>  Silva\\nMARIA DA SILVA',true)")
        check('importação de lista lê nome e matrícula e converte maiúsculas', lst[-1] == {'nome': 'Maria da Silva', 'matricula': ''}, lst)
        check('nenhum erro de JavaScript na sessão desktop', not errs, errs[:3])
        await pg.close()

        print('\n[13] Celular (390×844) e tablet (820×1180)')
        for vw in [{'width': 390, 'height': 844}, {'width': 820, 'height': 1180}]:
            pg, errs = await fresh(ctx, vw)
            ov = await pg.evaluate("document.documentElement.scrollWidth-document.documentElement.clientWidth")
            check(f"{vw['width']}px: sem rolagem horizontal", ov <= 0, ov)
            small = await pg.evaluate("""[...document.querySelectorAll('#v-jogar button')].filter(b=>b.offsetParent).map(b=>b.getBoundingClientRect()).filter(r=>r.height<44||r.width<44).length""")
            check(f"{vw['width']}px: todos os botões com área de toque ≥ 44px", small == 0, small)
            await pg.click('#pegbtns button[data-p="0"]'); await pg.click('#pegbtns button[data-p="2"]'); await settle(pg)
            check(f"{vw['width']}px: botões A/B/C funcionam por toque", await pg.evaluate("window.__H3D.S.moves===1"))
            await pg.screenshot(path=str(OUT / f"mobile{vw['width']}.png"))
            check(f"{vw['width']}px: nenhum erro de JavaScript", not errs, errs[:3])
            await pg.close()

        await b.close()
    ok = sum(1 for r in results if r[1]); print(f'\nRESULTADO: {ok}/{len(results)} verificações passaram')
    (OUT / 'resultado.json').write_text(json.dumps(results, ensure_ascii=False, indent=1))
    sys.exit(0 if ok == len(results) else 1)

if __name__=="__main__": asyncio.run(main())
