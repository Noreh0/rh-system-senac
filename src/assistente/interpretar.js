// Entende a pergunta com regras locais. Funções puras, sem banco e sem rede.

const INTENCOES = {
  dados: 'dados cadastrais de um colaborador (matrícula, cargo, setor, admissão, vínculo)',
  ferias: 'férias de um colaborador ou férias a vencer',
  epi: 'equipamentos de proteção e validade de CA',
  ocorrencias: 'faltas, atestados, afastamentos e horas extras de um colaborador',
  documentos: 'documentos arquivados',
  pagamentos: 'boletos, salários e vencimentos pendentes',
  contagem: 'quantidade de colaboradores',
  lista: 'relação de colaboradores',
};

const normalizar = (texto) =>
  String(texto).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Pessoas citadas. Quem tem mais partes do nome na pergunta vence; empates voltam todos. */
function acharPessoas(pergunta, colaboradores) {
  const texto = ` ${normalizar(pergunta)} `;
  const porMatricula = texto.match(/ matricula (\w*\d\w*) /)?.[1];
  if (porMatricula) {
    const achados = colaboradores.filter((c) => normalizar(c.matricula) === porMatricula);
    if (achados.length) return achados;
  }
  const pontuados = colaboradores.map((c) => {
    const partes = normalizar(c.nome).split(' ').filter((p) => p.length > 2 && !['das', 'dos'].includes(p));
    return { c, pontos: partes.filter((p) => texto.includes(` ${p} `)).length };
  });
  const maximo = Math.max(0, ...pontuados.map((p) => p.pontos));
  return maximo ? pontuados.filter((p) => p.pontos === maximo).map((p) => p.c) : [];
}

function acharFiltros(pergunta, setores) {
  const texto = ` ${normalizar(pergunta)} `;
  const vinculos = [
    ['terceirizado', /terceiriz/], ['estagio', /estagi/], ['aprendiz', /aprendi[zc]/], ['pj', / pjs? /], ['clt', / clt /],
  ];
  const situacoes = [
    ['ferias', / (de|em) ferias /], ['afastado', /afastad/], ['desligado', /desligad|demitid/], ['ativo', / ativ[oa]s? /],
  ];
  return {
    vinculo: vinculos.find(([, r]) => r.test(texto))?.[0] ?? null,
    status: situacoes.find(([, r]) => r.test(texto))?.[0] ?? null,
    // o nome de setor mais longo primeiro, para não confundir "RH" com um trecho maior
    setor: [...setores].sort((a, b) => b.length - a.length).find((s) => texto.includes(` ${normalizar(s)} `)) ?? null,
  };
}

/** Devolve a intenção ou null quando as regras não entendem. */
function detectarIntencao(pergunta, { temPessoa, filtros }) {
  const t = ` ${normalizar(pergunta)} `;
  const conta = / quant[oa]s? /.test(t);
  const relaciona = / quem | list[ae] | liste | quais (sao )?(os |as )?(colaborador|funcionari|pessoa|terceiriz|estagi)/.test(t);

  if (/ salario | remuneracao | quanto ganha /.test(t) && temPessoa) return 'salario';
  if (temPessoa && / matricula | cargo | funcao | setor | admissao | admitid| e mail | email | vinculo | situacao | dados /.test(t)) return 'dados';
  // "quem está de férias" é sobre o quadro, não sobre prazos de férias
  if (!temPessoa && (conta || relaciona) && (filtros.status || filtros.vinculo || filtros.setor || / colaborador| funcionari| pessoa/.test(t))) {
    return conta ? 'contagem' : 'lista';
  }
  if (/ ferias /.test(t)) return 'ferias';
  if (/ epi | epis | ca | equipamento/.test(t)) return 'epi';
  if (/ documento| arquivo| aso | contrato| certificado| holerite/.test(t)) return 'documentos';
  if (/ falta| atestado| afastament| hora extra| horas extra/.test(t)) return 'ocorrencias';
  if (/ boleto| pagament| salario| vencimento| vence /.test(t)) return 'pagamentos';
  if (conta) return 'contagem';
  if (relaciona) return 'lista';
  return null;
}

module.exports = { INTENCOES, normalizar, acharPessoas, acharFiltros, detectarIntencao };
