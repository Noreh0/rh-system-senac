// Teste de ponta a ponta da API contra um MySQL real, em um banco separado.
// Usa as credenciais do .env; o banco "<DB_NAME>_test" é recriado e apagado.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const mysql = require('mysql2/promise');

const config = require('../src/config'); // carrega o .env

// Ajusta antes de carregar o restante da aplicação, que lê este mesmo objeto.
config.db.database = `${config.db.database}_test`;
config.jwtSecret = 'segredo-apenas-para-os-testes-automatizados-123';
config.pastaDocumentos = fs.mkdtempSync(path.join(os.tmpdir(), 'rh-docs-'));
config.groq = { chave: '', modelo: 'modelo-de-teste', url: '' }; // os testes nunca chamam o Groq de verdade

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
  fs.rmSync(config.pastaDocumentos, { recursive: true, force: true });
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

test('férias: aviso, lançamento e exclusão', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const c = (await chamar('POST', '/colaboradores', {
    cookie, corpo: { ...colaborador, matricula: 'F-001', data_admissao: '2020-01-06' },
  })).dados;

  const avisos = async () => (await chamar('GET', '/ferias', { cookie })).dados.filter((a) => a.colaborador_id === c.id);
  const antes = await avisos();
  assert.equal(antes[0].situacao, 'vencida');

  const corpo = { colaborador_id: c.id, periodo: 1, data_inicio: null };
  const quitado = await chamar('POST', '/ferias', { cookie, corpo });
  assert.equal(quitado.status, 201);
  assert.equal((await avisos()).length, antes.length - 1);
  assert.equal((await chamar('POST', '/ferias', { cookie, corpo })).status, 422);

  const curto = await chamar('POST', '/ferias', {
    cookie, corpo: { colaborador_id: c.id, periodo: 2, data_inicio: '2027-05-03', dias: 3, abono_dias: 0 },
  });
  assert.equal(curto.status, 422);
  assert.ok(curto.dados.campos.dias);

  assert.equal((await chamar('DELETE', `/ferias/${quitado.dados.id}`, { cookie })).status, 204);
  assert.equal((await avisos()).length, antes.length);

  // PJ não entra nas férias da CLT
  await chamar('PUT', `/colaboradores/${c.id}`, {
    cookie, corpo: { ...colaborador, matricula: 'F-001', vinculo: 'pj' },
  });
  assert.equal((await avisos()).length, 0);
  assert.equal((await chamar('GET', `/ferias/colaborador/${c.id}`, { cookie })).status, 409);
  await chamar('DELETE', `/colaboradores/${c.id}`, { cookie });
});

test('pagamentos: boleto em PDF, aviso e baixa mensal', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const { linhaFicticia, pdfComTexto } = require('./ajuda-boleto');
  const enviar = async (corpo, tipo = 'application/pdf') => {
    const r = await fetch(`${base}/api/compromissos/ler-boleto`, {
      method: 'POST', headers: { 'Content-Type': tipo, Cookie: cookie }, body: corpo,
    });
    return { status: r.status, dados: await r.json() };
  };

  const lido = await enviar(pdfComTexto(linhaFicticia(1700, 12345)));
  assert.equal(lido.status, 200);
  assert.equal(lido.dados.valor, '123.45');
  assert.equal((await enviar(pdfComTexto('sem boleto'))).status, 422);
  assert.equal((await enviar('nao e pdf')).status, 422);
  assert.equal((await enviar('x', 'text/plain')).status, 415);

  const criado = await chamar('POST', '/compromissos', {
    cookie,
    corpo: { titulo: 'Salários', categoria: 'salario', vencimento: '2027-01-31', recorrente: true, valor: '1500,5' },
  });
  assert.equal(criado.status, 201);
  assert.equal(criado.dados.valor, '1500.50');
  const rota = `/compromissos/${criado.dados.id}`;
  const pagar = (vencimento) => chamar('POST', `${rota}/concluir`, { cookie, corpo: { vencimento } });

  assert.equal((await pagar('2027-01-31')).dados.vencimento, '2027-02-28');
  assert.equal((await pagar('2027-01-31')).status, 409);
  assert.equal((await pagar('2027-02-28')).dados.vencimento, '2027-03-31');
  assert.equal((await chamar('GET', '/compromissos', { cookie })).dados.length, 1);
  assert.equal((await chamar('DELETE', rota, { cookie })).status, 204);
});

test('EPI: entrega, aviso, atualização do CA e devolução', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const c = (await chamar('POST', '/colaboradores', { cookie, corpo: { ...colaborador, matricula: 'E-001' } })).dados;
  const entrega = {
    colaborador_id: c.id, ca_numero: '12345', equipamento: 'Protetor auricular',
    validade: '2020-01-01', data_entrega: '2026-01-10', trocar_ate: null,
  };
  const criada = await chamar('POST', '/epis/entregas', { cookie, corpo: entrega });
  assert.equal(criada.status, 201);

  const avisos = async () => (await chamar('GET', '/epis/avisos', { cookie })).dados;
  assert.equal((await avisos())[0].tipo, 'ca');

  const [ca] = (await chamar('GET', '/epis/cas', { cookie })).dados;
  await chamar('PUT', `/epis/cas/${ca.id}`, { cookie, corpo: { equipamento: ca.equipamento, validade: '2099-01-01' } });
  assert.equal((await avisos()).length, 0);

  await chamar('POST', '/epis/entregas', { cookie, corpo: { ...entrega, validade: '2020-01-01' } });
  assert.equal((await avisos()).length, 2); // o mesmo CA vale para as duas entregas
  const devolver = await fetch(`${base}/api/epis/entregas/${criada.dados.id}/devolver`, {
    method: 'POST', headers: { Cookie: cookie },
  });
  assert.equal(devolver.status, 204);
  assert.equal((await avisos()).length, 1);

  assert.equal((await chamar('DELETE', `/colaboradores/${c.id}`, { cookie })).status, 204);
  assert.equal((await avisos()).length, 0);
});

test('documentos: conteúdo vale mais que o nome, pasta da pessoa, correção e IA só na dúvida', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const { pdfComTexto } = require('./ajuda-boleto');
  const pessoa = (await chamar('POST', '/colaboradores', {
    cookie, corpo: { ...colaborador, matricula: 'D-001', nome: 'Heron Exemplo' },
  })).dados;
  const raiz = 'colaboradores/d_001_heron_exemplo';

  const enviar = async (nome, texto, cab = {}) => {
    const r = await fetch(`${base}/api/documentos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(nome), Cookie: cookie, ...cab },
      body: pdfComTexto(texto),
    });
    return { status: r.status, dados: await r.json() };
  };
  const noDisco = (caminho) => fs.existsSync(path.join(config.pastaDocumentos, caminho));
  const atual = async (id) => (await chamar('GET', '/documentos', { cookie })).dados.find((d) => d.id === id);

  // o cadastro já cria a pasta da pessoa
  for (const sub of ['profissional', 'pessoal', 'dependentes']) assert.ok(noDisco(`${raiz}/${sub}`), sub);

  // o conteúdo decide tipo e pessoa; o nome do arquivo não é reaproveitado
  const aso = await enviar('scan001.pdf', 'ASO\nPaciente: Heron Exemplo\nEmitido em 27/11/2025 CID: J11');
  assert.equal(aso.status, 201);
  assert.equal(aso.dados.caminho, `${raiz}/profissional/saude/11_25/aso_heron_27_11_25_cid_j11.pdf`);
  assert.equal(aso.dados.identificado_por, 'regra');
  assert.ok(noDisco(aso.dados.caminho));
  assert.equal((await enviar('outra copia.pdf', 'ASO\nPaciente: Heron Exemplo\nEmitido em 27/11/2025 CID: J11')).status, 409);

  // mais documentos do mesmo tipo não reagrupam nem movem os anteriores
  await enviar('a.pdf', 'Atestado medico\nPaciente: Heron Exemplo\nEmitido em 01/10/2025');
  const terceiro = await enviar('b.pdf', 'Atestado medico\nPaciente: Heron Exemplo\nEmitido em 02/10/2025');
  assert.equal(terceiro.dados.caminho, `${raiz}/profissional/saude/10_25/atestado_heron_02_10_25.pdf`);
  assert.equal((await atual(aso.dados.id)).caminho, aso.dados.caminho);

  // nome de pessoa não cadastrada no documento: vai para correção e avisa
  const desconhecido = await enviar('aso heron.pdf', 'ASO\nPaciente: Maria Oliveira\nEmitido em 05/05/2025');
  assert.equal(desconhecido.dados.area, 'correcao');
  assert.equal(desconhecido.dados.nome_detectado, 'Maria Oliveira');

  // sem identificação: correção, com o título tirado do conteúdo
  const duvida = await enviar('papel vacina heron.pdf', 'Comprovante de vacinacao\nRegistro 03/03/2025');
  assert.equal(duvida.dados.area, 'correcao');
  assert.equal(duvida.dados.nome_arquivo, 'comprovante_de_vacinacao_03_03_25.pdf');
  assert.equal(duvida.dados.caminho, 'correcao/03_25/comprovante_de_vacinacao_03_03_25.pdf');

  const corrigido = await chamar('PUT', `/documentos/${duvida.dados.id}`, {
    cookie, corpo: { tipo: 'dependente', colaborador_id: pessoa.id, data_documento: '2025-03-03' },
  });
  assert.equal(corrigido.dados.caminho, `${raiz}/dependentes/documentos/03_25/dependente_heron_03_03_25.pdf`);
  assert.ok(!noDisco(duvida.dados.caminho));
  assert.ok(!noDisco('correcao/03_25'), 'a pasta de mês vazia some');
  assert.ok(noDisco('correcao'), 'a pasta de correção continua');
  const aprendido = await enviar('papel vacina heron.pdf', 'Registro 04/04/2025');
  assert.equal(aprendido.dados.identificado_por, 'aprendizado');

  // Groq simulado: só recebe texto sem dados pessoais e devolve tipo e título
  let enviado = '';
  const falso = http.createServer((req, res) => {
    req.on('data', (parte) => { enviado += parte; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: '{"tipo":"holerite","titulo":"demonstrativo mensal"}' } }] }));
    });
  });
  await new Promise((pronto) => falso.listen(0, pronto));
  config.groq = { chave: 'chave-falsa', modelo: 'modelo-de-teste', url: `http://127.0.0.1:${falso.address().port}` };
  try {
    const porIa = await enviar('x1.pdf', 'Demonstrativo mensal Heron Exemplo CPF 123.456.789-00 em 05/05/2025');
    assert.equal(porIa.dados.identificado_por, 'ia');
    assert.equal(porIa.dados.tipo, 'holerite');
    assert.match(enviado, /Demonstrativo mensal/);
    assert.doesNotMatch(enviado, /Heron|Exemplo|123\.456|x1\.pdf/);
    enviado = '';
    await enviar('contrato.pdf', 'Contrato de trabalho\nFuncionario: Heron Exemplo');
    assert.equal(enviado, '', 'regra resolve: a IA não é chamada');
  } finally {
    config.groq = { chave: '', modelo: 'modelo-de-teste', url: '' };
    falso.close();
  }

  const baixado = await fetch(`${base}/api/documentos/${aso.dados.id}/arquivo`, { headers: { Cookie: cookie } });
  assert.equal(baixado.status, 200);
  assert.match(baixado.headers.get('content-disposition'), /^attachment/);
  assert.equal((await fetch(`${base}/api/documentos/${aso.dados.id}/arquivo`)).status, 401);
  assert.equal((await chamar('DELETE', `/documentos/${aso.dados.id}`, { cookie })).status, 204);
  assert.ok(!noDisco(aso.dados.caminho));
  assert.ok(noDisco(`${raiz}/profissional`), 'o esqueleto da pessoa continua');
});

test('documentos: envio por opção (pessoa escolhida, empresa, boletos) e novo funcionário', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const { linhaFicticia, pdfComTexto } = require('./ajuda-boleto');
  const pessoa = (await chamar('POST', '/colaboradores', {
    cookie, corpo: { ...colaborador, matricula: 'D-002', nome: 'Ana Modelo' },
  })).dados;
  const enviar = async (nome, texto, cab = {}) => {
    const r = await fetch(`${base}/api/documentos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(nome), Cookie: cookie, ...cab },
      body: pdfComTexto(texto),
    });
    return { status: r.status, dados: await r.json() };
  };
  const boletos = async () => (await chamar('GET', '/compromissos', { cookie })).dados.filter((c) => c.categoria === 'boleto');

  // pessoa escolhida na tela: o documento vai para ela mesmo sem o nome no texto
  const ficha = await enviar('qualquer.pdf', 'Ficha de registro\nAdmissao 10/03/2026', { 'X-Colaborador-Id': String(pessoa.id) });
  assert.equal(ficha.status, 201);
  assert.equal(ficha.dados.caminho, 'colaboradores/d_002_ana_modelo/profissional/registros/03_26/ficha_registro_ana_10_03_26.pdf');
  const rg = await enviar('rg.pdf', 'Carteira de identidade\nEmitido em 02/02/2026', { 'X-Colaborador-Id': String(pessoa.id) });
  assert.match(rg.dados.caminho, /^colaboradores\/d_002_ana_modelo\/pessoal\/identificacao\/02_26\//);

  // comprovante de residência (fatura de energia): vira residência, mostra o endereço e avisa se o titular é outra pessoa
  const fatura = [
    'DANF3E - DOCUMENTO AUXILIAR DA', 'NOTA FISCAL ELETRONICA DE ENERGIA ELETRICA', 'Companhia Exemplo S.A.',
    'Nome: CARLOS EXEMPLO TERCEIRO', 'Endereco: R Exemplo Dois, 50 - Centro', 'CEP: 83000-111',
    'Cidade: Curitiba - Estado: PR', 'NOTA FISCAL No. 9 - SERIE 1 / DATA DE EMISSAO: 06/10/2026',
  ].join('\n');
  const residencia = await enviar('conta.pdf', fatura, { 'X-Colaborador-Id': String(pessoa.id) });
  assert.equal(residencia.status, 201);
  assert.match(residencia.dados.caminho, /^colaboradores\/d_002_ana_modelo\/pessoal\/residencia\/10_26\/residencia_ana_06_10_26/);
  assert.equal(residencia.dados.titular, 'Carlos Exemplo Terceiro');
  assert.equal(residencia.dados.endereco.cidade, 'Curitiba');
  assert.match(residencia.dados.aviso, /em nome de Carlos Exemplo Terceiro, não de Ana Modelo/);

  // entradas inválidas
  assert.equal((await enviar('a.pdf', 'x', { 'X-Modo': 'invalido' })).status, 422);
  assert.equal((await enviar('a.pdf', 'x', { 'X-Colaborador-Id': '99999' })).status, 422);
  assert.equal((await enviar('a.pdf', 'x', { 'X-Modo': 'empresa', 'X-Colaborador-Id': String(pessoa.id) })).status, 422);

  // empresa: nome vindo do conteúdo, nunca do arquivo enviado
  const contrato = await enviar('arquivo_final_v2.pdf', 'Contrato de prestacao de servicos\nEmitido em 15/01/2026', { 'X-Modo': 'empresa' });
  assert.equal(contrato.status, 201);
  assert.equal(contrato.dados.caminho, 'empresa/documentos/01_26/contrato_de_prestacao_de_servicos_15_01_26.pdf');
  const nota = await enviar('x.pdf', 'Nota fiscal de servicos\nEmitida em 20/01/2026', { 'X-Modo': 'empresa' });
  assert.match(nota.dados.caminho, /^empresa\/notas_fiscais\/01_26\/nota_fiscal_20_01_26/);

  // boleto a pagar: arquiva e cria o pagamento; repetir o título atualiza em vez de duplicar
  const linha = (valor) => linhaFicticia(1700, valor);
  const criado = await enviar('b.pdf', `Beneficiario: Prefeitura Municipal\n${linha(12345)}`, { 'X-Modo': 'boleto', 'X-Recorrente': '1' });
  assert.equal(criado.status, 201);
  assert.equal(criado.dados.pagamento.acao, 'criado');
  assert.match(criado.dados.caminho, /^empresa\/boletos\/\d\d_\d\d\/boleto_prefeitura_municipal_/);
  const lista1 = await boletos();
  assert.equal(lista1.length, 1);
  assert.equal(lista1[0].titulo, 'Prefeitura municipal');
  assert.ok(lista1[0].recorrente);
  const atualizado = await enviar('c.pdf', `Beneficiario: Prefeitura Municipal\n${linha(22222)}`, { 'X-Modo': 'boleto', 'X-Recorrente': '1' });
  assert.equal(atualizado.dados.pagamento.acao, 'atualizado');
  const lista2 = await boletos();
  assert.equal(lista2.length, 1);
  assert.equal(lista2[0].valor, '222.22');

  const semLinha = await enviar('d.pdf', 'Beneficiario: Outro Fornecedor\nsem codigo', { 'X-Modo': 'boleto' });
  assert.equal(semLinha.status, 201);
  assert.equal(semLinha.dados.pagamento, null);
  assert.match(semLinha.dados.aviso, /linha digitável/);

  // boleto passado: só arquiva
  const passado = await enviar('e.pdf', `Beneficiario: Fornecedor Antigo\n${linha(5000)}`, { 'X-Modo': 'boleto_passado' });
  assert.equal(passado.dados.pagamento, null);
  assert.equal(passado.dados.tipo, 'boleto');
  assert.equal((await boletos()).length, 1);

  // novo funcionário: lê e sugere, sem gravar nada
  const total = async () => (await chamar('GET', '/colaboradores', { cookie })).dados.total;
  const antes = await total();
  const analisar = await fetch(`${base}/api/documentos/analisar-novo`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Cookie: cookie },
    body: pdfComTexto('Ficha de registro\nNome: JOSE DA COSTA\nCargo: Auxiliar\nSetor: Estoque\nData de admissao: 10/03/2026'),
  });
  assert.equal(analisar.status, 200);
  const { lido, sugestoes } = await analisar.json();
  assert.equal(lido, true);
  assert.equal(sugestoes.nome, 'Jose da Costa');
  assert.equal(sugestoes.data_admissao, '2026-03-10');
  assert.equal(sugestoes.setor, 'Estoque');
  assert.equal(await total(), antes);
  assert.equal((await fetch(`${base}/api/documentos/analisar-novo`, {
    method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Cookie: cookie }, body: 'nao e arquivo',
  })).status, 422);
});

test('documentos: reorganizar resolve a correção e leva os antigos para as pastas novas', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const { pdfComTexto } = require('./ajuda-boleto');
  const enviar = async (nome, texto) => {
    const r = await fetch(`${base}/api/documentos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(nome), Cookie: cookie },
      body: pdfComTexto(texto),
    });
    return r.json();
  };
  const noDisco = (caminho) => fs.existsSync(path.join(config.pastaDocumentos, caminho));

  // ainda não cadastrada: cai na correção
  const preso = await enviar('scan9.pdf', 'ASO\nPaciente: Paulo Retardatario\nEmitido em 09/09/2025');
  assert.equal(preso.area, 'correcao');
  await chamar('POST', '/colaboradores', {
    cookie, corpo: { ...colaborador, matricula: 'D-003', nome: 'Paulo Retardatario' },
  });

  // documento no formato antigo de pasta
  const antigo = await enviar('scan10.pdf', 'Contrato de trabalho\nFuncionario: Paulo Retardatario\nEmitido em 10/09/2025');
  const velho = 'profissional/contratos/09_25/contrato_paulo_10_09_25.pdf';
  fs.mkdirSync(path.dirname(path.join(config.pastaDocumentos, velho)), { recursive: true });
  fs.renameSync(path.join(config.pastaDocumentos, antigo.caminho), path.join(config.pastaDocumentos, velho));
  await db.execute('UPDATE documentos SET caminho = ?, nome_arquivo = ? WHERE id = ?', [velho, path.posix.basename(velho), antigo.id]);

  const r = await chamar('POST', '/documentos/reorganizar', { cookie, corpo: {} });
  assert.equal(r.status, 200);
  assert.ok(r.dados.resolvidos >= 1);
  assert.ok(r.dados.movidos >= 1);
  assert.equal(r.dados.erros, 0);

  const lista = (await chamar('GET', '/documentos', { cookie })).dados;
  const a = lista.find((d) => d.id === preso.id);
  assert.match(a.caminho, /^colaboradores\/d_003_paulo_retardatario\/profissional\/saude\/09_25\/aso_paulo_09_09_25/);
  assert.ok(noDisco(a.caminho));
  const b = lista.find((d) => d.id === antigo.id);
  assert.match(b.caminho, /^colaboradores\/d_003_paulo_retardatario\/profissional\/contratos\/09_25\/contrato_paulo_10_09_25/);
  assert.ok(noDisco(b.caminho));
  assert.ok(!noDisco('profissional'), 'a pasta antiga vazia some');
});

test('indicadores: ocorrências, desligamento e filtros', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const base1 = { ...colaborador, matricula: 'I-001', setor: 'Setor Indicador' };
  const c = (await chamar('POST', '/colaboradores', { cookie, corpo: base1 })).dados;
  const lancar = (tipo, quantidade) => chamar('POST', '/ocorrencias', {
    cookie, corpo: { colaborador_id: c.id, tipo, data: '2026-03-02', quantidade },
  });
  assert.equal((await lancar('falta', '2')).status, 201);
  assert.equal((await lancar('hora_extra', '1,5')).status, 201);
  assert.equal((await lancar('atestado', '1,5')).status, 422);
  assert.equal((await lancar('hora_extra', '30')).status, 422);

  await chamar('PUT', `/colaboradores/${c.id}`, {
    cookie, corpo: { ...base1, status: 'desligado', data_desligamento: '2026-03-20', motivo_desligamento: 'pedido' },
  });
  const consulta = `/indicadores?de=2026-03-01&ate=2026-03-31&setor=${encodeURIComponent('Setor Indicador')}`;
  const { dados } = await chamar('GET', consulta, { cookie });
  assert.equal(dados.total.faltas, 2);
  assert.equal(dados.total.horas_extras, 1.5);
  assert.equal(dados.total.pedido, 1);
  assert.equal(dados.meses.length, 1);

  assert.equal((await chamar('GET', '/indicadores?de=2020-01-01&ate=2026-01-01', { cookie })).status, 422);
  assert.equal((await chamar('GET', '/indicadores', { cookie })).dados.meses.length, 12);
  assert.equal((await chamar('GET', '/indicadores')).status, 401);
  await chamar('DELETE', `/colaboradores/${c.id}`, { cookie });
});

test('assistente: responde com os dados e não os envia à IA', async () => {
  const cookie = await entrar('admin@empresa.test', 'senha-de-teste-1');
  const criar = (extra) => chamar('POST', '/colaboradores', { cookie, corpo: { ...colaborador, ...extra } });
  const zeca = (await criar({ matricula: 'TER-77', nome: 'Zeca Qualquer', vinculo: 'terceirizado', setor: 'Portaria' })).dados;
  await criar({ matricula: 'A-1', nome: 'Rita Primeira' });
  await criar({ matricula: 'A-2', nome: 'Rita Segunda' });
  const perguntar = async (pergunta, extra = {}) =>
    (await chamar('POST', '/assistente', { cookie, corpo: { pergunta, ...extra } })).dados;

  const matricula = await perguntar('Qual a matrícula do contrato do terceirizado Zeca?');
  assert.match(matricula.texto, /TER-77/);
  assert.equal(matricula.colaborador_id, zeca.id);
  const seguinte = await perguntar('e as férias dele?', { colaborador_id: zeca.id });
  assert.match(seguinte.texto, /Terceirizado/);

  const duas = await perguntar('qual o cargo da Rita?');
  assert.equal(duas.opcoes.length, 2);
  const escolhida = await perguntar('qual o cargo da Rita?', { colaborador_id: duas.opcoes[1].id, escolhido: true });
  assert.match(escolhida.texto, /Rita Segunda/);

  assert.match((await perguntar('quantos terceirizados na Portaria?')).texto, /^1 colaborador/);
  assert.match((await perguntar('qual o salário do Zeca?')).texto, /não guarda salários/);
  assert.match((await perguntar('xyz')).texto, /Não entendi/);

  let enviado = '';
  const falso = http.createServer((req, res) => {
    req.on('data', (parte) => { enviado += parte; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { content: '{"intencao":"ocorrencias"}' } }] }));
    });
  });
  await new Promise((pronto) => falso.listen(0, pronto));
  config.groq = { chave: 'chave-falsa', modelo: 'modelo-de-teste', url: `http://127.0.0.1:${falso.address().port}` };
  try {
    const porIa = await perguntar('o Zeca Qualquer tem se ausentado?');
    assert.match(porIa.texto, /ocorrências/);
    // a regra não entende "ausentado", então a IA é consultada
    assert.equal(porIa.fonte, 'ia');
    assert.match(enviado, /ausentado/);
  } finally {
    config.groq = { chave: '', modelo: 'modelo-de-teste', url: '' };
    falso.close();
  }
  assert.doesNotMatch(enviado, /Zeca|Qualquer|TER-77|Portaria/);
});
