const { test } = require('node:test');
const assert = require('node:assert/strict');
const a = require('../src/documentos/analise');

const pessoas = [
  { id: 1, matricula: '1', nome: 'Heron Silva' },
  { id: 2, matricula: '2', nome: 'Ana Souza' },
  { id: 3, matricula: '3', nome: 'Ana Lima' },
];
const hoje = '2026-11-29';

test('tipo: o conteúdo vale mais que o nome do arquivo', () => {
  assert.equal(a.detectarTipo('ASO Heron.pdf', ''), 'aso');
  assert.equal(a.detectarTipo('scan001.pdf', 'ATESTADO DE SAÚDE OCUPACIONAL'), 'aso');
  assert.equal(a.detectarTipo('contrato heron.pdf', 'ATESTADO DE SAÚDE OCUPACIONAL emitido hoje'), 'aso');
  assert.equal(a.detectarTipo('scan.pdf', 'Atestado médico. Apresentar o contrato.'), 'atestado');
  assert.equal(a.detectarTipo('scan.pdf', 'texto qualquer'), null);
  // palavra solta lá no meio do texto não define o tipo
  assert.equal(a.detectarTipo('scan.pdf', `${'palavra '.repeat(200)} contrato`), null);
  assert.equal(a.detectarTipo('scan.pdf', 'NOTA FISCAL DE SERVIÇOS'), 'nota_fiscal');
});

test('data: ignora nascimento e cai no nome do arquivo ou no recebimento', () => {
  const doc = a.detectarData('x.pdf', 'Nascimento: 01/02/1995  Emitido em 27/11/2026', hoje);
  assert.deepEqual(doc, { data: '2026-11-27', origem: 'documento' });
  assert.deepEqual(a.detectarData('aso_05-03-26.pdf', '', hoje), { data: '2026-03-05', origem: 'arquivo' });
  assert.deepEqual(a.detectarData('aso.pdf', '31/02/2026', hoje), { data: hoje, origem: 'recebimento' });
});

test('CID e colaborador: o nome escrito no documento vale mais que o do arquivo', () => {
  assert.equal(a.detectarCid('x.pdf', 'Diagnóstico CID-10: M54.5'), 'M54.5');
  assert.equal(a.detectarCid('x.pdf', 'cidade B12'), null);
  assert.equal(a.acharColaborador('aso heron.pdf', '', pessoas).id, 1);
  assert.equal(a.acharColaborador('aso ana.pdf', '', pessoas), null);
  assert.equal(a.acharColaborador('aso ana.pdf', 'Paciente: Ana Lima', pessoas).id, 3);
  assert.equal(a.acharColaborador('x.pdf', 'Heron Silva e Ana Souza', pessoas), null);
  // nome em maiúsculas, com outro rótulo logo depois
  assert.equal(a.acharColaborador('x.pdf', 'Funcionário: HERON SILVA CPF 123.456.789-00', pessoas).id, 1);
  // o documento cita alguém que não está cadastrado: o nome do arquivo não decide
  assert.equal(a.acharColaborador('aso heron.pdf', 'Paciente: Maria Oliveira', pessoas), null);
  assert.deepEqual(a.nomesRotulados('Nome completo: MARIA DA SILVA\nCPF 1'), ['Maria da Silva']);
  assert.deepEqual(a.nomesRotulados('Nome: Maria'), []);
});

test('título vem do conteúdo, sem números nem nomes cadastrados', () => {
  const texto = 'Prefeitura Municipal\nCONTRATO DE PRESTAÇÃO DE SERVIÇOS Nº 12/2026\nEmitido em 01/01/2026';
  assert.equal(a.tituloDoTexto(texto), 'contrato de prestação de serviços');
  assert.equal(a.tituloDoTexto('Relação de materiais\nDescrição'), 'relação de materiais');
  assert.equal(a.tituloDoTexto('Contrato de Ana Souza', pessoas), 'contrato');
  assert.equal(a.tituloDoTexto('Registro 03/03/2025'), null);
  assert.equal(a.tituloDoTexto(''), null);
  assert.equal(a.beneficiarioDoBoleto('Beneficiário: Prefeitura Municipal CNPJ 12.345.678/0001-90'), 'prefeitura municipal');
  assert.equal(a.beneficiarioDoBoleto('sem rótulo'), null);
});

test('novo funcionário: sugere o cadastro a partir do documento', () => {
  const ficha = 'FICHA DE REGISTRO\nNome: MARIA DA SILVA SANTOS\nCargo: Auxiliar Administrativo\nSetor: Financeiro\n'
    + 'Data de admissão: 10/03/2026\nContrato de trabalho CLT\nmaria@empresa.test';
  assert.deepEqual(a.dadosDeAdmissao(ficha), {
    nome: 'Maria da Silva Santos',
    data_admissao: '2026-03-10',
    cargo: 'Auxiliar Administrativo',
    setor: 'Financeiro',
    vinculo: 'clt',
    matricula: null,
    email: 'maria@empresa.test',
  });
  assert.equal(a.dadosDeAdmissao('Matrícula: 4521\nTermo de estágio').matricula, '4521');
  assert.equal(a.dadosDeAdmissao('Termo de estágio').vinculo, 'estagio');
  assert.equal(a.dadosDeAdmissao('nada útil aqui').nome, null);
});

test('nome e pasta padronizados: pessoa, empresa e correção', () => {
  const base = { colaboradores: pessoas, data: '2026-11-27', nomeOriginal: 'Scan 1.pdf', extensao: 'pdf' };
  const aso = a.montarDestino({ ...base, tipo: 'aso', colaborador: pessoas[0], cid: 'J11' });
  assert.equal(aso.nome, 'aso_heron_27_11_26_cid_j11.pdf');
  assert.equal(aso.pasta, 'colaboradores/1_heron_silva/profissional/saude/11_26');
  assert.equal(a.montarDestino({ ...base, tipo: 'contrato', colaborador: pessoas[1] }).nome, 'contrato_ana_souza_27_11_26.pdf');
  const rg = a.montarDestino({ ...base, tipo: 'identificacao', colaborador: pessoas[0] });
  assert.equal(rg.pasta, 'colaboradores/1_heron_silva/pessoal/identificacao/11_26');
  assert.deepEqual(a.pastasDaPessoa(pessoas[0]), [
    'colaboradores/1_heron_silva/profissional', 'colaboradores/1_heron_silva/pessoal', 'colaboradores/1_heron_silva/dependentes',
  ]);

  // empresa: o nome vem do título do conteúdo, nunca do arquivo enviado
  const contrato = a.montarDestino({ ...base, tipo: 'documento_empresa', colaborador: null, titulo: 'contrato de prestação de serviços' });
  assert.equal(contrato.pasta, 'empresa/documentos/11_26');
  assert.equal(contrato.nome, 'contrato_de_prestacao_de_servicos_27_11_26.pdf');
  assert.equal(a.montarDestino({ ...base, tipo: 'documento_empresa', colaborador: null }).nome, 'documento_27_11_26.pdf');
  const boleto = a.montarDestino({ ...base, tipo: 'boleto', colaborador: null, titulo: 'prefeitura municipal' });
  assert.equal(boleto.pasta, 'empresa/boletos/11_26');
  assert.equal(boleto.nome, 'boleto_prefeitura_municipal_27_11_26.pdf');

  // dúvida: título do conteúdo; só sem ele, o nome enviado
  const comTitulo = a.montarDestino({ ...base, tipo: null, colaborador: null, titulo: 'ficha de vacina' });
  assert.equal(comTitulo.pasta, 'correcao/11_26');
  assert.equal(comTitulo.nome, 'ficha_de_vacina_27_11_26.pdf');
  const correcao = a.montarDestino({ ...base, tipo: null, colaborador: null, nomeOriginal: '../../Minha Nota.pdf' });
  assert.equal(correcao.nome, 'minha_nota_27_11_26.pdf');
  // tipo de pessoa sem pessoa identificada também vai para correção
  assert.equal(a.montarDestino({ ...base, tipo: 'aso', colaborador: null }).area, 'correcao');
});

// Layouts de documentos pessoais com dados inventados: o nome vem antes ou depois do rótulo e há nomes de pais no texto
const TITULO = `REPÚBLICA FEDERATIVA DO BRASIL
JUSTIÇA ELEITORAL
TÍTULO ELEITORAL
LUCIA MARIA PEREIRA
JOSE CARLOS SOUZA
FILIAÇÃO
ANA SOUZA
NOME DO ELEITOR
05/04/1990
DATA DE NASCIMENTO
111111111111
INSCRIÇÃO
10/05/2022
DATA DE EMISSÃO
CURITIBA / PR
MUNICÍPIO / UF`;
const CTPS = `Carteira de Trabalho Digital
Data de emissão: 03/11/2026
Dados Pessoais
Nome civil
CPF
HERON SILVA
111.111.111-11
Data de nascimento
01/02/1990
Nacionalidade
Brasileira
LUCIA MARIA PEREIRA
Nome da mãe
Contratos de trabalho`;
const FATURA = `Segunda Via
DANF3E - DOCUMENTO AUXILIAR DA
NOTA FISCAL ELETRÔNICA DE ENERGIA ELÉTRICA
Companhia de Energia Exemplo S.A.
R Exemplo Um, 100 - Bairro
CEP: 80000-000 - Curitiba - PR
05/09/2026 10/10/2026 R$99,90
Nome: ANA SOUZA
Endereço: R Porto Exemplo, 321 - Ap 12 A -
Costeira
CEP: 83000-111
Cidade: Sao Jose dos Pinhais - Estado: PR
CPF: ***.***.*11-11
NOTA FISCAL No. 123 - SÉRIE 1 / DATA DE EMISSÃO: 06/10/2026`;
const CNH = `Documento assinado com certificado digital em conformidade
com a Medida Provisória. Assinador Serpro.
REPÚBLICA FEDERATIVA DO BRASIL
MINISTÉRIO DOS TRANSPORTES
SECRETARIA NACIONAL DE TRÂNSITO - SENATRAN`;

test('documentos pessoais: tipo, dono, data e endereço', () => {
  assert.equal(a.detectarTipo('x.pdf', TITULO), 'titulo_eleitoral');
  assert.equal(a.detectarTipo('x.pdf', CTPS), 'ctps');
  assert.equal(a.detectarTipo('x.pdf', FATURA), 'residencia'); // e não "nota fiscal" da empresa
  assert.equal(a.detectarTipo('x.pdf', CNH), 'identificacao'); // e não "certificado"
  assert.equal(a.detectarTipo('CTPSContratosDigitais_1.pdf', ''), 'ctps');

  assert.equal(a.titularDoDocumento(TITULO), 'Ana Souza'); // não os pais, que vêm antes de FILIAÇÃO
  assert.equal(a.titularDoDocumento(CTPS), 'Heron Silva'); // não a mãe
  assert.equal(a.titularDoDocumento(FATURA), 'Ana Souza');
  assert.equal(a.titularDoDocumento(CNH), null);

  // a data é a de emissão, não a de nascimento nem a de vencimento
  assert.equal(a.detectarData('x.pdf', TITULO, hoje).data, '2022-05-10');
  assert.equal(a.detectarData('x.pdf', CTPS, hoje).data, '2026-11-03');
  assert.equal(a.detectarData('x.pdf', FATURA, hoje).data, '2026-10-06');

  assert.deepEqual(a.enderecoDoComprovante(FATURA), {
    logradouro: 'R Porto Exemplo, 321 - Ap 12 A - Costeira', cep: '83000-111', cidade: 'Sao Jose dos Pinhais', uf: 'PR',
  });
  assert.equal(a.enderecoDoComprovante(CTPS), null);
  assert.equal(a.mesmaPessoa('Ana Maria Souza', 'ANA SOUZA'), true);
  assert.equal(a.mesmaPessoa('Ana Souza', 'Ana Lima'), false);
});

test('documentos pessoais: o dono vem do conteúdo, nunca de um familiar citado', () => {
  const gente = [
    { id: 1, matricula: '1', nome: 'Heron Silva' },
    { id: 2, matricula: '2', nome: 'Lucia Maria Pereira' }, // mãe de Heron na carteira e mãe de Ana no título
    { id: 3, matricula: '3', nome: 'Jose Carlos Souza' }, // pai citado no título
    { id: 4, matricula: '4', nome: 'Ana Souza' },
  ];
  assert.equal(a.acharColaborador('scan.pdf', CTPS, gente).id, 1);
  assert.equal(a.acharColaborador('scan.pdf', TITULO, gente).id, 4);
  // dona do título não cadastrada: não cai em um dos pais citados
  assert.equal(a.acharColaborador('scan.pdf', TITULO, gente.slice(0, 3)), null);
  assert.equal(a.dadosDeAdmissao(CTPS).nome, 'Heron Silva');
  assert.equal(a.dadosDeAdmissao(CTPS).vinculo, 'clt');

  const c = a.montarDestino({ tipo: 'ctps', colaborador: gente[0], colaboradores: gente, data: '2026-11-03', nomeOriginal: 'x.pdf', extensao: 'pdf' });
  assert.equal(c.pasta, 'colaboradores/1_heron_silva/pessoal/carteira_trabalho/11_26');
  assert.equal(c.nome, 'ctps_heron_03_11_26.pdf');
  const t = a.montarDestino({ tipo: 'titulo_eleitoral', colaborador: gente[3], colaboradores: gente, data: '2022-05-10', nomeOriginal: 'x.pdf', extensao: 'pdf' });
  assert.equal(t.pasta, 'colaboradores/4_ana_souza/pessoal/identificacao/05_22');
});

// Fichas em tabela (rótulo e valor na mesma linha, sem dois-pontos) e títulos de seção parecidos com rótulos
const CABECA = 'EMPRESA EXEMPLO\nRECURSOS HUMANOS E DEPARTAMENTO PESSOAL';
const FICHA_REGISTRO = `${CABECA}
DOCUMENTO 01 – FICHA DE REGISTRO DE EMPREGADO
Nº DA FICHA: 120 EMISSÃO: 20/11/2026
1. DADOS PESSOAIS DO EMPREGADO
Nome completo Joao Pedro Lima
CPF 111.111.111-11
E-mail joao.lima@example.com
4. DADOS DO CONTRATO DE TRABALHO
Matrícula 120
Admissão 01/12/2026
Cargo Auxiliar de Logística
Departamento Logística / Operações
Regime CLT`;
const FICHA_EPI = `${CABECA}
DOCUMENTO 02 – FICHA DE ENTREGA E CONTROLE DE EPI
Nº DA FICHA: 120 EMISSÃO: 20/11/2026
2. IDENTIFICAÇÃO DO TRABALHADOR
Nome Joao Pedro Lima
Cargo Auxiliar de Logística`;
const ASO_EM_BRANCO = `${CABECA}
DOCUMENTO 03 – ATESTADO DE SAÚDE OCUPACIONAL (ASO)
Nº DA FICHA: 120 EMISSÃO: 20/11/2026
2. IDENTIFICAÇÃO DO TRABALHADOR
Nome Joao Pedro Lima
( ) APTO para a função ( ) INAPTO para a função
Nome do médico ____________________
Data do exame ____/____/______`;

test('fichas em tabela: tipo, nome, data e cadastro', () => {
  assert.equal(a.detectarTipo('x.pdf', FICHA_REGISTRO), 'ficha_registro');
  assert.equal(a.detectarTipo('x.pdf', FICHA_EPI), 'epi');
  assert.equal(a.detectarTipo('x.pdf', ASO_EM_BRANCO), 'aso');
  // o título de seção "DADOS PESSOAIS DO EMPREGADO" não vira rótulo
  assert.equal(a.titularDoDocumento(FICHA_REGISTRO), 'Joao Pedro Lima');
  assert.equal(a.titularDoDocumento(FICHA_EPI), 'Joao Pedro Lima');
  assert.equal(a.titularDoDocumento(ASO_EM_BRANCO), 'Joao Pedro Lima');
  assert.equal(a.detectarData('x.pdf', FICHA_REGISTRO, hoje).data, '2026-11-20');
  assert.deepEqual(a.dadosDeAdmissao(FICHA_REGISTRO), {
    nome: 'Joao Pedro Lima', data_admissao: '2026-12-01', cargo: 'Auxiliar de Logística', setor: 'Logística / Operações',
    vinculo: 'clt', matricula: '120', email: 'joao.lima@example.com',
  });
  // campo em branco não vira valor
  assert.deepEqual(a.nomesRotulados('Nome do médico ____________'), []);
  assert.deepEqual(a.lacunasDoAso(ASO_EM_BRANCO), ['data do exame', 'conclusão (apto ou inapto)', 'nome do médico']);
  assert.deepEqual(a.lacunasDoAso(ASO_EM_BRANCO.replace('( ) APTO', '( X ) APTO').replace(/Nome do médico _+/, 'Nome do médico Dr Silva')
    .replace(/Data do exame _+\/_+\/_+/, 'Data do exame 02/12/2026')), []);
});

test('máscara remove dados pessoais antes do envio à IA', () => {
  const texto = 'Paciente: Maria Oliveira. Heron Silva, CPF 123.456.789-00, rg 12.345.678-9, '
    + 'ana@empresa.test, (11) 98765-4321, CID: M54.5. Dr. Carlos Pereira';
  const saida = a.mascarar(texto, pessoas);
  for (const vazado of ['Maria', 'Oliveira', 'Heron', 'Silva', '123.456', '678', 'ana@', '98765', 'M54', 'Carlos', 'Pereira']) {
    assert.ok(!saida.includes(vazado), `vazou: ${vazado} em ${saida}`);
  }
});

test('aprendizado ignora números, nomes e nomes genéricos', () => {
  assert.equal(a.chaveDeAprendizado('Comprovante Vac 2026 Heron.pdf', pessoas), 'comprovante vac');
  assert.equal(a.chaveDeAprendizado('scan_001.pdf', pessoas), null);
});
