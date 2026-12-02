const { test } = require('node:test');
const assert = require('node:assert/strict');
const a = require('../src/assistente/interpretar');

const pessoas = [
  { id: 1, matricula: '0001', nome: 'Ana Souza' },
  { id: 2, matricula: '0002', nome: 'Ana Lima' },
  { id: 3, matricula: 'T-9', nome: 'Carlos dos Santos' },
];
const setores = ['Produção', 'Recursos Humanos'];
const intencao = (p) => a.detectarIntencao(p, {
  temPessoa: a.acharPessoas(p, pessoas).length > 0,
  filtros: a.acharFiltros(p, setores),
});

test('acha a pessoa pelo nome ou matrícula; empate devolve todas', () => {
  assert.deepEqual(a.acharPessoas('matrícula do Carlos', pessoas).map((p) => p.id), [3]);
  assert.deepEqual(a.acharPessoas('férias da Ana', pessoas).map((p) => p.id), [1, 2]);
  assert.deepEqual(a.acharPessoas('férias da Ana Lima', pessoas).map((p) => p.id), [2]);
  assert.deepEqual(a.acharPessoas('quem é a matrícula 0002?', pessoas).map((p) => p.id), [2]);
  assert.deepEqual(a.acharPessoas('dados dos terceirizados', pessoas), []);
});

test('entende as perguntas comuns', () => {
  assert.equal(intencao('Qual a matrícula do contrato do terceirizado Carlos?'), 'dados');
  assert.equal(intencao('Quando vencem as férias da Ana Lima?'), 'ferias');
  assert.equal(intencao('Quem está de férias?'), 'lista');
  assert.equal(intencao('Quantos terceirizados na Produção?'), 'contagem');
  assert.equal(intencao('Quantas faltas o Carlos teve?'), 'ocorrencias');
  assert.equal(intencao('Quais documentos do Carlos?'), 'documentos');
  assert.equal(intencao('Tem boleto para vencer?'), 'pagamentos');
  assert.equal(intencao('Algum CA vencendo?'), 'epi');
  assert.equal(intencao('Qual o salário da Ana Lima?'), 'salario');
  assert.equal(intencao('me conta uma piada'), null);
});

test('reconhece filtros', () => {
  assert.deepEqual(a.acharFiltros('estagiários ativos de recursos humanos', setores), {
    vinculo: 'estagio', status: 'ativo', setor: 'Recursos Humanos',
  });
});
