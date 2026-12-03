/* Teste da ficha (fotos, cores, separação das mesas e importação) contra um Supabase de mentira (stub-supabase.js).
   Como rodar: na raiz do repositório, "python3 -m http.server 8802" e, em outro terminal,
   "node testes/ficha.test.js". Com SHOTS=pasta, salva as telas lá.
   A personagem daqui é inventada (o repositório é público). Senha do mestre no stub: "teste". */
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const STUB = fs.readFileSync(path.join(__dirname, 'stub-supabase.js'), 'utf8');
const IMG = fs.readFileSync(path.join(ROOT, 'pecas/ingresso-sessao-das-oito.webp'));
const FOTO = path.join(ROOT, 'pecas/cartaz-chuva-de-prata.webp');
const BASE = process.env.BASE || 'http://localhost:8802/';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({ path: path.join(process.env.SHOTS, 'f-' + n + '.png'), fullPage: true }) : null;
const watch = (p, t) => p.on('pageerror', e => { console.log('PAGEERROR ' + t + ': ' + e.message); fails++; });
const banco = p => p.evaluate(() => JSON.parse(localStorage.getItem('stub:fichas') || '{}'));
const semRolagem = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const FICHA = { sdoFicha: 1, dados: { nome: 'Pessoa de Teste', idade: '30', ocupacao: 'Padeira, que também faz bolo.', mesa: 'presencial', claro: true,
  cores: ['#FF4378', '#3187DD', '#FFCA78', '#8EAD83', '#7D4839'], historia: 'Texto de teste.', extras: '• um\n• dois', lixo: 'nao entra', log: ['nao'] } };

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await ctx.route('**/supabase.js', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
  await ctx.route('https://stub-storage.test/**', r => r.fulfill({ contentType: 'image/webp', body: IMG }));
  await ctx.route('https://fonts.g*/**', r => r.abort());
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('stub:seeded')) {
      localStorage.setItem('stub:seeded', '1');
      localStorage.setItem('stub:fichas', JSON.stringify({ antiga: { nome: 'Ficha Antiga', tema: 'abel', pv: 10, pvMax: 15, pd: 5, pdMax: 12, log: [] } }));
    }
  });

  /* ---------- mestre ---------- */
  const M = await ctx.newPage(); watch(M, 'mestre');
  await M.goto(BASE + 'ficha.html?mestre');
  await M.fill('#pw', 'teste'); await M.click('text=Entrar'); await M.waitForTimeout(600);
  ok(await M.isVisible('[data-linha="presencial"]') && await M.isVisible('[data-linha="online"]'), 'duas linhas: presencial e online');
  ok(await M.locator('[data-linha="sem"] [data-ficha="Ficha Antiga"]').count() === 1, 'ficha antiga aparece como sem mesa');
  await M.click('[data-ficha="Ficha Antiga"] [data-m="online"]'); await M.waitForTimeout(500);
  ok(await M.locator('[data-linha="online"] [data-ficha="Ficha Antiga"]').count() === 1, 'um toque manda pra mesa online');
  ok((await banco(M)).antiga.mesa === 'online', 'banco guardou a mesa');

  await M.click('summary'); await M.fill('#imp', 'qualquer coisa'); await M.click('details .btn.main'); await M.waitForTimeout(200);
  ok((await M.textContent('details')).includes('não é uma ficha pronta'), 'texto errado é recusado');
  await M.setInputFiles('#imp-arq', { name: 'ficha.txt', mimeType: 'text/plain', buffer: Buffer.from(JSON.stringify(FICHA)) });
  await M.waitForTimeout(300);
  await M.click('details .btn.main'); await M.waitForTimeout(800);
  const db = await banco(M), tok = Object.keys(db).find(t => db[t].nome === 'Pessoa de Teste');
  ok(!!tok && db[tok].mesa === 'presencial' && db[tok].cores.length === 5, 'ficha importada na mesa presencial, com as cores');
  ok(!!tok && db[tok].lixo === undefined && db[tok].log.length === 0, 'importação só traz os campos conhecidos');
  ok(await M.locator('[data-linha="presencial"] [data-ficha="Pessoa de Teste"]').count() === 1, 'aparece na linha presencial');
  ok(await M.locator('[data-linha="online"]').count() === 0, 'filtro presencial esconde a online');
  await M.click('.seg [data-mesa="todas"]');
  ok(await M.locator('[data-ficha]').count() === 2, 'filtro Todas mostra as duas');
  ok(await semRolagem(M), 'mestre sem rolagem de lado');
  await shot(M, '1-mestre');

  /* ---------- jogadora ---------- */
  const J = await ctx.newPage(); watch(J, 'jogadora');
  await J.goto(BASE + 'ficha.html?j=' + tok); await J.waitForTimeout(700);
  ok((await J.textContent('.capa h1')) === 'Pessoa de Teste', 'ficha abre com o nome');
  ok((await J.textContent('.capa .plate-s')).startsWith('Padeira · 30'), 'capa mostra só o começo da ocupação');
  ok(await J.evaluate(() => document.body.style.getPropertyValue('--a').toUpperCase() === '#FF4378'), 'paleta aplicada');
  ok(await semRolagem(J), 'ficha sem rolagem de lado');
  await shot(J, '2-ficha');
  let [fc] = await Promise.all([J.waitForEvent('filechooser'), J.click('.retrato')]);
  await fc.setFiles(FOTO); await J.waitForTimeout(1800);
  let d = (await banco(J))[tok];
  ok(d.fotos && d.fotos.length === 1 && d.foto === d.fotos[0], 'primeira foto vira o retrato');
  const up = await J.evaluate(() => window.__uploads[0]);
  ok(up && up.bucket === 'quadro' && up.path.startsWith('fichas/') && up.size < 3145728, 'foto enviada pro balde, dentro do limite');
  ok(await J.isVisible('.retrato img'), 'retrato aparece na capa');
  await J.click('[role=tab]:has-text("Fotos")');
  [fc] = await Promise.all([J.waitForEvent('filechooser'), J.click('text=Adicionar foto')]);
  await fc.setFiles(FOTO); await J.waitForTimeout(1800);
  await J.click('text=Usar de retrato'); await J.waitForTimeout(800);
  d = (await banco(J))[tok];
  ok(d.fotos.length === 2 && d.foto === d.fotos[1], 'dá pra trocar o retrato');
  await shot(J, '3-fotos');
  await J.click('[aria-label="Tirar a foto 2"]'); await J.click('.foto button:text-is("Tirar")'); await J.waitForTimeout(900);
  d = (await banco(J))[tok];
  ok(d.fotos.length === 1 && d.foto === d.fotos[0], 'tirar o retrato volta pra foto que sobrou');
  const cores = async () => (await banco(J))[tok].cores;
  const muda = async (i, v) => { await J.locator('.cor input').nth(i).evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, v); await J.waitForTimeout(900); };
  ok(await J.locator('.cor input').count() === 0 && await J.locator('.amostra').count() === 5, 'cores começam travadas');
  await J.click('text=Mudar cores');
  await muda(0, '#00aa88');
  ok((await cores())[0] === '#00aa88', 'jogadora troca a cor depois de destravar');
  await muda(1, '#112233');
  let cs = await cores();
  ok(cs[0] === '#00aa88' && cs[1] === '#112233', 'trocar a segunda cor não desfaz a primeira');
  await J.click('button:text-is("Travar")');
  ok(await J.locator('.cor input').count() === 0, 'Travar trava de novo');
  await J.reload(); await J.waitForTimeout(900);
  await J.click('[role=tab]:has-text("Fotos")');
  await J.click('text=Voltar às cores de antes'); await J.waitForTimeout(900);
  cs = await cores();
  ok(cs[0] === '#FF4378' && cs[1] === '#3187DD' && (await banco(J))[tok].claro === true, 'volta pras cores de antes, mesmo depois de recarregar');
  await J.click('text=Voltar às cores de antes'); await J.waitForTimeout(900);
  ok((await cores())[0] === '#00aa88', 'dá pra desfazer a volta');
  await J.click('text=Mudar cores');
  await J.click('text=Cores padrão'); await J.waitForTimeout(300);
  ok((await cores()).length === 5, 'cores padrão pede confirmação');
  await J.click('text=Sim, usar as padrão'); await J.waitForTimeout(900);
  ok((await cores()).length === 0 && await J.evaluate(() => !document.body.style.getPropertyValue('--a')), 'volta pras cores padrão');
  await J.click('text=Voltar às cores de antes'); await J.waitForTimeout(900);
  ok((await cores())[0] === '#00aa88', 'cores padrão também dá pra desfazer');
  await shot(J, '3b-cores');
  await J.click('[role=tab]:has-text("História")');
  ok((await J.inputValue('#f_extras')).includes('dois'), 'detalhes aparecem na aba História');
  await shot(J, '4-historia');
  await J.fill('#f_extras', 'mudei'); await J.waitForTimeout(1200);
  d = (await banco(J))[tok];
  ok(d.extras === 'mudei' && d.log.some(e => e.k === 'extras') && d.log.some(e => e.k === 'fotos'), 'mudanças entram na Atividade');
  ok(d.mesa === 'presencial', 'a jogadora não perde a mesa');
  await J.evaluate(() => { window.__stubNoBucket = true; });
  await J.click('[role=tab]:has-text("Fotos")');
  [fc] = await Promise.all([J.waitForEvent('filechooser'), J.click('text=Adicionar foto')]);
  await fc.setFiles(FOTO); await J.waitForTimeout(1500);
  ok((await J.textContent('#app')).includes('ainda não foram ligadas'), 'avisa quando o balde de fotos não existe');

  /* link direto do quadro do mestre pra uma ficha */
  const M2 = await ctx.newPage(); watch(M2, 'mestre2');
  await M2.goto(BASE + 'ficha.html?mestre&mesa=presencial&ficha=id-' + tok); await M2.waitForTimeout(900);
  ok((await M2.textContent('.capa h1')) === 'Pessoa de Teste', 'link do quadro abre a ficha certa');

  await b.close();
  console.log(fails ? fails + ' FALHA(S)' : 'tudo certo');
  process.exit(fails ? 1 : 0);
})();
