const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../src/prazos-regras');
const boleto = require('../src/boleto');
const { linhaFicticia, pdfComTexto } = require('./ajuda-boleto');

test('mensal: respeita o dia original em meses curtos', () => {
  assert.equal(p.proximoMes('2027-01-31', 31), '2027-02-28');
  assert.equal(p.proximoMes('2027-02-28', 31), '2027-03-31');
  assert.equal(p.proximoMes('2026-12-05', 5), '2027-01-05');
});

test('urgência e título dos pagamentos', () => {
  const hoje = '2026-11-29';
  assert.equal(p.urgencia('2026-11-28', hoje), 'atrasado');
  assert.equal(p.urgencia('2026-11-29', hoje), 'hoje');
  assert.equal(p.urgencia('2026-12-06', hoje), 'semana');
  assert.equal(p.urgencia('2026-12-07', hoje), 'proximo');
  assert.equal(p.urgencia('2027-01-15', hoje), 'futuro');
  const a = p.avisoDePagamento({ titulo: 'Salários', vencimento: '2026-12-05' }, hoje);
  assert.equal(a.aviso, 'Salários vence em 6 dias (05/12/2026)');
  assert.match(a.observacao, /sábado/);
});

test('EPI: avisa troca e CA próximos, ignora os distantes', () => {
  const entrega = {
    id: 1, colaborador_id: 1, nome: 'Ana', ca_numero: '12345', equipamento: 'Protetor auricular',
    ca_validade: '2027-06-01', trocar_ate: '2026-12-10',
  };
  const avisos = p.avisosDeEpi([entrega, { ...entrega, id: 2, trocar_ate: null, ca_validade: '2026-11-01' }], '2026-11-29');
  assert.deepEqual(avisos.map((a) => [a.entrega_id, a.tipo, a.situacao]), [[2, 'ca', 'atrasado'], [1, 'troca', 'proximo']]);
});

test('boleto: vencimento e valor pela linha digitável', () => {
  // fator 1000 = 22/02/2025, quando o contador reiniciou
  const lido = boleto.lerLinhaDigitavel(linhaFicticia(1000, 15075), '2026-11-29');
  assert.equal(lido.vencimento, '2025-02-22');
  assert.equal(lido.valor, '150.75');
  assert.equal(boleto.lerLinhaDigitavel(linhaFicticia(9999, 1), '2025-01-10').vencimento, '2025-02-21');
});

test('boleto: rejeita dígito verificador errado', () => {
  const linha = linhaFicticia(1700, 100);
  const errada = linha.slice(0, 9) + ((Number(linha[9]) + 1) % 10) + linha.slice(10);
  assert.equal(boleto.lerLinhaDigitavel(errada, '2026-11-29'), null);
});

test('boleto: lê a linha formatada dentro de um PDF', async () => {
  const d = linhaFicticia(1700, 9990);
  const formatada = `${d.slice(0, 5)}.${d.slice(5, 10)} ${d.slice(10, 15)}.${d.slice(15, 21)} `
    + `${d.slice(21, 26)}.${d.slice(26, 32)} ${d[32]} ${d.slice(33)}`;
  const lido = await boleto.lerPdf(pdfComTexto(`Boleto ficticio ${formatada}`), '2026-11-29');
  assert.equal(lido.linha_digitavel, d);
  assert.equal(lido.valor, '99.90');
});
