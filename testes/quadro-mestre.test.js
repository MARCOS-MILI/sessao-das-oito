/* Teste do quadro do mestre separado por mesa (presencial e online).
   Como rodar: na raiz do repositório, "python3 -m http.server 8802" e, em outro terminal,
   "node testes/quadro-mestre.test.js". Com SHOTS=pasta, salva as telas lá.
   O quadro de verdade é criptografado: aqui o teste troca por um quadro inventado, com a senha "TESTE". */
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const STUB = fs.readFileSync(path.join(__dirname, 'stub-supabase.js'), 'utf8');
const BASE = process.env.BASE || 'http://localhost:8802/';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
const shot = (p, n) => process.env.SHOTS ? p.screenshot({ path: path.join(process.env.SHOTS, 'q-' + n + '.png') }) : null;

const card = { id: 'c1', type: 'lugar', title: 'Cartão de teste', sub: '', body: '', hid: '', foot: '', tag: '', rows: [], zone: 'rex' };
const BOARD = { ver: 2, name: 'Quadro de teste', cards: [card], links: [], zones: [{ id: 'rex', label: 'Setor', sub: '', cols: 1, row: 0 }] };
function enc(obj) {
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync('TESTE', salt, 150000, 32, 'sha256');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const out = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final(), c.getAuthTag()]);
  return Buffer.concat([salt, iv, out]).toString('base64');
}
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace(/const MASTER_ENC='[^']*';/, () => "const MASTER_ENC='" + enc(BOARD) + "';");
const ls = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), k);

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 });
  await ctx.route('**/supabase.js', r => r.fulfill({ contentType: 'application/javascript', body: STUB }));
  await ctx.route('https://fonts.g*/**', r => r.abort());
  await ctx.route(u => u.pathname === '/' || u.pathname.endsWith('/index.html'), r => r.fulfill({ contentType: 'text/html', body: HTML }));
  /* um quadro que já estava no aparelho, com uma edição do mestre */
  const velho = Object.assign({}, BOARD, { id: 'mestre', mode: 'mestre', cards: [Object.assign({}, card, { title: 'Editado antes', x: 0, y: 0 })] });
  await ctx.addInitScript(v => {
    if (!localStorage.getItem('stub:seeded')) {
      localStorage.setItem('stub:seeded', '1');
      localStorage.setItem('qso:b:mestre', JSON.stringify(v));
      localStorage.setItem('stub:fichas', JSON.stringify({ p: { nome: 'Pessoa Presencial', mesa: 'presencial' }, o: { nome: 'Online Teste', mesa: 'online' } }));
    }
  }, velho);
  const p = await ctx.newPage();
  p.on('pageerror', e => { console.log('PAGEERROR: ' + e.message); fails++; });
  await p.goto(BASE + '#mestre'); await p.fill('#pw', 'teste'); await p.click('#pw-go'); await p.waitForTimeout(1500);
  ok(await p.isVisible('#lbar'), 'barra das duas mesas aparece no quadro do mestre');
  ok((await p.textContent('#bMode')).includes('Presencial'), 'abre na presencial');
  ok((await p.textContent('#cl')).includes('Editado antes'), 'presencial mantém o que já estava no aparelho');
  ok((await p.textContent('#lPeople')).includes('Entrar nas fichas'), 'sem senha das fichas, mostra o atalho');
  ok((await ls(p, 'qso:b:mestre-online')).cards[0].title === 'Editado antes', 'online nasce como cópia');

  await p.evaluate(() => localStorage.setItem('sdo_mk', 'teste'));
  await p.click('[data-lane="online"]'); await p.waitForTimeout(1200);
  ok((await p.textContent('#bMode')).includes('Online'), 'troca pra online');
  ok((await p.textContent('#lPeople')).trim().endsWith('Online'), 'mostra só quem é da online');
  ok(!(await p.textContent('#lPeople')).includes('Pessoa'), 'não mistura com a presencial');
  await shot(p, '1-online');

  /* restaurar na online não mexe na presencial */
  await p.click('#bMenu'); await p.click('[data-m="reset"]'); await p.click('[data-m="reset"]'); await p.waitForTimeout(1500);
  ok((await p.textContent('#bMode')).includes('Online') && (await p.textContent('#cl')).includes('Cartão de teste'), 'online restaurada pro original');
  await p.click('[data-lane="presencial"]'); await p.waitForTimeout(1200);
  ok((await p.textContent('#cl')).includes('Editado antes'), 'presencial continua como estava');
  ok((await p.textContent('#lPeople')).includes('Pessoa'), 'mostra quem é da presencial');
  await shot(p, '2-presencial');
  await p.reload(); await p.waitForTimeout(1500);
  ok((await p.textContent('#bMode')).includes('Presencial'), 'lembra a mesa escolhida');
  ok((await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)), 'sem rolagem de lado');
  await p.click('.mchip'); await p.waitForTimeout(1200);
  ok(/ficha\.html/.test(p.url()) && (await p.textContent('.capa h1')) === 'Pessoa Presencial', 'tocar no nome abre a ficha');
  await p.goto(BASE + '#mesa/presencial'); await p.waitForTimeout(800);
  ok(!(await p.isVisible('#lbar')), 'jogador na mesa não vê a barra do mestre');

  await b.close();
  console.log(fails ? fails + ' FALHA(S)' : 'tudo certo');
  process.exit(fails ? 1 : 0);
})();
