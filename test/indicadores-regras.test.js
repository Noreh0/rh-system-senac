const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calcular, mesesEntre } = require('../src/indicadores-regras');

const pessoa = (id, extra = {}) => ({
  id, setor: 'Produção', data_admissao: '2020-01-01', data_desligamento: null, motivo_desligamento: null, ...extra,
});

test('lista os meses atravessando o ano', () => {
  assert.deepEqual(mesesEntre('2025-11-15', '2026-02-01'), ['2025-11', '2025-12', '2026-01', '2026-02']);
});

test('afastamento é dividido entre os meses e cortado pelo período', () => {
  const r = calcular({
    colaboradores: [pessoa(1)],
    ocorrencias: [{ colaborador_id: 1, tipo: 'afastamento', data: '2026-01-30', dias: 5 }],
    de: '2026-02-01', ate: '2026-02-28',
  });
  assert.equal(r.total.afastamentos, 3);
  assert.equal(r.total.afastamentos_registros, 1);
  assert.equal(r.meses[0].afastamentos, 3);
});

test('horas extras, desligamentos e taxa por quadro médio', () => {
  const r = calcular({
    colaboradores: [
      pessoa(1), pessoa(2, { setor: 'RH' }), pessoa(3),
      pessoa(4, { data_desligamento: '2026-03-10', motivo_desligamento: 'pedido' }),
      pessoa(5, { data_admissao: '2026-03-02' }),
    ],
    ocorrencias: [
      { colaborador_id: 1, tipo: 'hora_extra', data: '2026-03-05', horas: '2.50' },
      { colaborador_id: 2, tipo: 'hora_extra', data: '2026-03-06', horas: '1.25' },
      { colaborador_id: 2, tipo: 'hora_extra', data: '2025-12-06', horas: '9' },
    ],
    de: '2026-03-01', ate: '2026-03-31',
  });
  assert.equal(r.total.horas_extras, 3.75);
  assert.equal(r.total.pedido, 1);
  assert.equal(r.total.desligamentos, 1);
  assert.equal(r.total.admissoes, 1);
  assert.equal(r.total.quadro_inicio, 4);
  assert.equal(r.total.quadro_fim, 4);
  assert.equal(r.total.taxa_desligamento, 25);
  assert.deepEqual(r.setores.map((s) => [s.setor, s.horas_extras]), [['Produção', 2.5], ['RH', 1.25]]);
});

test('sem ninguém no quadro, a taxa fica vazia', () => {
  const r = calcular({ colaboradores: [], ocorrencias: [], de: '2026-01-01', ate: '2026-01-31' });
  assert.equal(r.total.taxa_desligamento, null);
});
