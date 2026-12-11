// Servidor local que executa apps-script/Code.gs com uma planilha em memória.
// Uso: node tools/dev_server.mjs [porta]  → abra index.html?teste com localStorage h3d-gas-teste = http://127.0.0.1:PORTA/exec
import http from 'node:http';
import { mockEnv } from '../tests/gasmock.mjs';

const port = Number(process.argv[2] || 8787);
const env = mockEnv();
const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json; charset=utf-8' };

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Headers': 'content-type' }); return res.end(); }
  if (url.pathname === '/senha') { res.writeHead(200, cors); return res.end(JSON.stringify({ senha: env.senha })); }
  if (url.pathname === '/planilha') { res.writeHead(200, cors); return res.end(JSON.stringify(Object.fromEntries(Object.entries(env.sheets).map(([k, v]) => [k, v.d])))); }
  if (req.method === 'GET') {
    const out = env.get(Object.fromEntries(url.searchParams));
    res.writeHead(200, cors); return res.end(JSON.stringify(out));
  }
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const out = env.ctx.API.doPost({ postData: { contents: body } });
    res.writeHead(200, cors); res.end(JSON.stringify(out));
  });
}).listen(port, '127.0.0.1', () => console.log(`Servidor de teste em http://127.0.0.1:${port}/exec · senha do professor: ${env.senha}`));
