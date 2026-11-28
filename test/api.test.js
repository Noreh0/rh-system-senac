// Teste de ponta a ponta da API contra um MySQL real, em um banco separado.
// Usa as credenciais do .env; o banco "<DB_NAME>_test" é recriado e apagado.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const mysql = require('mysql2/promise');

const config = require('../src/config'); // carrega o .env

// Ajusta antes de carregar o restante da aplicação, que lê este mesmo objeto.
config.db.database = `${config.db.database}_test`;
config.jwtSecret = 'segredo-apenas-para-os-testes-automatizados-123';

let servidor;
let base;
let db;

async function limparBanco() {
  const { database, ...acesso } = config.db;
  const conn = await mysql.createConnection(acesso);
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await conn.end();
}

before(async () => {
  await limparBanco();
  execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'init-db.js')], {
    env: {
      ...process.env,
      DB_NAME: config.db.database,
      ADMIN_EMAIL: 'admin@empresa.test',
      ADMIN_SENHA: 'senha-de-teste-1',
    },
  });
  db = require('../src/db');
  servidor = require('../src/app').listen(0);
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor?.close();
  await db?.end();
  await limparBanco();
});

async function chamar(metodo, rota, { corpo, cookie } = {}) {
  const r = await fetch(`${base}/api${rota}`, {
    method: metodo,
    headers: { ...(corpo && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
    body: corpo && JSON.stringify(corpo),
  });
  return {
    status: r.status,
    dados: r.status === 204 ? null : await r.json(),
    cookie: r.headers.get('set-cookie')?.split(';')[0],
  };
}

const entrar = async (email, senha) => (await chamar('POST', '/auth/login', { corpo: { email, senha } })).cookie;

const colaborador = {
  matricula: 'T-001', nome: 'Pessoa de Teste', email: '', cargo: 'Analista', setor: 'RH',
  vinculo: 'clt', data_admissao: '2025-03-10', status: 'ativo',
};

test('exige login e recusa senha errada', async () => {
  assert.equal((await chamar('GET', '/colaboradores')).status, 401);
  const r = await chamar('POST', '/auth/login', { corpo: { email: 'admin@empresa.test', senha: 'errada-123' } });
  assert.equal(r.status, 401);
});

test('CRUD de colaboradores', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');

  const criado = await chamar('POST', '/colaboradores', { cookie, corpo: colaborador });
  assert.equal(criado.status, 201);
  assert.equal(criado.dados.data_admissao, '2025-03-10');
  const rota = `/colaboradores/${criado.dados.id}`;

  assert.equal((await chamar('POST', '/colaboradores', { cookie, corpo: colaborador })).status, 409);
  const invalido = await chamar('POST', '/colaboradores', {
    cookie, corpo: { ...colaborador, matricula: 'T-002', data_admissao: '2025-02-31' },
  });
  assert.equal(invalido.status, 422);
  assert.ok(invalido.dados.campos.data_admissao);

  const semData = await chamar('PUT', rota, { cookie, corpo: { ...colaborador, status: 'desligado' } });
  assert.equal(semData.status, 422);
  const editado = await chamar('PUT', rota, { cookie, corpo: { ...colaborador, cargo: 'Coordenação' } });
  assert.equal(editado.dados.cargo, 'Coordenação');

  assert.equal((await chamar('GET', '/colaboradores?busca=Pessoa', { cookie })).dados.total, 1);
  assert.equal((await chamar('GET', '/colaboradores?busca=%25', { cookie })).dados.total, 0);
  assert.deepEqual((await chamar('GET', '/colaboradores/resumo', { cookie })).dados.porSetor, [{ setor: 'RH', total: 1 }]);

  assert.equal((await chamar('DELETE', rota, { cookie })).status, 204);
  assert.equal((await chamar('GET', rota, { cookie })).status, 404);
});

test('equipe de RH: permissões e proteção do próprio acesso', async () => {
  const admin = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const novo = { nome: 'Pessoa RH', email: 'rh@empresa.test', senha: 'senha-de-teste-2', perfil: 'rh', ativo: true };

  const criado = await chamar('POST', '/usuarios', { cookie: admin, corpo: novo });
  assert.equal(criado.status, 201);
  assert.equal(criado.dados.senha_hash, undefined);

  const rh = await entrar(novo.email, novo.senha);
  assert.equal((await chamar('GET', '/usuarios', { cookie: rh })).status, 403);
  assert.equal((await chamar('GET', '/colaboradores', { cookie: rh })).status, 200);

  const eu = (await chamar('GET', '/auth/eu', { cookie: admin })).dados;
  assert.equal((await chamar('DELETE', `/usuarios/${eu.id}`, { cookie: admin })).status, 409);
  const rebaixar = await chamar('PUT', `/usuarios/${eu.id}`, {
    cookie: admin, corpo: { nome: eu.nome, email: eu.email, perfil: 'rh', ativo: true },
  });
  assert.equal(rebaixar.status, 409);

  // desativar derruba a sessão que já estava aberta
  await chamar('PUT', `/usuarios/${criado.dados.id}`, { cookie: admin, corpo: { ...novo, senha: '', ativo: false } });
  assert.equal((await chamar('GET', '/colaboradores', { cookie: rh })).status, 401);
  assert.equal((await chamar('DELETE', `/usuarios/${criado.dados.id}`, { cookie: admin })).status, 204);
});
