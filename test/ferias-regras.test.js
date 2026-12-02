const { test } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../src/ferias-regras');

const periodos = (admissao, registros, hoje) => r.calcularPeriodos(admissao, registros, hoje);
const parcela = (data_inicio, dias, abono_dias = 0, periodo = 1) => ({ periodo, data_inicio, dias, abono_dias });

test('datas: ano bissexto e virada de ano', () => {
  assert.equal(r.somarAnos('2024-02-29', 1), '2025-02-28');
  assert.equal(r.somarAnos('2024-02-29', 4), '2028-02-29');
  assert.equal(r.somarDias('2026-12-31', 1), '2027-01-01');
});

test('calcula período aquisitivo, concessivo e limites', () => {
  const [p] = periodos('2025-03-10', [], '2026-04-01');
  assert.equal(p.aquisitivo_fim, '2026-03-09');
  assert.equal(p.concessivo_fim, '2027-03-09');
  assert.equal(p.limite_inicio, '2027-02-08');
  assert.equal(p.aviso_ate, '2027-01-09');
  assert.equal(p.saldo, 30);
});

test('situação muda conforme o dia', () => {
  const situacao = (hoje) => periodos('2025-03-10', [], hoje)[0].situacao;
  assert.equal(situacao('2025-06-01'), 'em_aquisicao');
  assert.equal(situacao('2026-02-01'), 'a_completar');
  assert.equal(situacao('2026-03-09'), 'a_completar');
  assert.equal(situacao('2026-03-10'), 'a_programar');
  assert.equal(situacao('2026-12-09'), 'a_programar');
  assert.equal(situacao('2026-12-10'), 'urgente');
  assert.equal(situacao('2027-03-09'), 'urgente');
  assert.equal(situacao('2027-03-10'), 'vencida');
});

test('admissão no futuro não gera período', () => {
  assert.deepEqual(periodos('2027-01-01', [], '2026-01-01'), []);
});

test('lançamento: fracionamento, abono e conflitos', () => {
  const hoje = '2026-04-01';
  const conferir = (existentes, pedido) =>
    r.conferirLancamento(periodos('2025-03-10', existentes, hoje)[0], existentes, pedido, hoje);
  const campo = (resultado) => Object.keys(resultado.erros ?? {})[0];

  assert.ok(conferir([], parcela('2026-05-04', 30)).registro);
  assert.ok(conferir([], parcela('2026-05-04', 20, 10)).registro);
  assert.equal(campo(conferir([], parcela('2026-03-09', 30))), 'data_inicio');
  assert.equal(campo(conferir([], parcela('2026-05-04', 4))), 'dias');
  assert.equal(campo(conferir([], parcela('2026-05-04', 27))), 'dias'); // sobrariam 3
  assert.equal(campo(conferir([], parcela('2026-05-04', 15, 11))), 'abono_dias');
  assert.equal(campo(conferir([parcela('2026-05-04', 10)], parcela('2026-08-03', 10))), 'dias'); // nenhuma de 14
  assert.equal(campo(conferir([parcela('2026-05-04', 14)], parcela('2026-05-10', 16))), 'data_inicio');
  const duas = [parcela('2026-05-04', 14), parcela('2026-07-06', 6)];
  assert.equal(campo(conferir(duas, parcela('2026-09-07', 5))), 'dias'); // 3ª parcela precisa zerar
  assert.ok(conferir(duas, parcela('2026-09-07', 10)).registro);
});

test('quitado antes do sistema zera o saldo e some dos avisos', () => {
  const hoje = '2026-04-01';
  const [p] = periodos('2023-01-02', [], hoje);
  const { registro } = r.conferirLancamento(p, [], { data_inicio: null }, hoje);
  assert.equal(registro.dias, 30);
  assert.equal(periodos('2023-01-02', [registro], hoje)[0].situacao, 'quitado');
});

test('programadas além do prazo continuam avisando', () => {
  const [p] = periodos('2025-03-10', [parcela('2027-03-01', 30)], '2026-04-01');
  assert.equal(p.situacao, 'fora_do_prazo');
});

test('avisos vêm ordenados por urgência', () => {
  const pessoas = [
    { id: 1, nome: 'Nova', matricula: '1', setor: 'A', data_admissao: '2025-03-10' },
    { id: 2, nome: 'Antiga', matricula: '2', setor: 'A', data_admissao: '2023-01-02' },
  ];
  const avisos = r.montarAvisos(pessoas, [], '2026-04-01');
  assert.equal(avisos[0].nome, 'Antiga');
  assert.equal(avisos[0].situacao, 'vencida');
  assert.match(avisos[0].titulo, /vencidas desde 02\/01\/2025/);
  assert.equal(avisos.at(-1).situacao, 'a_programar');
});
