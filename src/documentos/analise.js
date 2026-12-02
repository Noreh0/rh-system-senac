// Análise local de documentos: tipo, pessoa, data, CID, título, nome e pasta.
// O conteúdo vale mais que o nome do arquivo. Funções puras, sem banco e sem rede.

// A ordem desempata quando duas palavras-chave aparecem na mesma posição.
const TIPOS = {
  aso: { rotulo: 'ASO', area: 'profissional', pasta: 'saude', chaves: [/atestado de saude ocupacional/, /\baso\b/] },
  atestado: { rotulo: 'Atestado', area: 'profissional', pasta: 'saude', chaves: [/\batestado\b/] },
  ficha_registro: { rotulo: 'Ficha de registro', area: 'profissional', pasta: 'registros', chaves: [/ficha de registro/, /registro de empregado/] },
  contrato: { rotulo: 'Contrato', area: 'profissional', pasta: 'contratos', chaves: [/\bcontrato\b/] },
  holerite: { rotulo: 'Holerite', area: 'profissional', pasta: 'holerites', chaves: [/holerite/, /contracheque/, /recibo de pagamento/] },
  certificado: { rotulo: 'Certificado', area: 'profissional', pasta: 'certificados', chaves: [/certificado/, /\bdiploma\b/] },
  epi: { rotulo: 'Ficha de EPI', area: 'profissional', pasta: 'epi', chaves: [/ficha de epi/, /entrega de epi/, /controle de epi/, /equipamentos? de protecao individual/] },
  ferias: { rotulo: 'Férias', area: 'profissional', pasta: 'ferias', chaves: [/aviso de ferias/, /recibo de ferias/, /\bferias\b/] },
  rescisao: { rotulo: 'Rescisão', area: 'profissional', pasta: 'rescisoes', chaves: [/rescisao/, /\btrct\b/] },
  identificacao: {
    rotulo: 'Identificação pessoal', area: 'pessoal', pasta: 'identificacao',
    chaves: [/carteira de identidade/, /carteira nacional de habilitacao/, /\bsenatran\b/, /registro geral/],
    noNome: [/\brg\b/, /\bcpf\b/, /\bcnh\b/],
  },
  ctps: { rotulo: 'Carteira de trabalho', area: 'pessoal', pasta: 'carteira_trabalho', chaves: [/carteira de trabalho/], noNome: [/ctps/] },
  titulo_eleitoral: { rotulo: 'Título de eleitor', area: 'pessoal', pasta: 'identificacao', chaves: [/titulo eleitoral/, /titulo de eleitor/] },
  residencia: {
    rotulo: 'Comprovante de residência', area: 'pessoal', pasta: 'residencia',
    // faturas de energia, água e gás servem de comprovante; vêm antes de "nota fiscal" na ordem de desempate
    chaves: [
      /comprovante de residencia/, /comprovante de endereco/, /\bdanf3e\b/, /nota fiscal (?:fatura )?(?:eletronica )?de energia eletrica/,
      /fatura de (?:energia|agua|gas|servicos? de agua)/, /conta de (?:luz|agua|energia|gas)/,
    ],
  },
  dependente: { rotulo: 'Documento de dependente', area: 'dependentes', pasta: 'documentos', chaves: [/certidao de nascimento/, /(carteira|caderneta) de vacinacao/], noNome: [/\bdependente\b/] },
  boleto: { rotulo: 'Boleto', area: 'empresa', pasta: 'boletos', semColaborador: true, chaves: [/\bboleto\b/] },
  nota_fiscal: { rotulo: 'Nota fiscal', area: 'empresa', pasta: 'notas_fiscais', semColaborador: true, chaves: [/nota fiscal/, /\bdanfe\b/] },
  certidao: { rotulo: 'Certidão da empresa', area: 'empresa', pasta: 'certidoes', semColaborador: true, chaves: [/certidao negativa/, /certidao de regularidade/] },
  // Só por escolha do envio "Documentos da empresa": não há palavra-chave que a identifique
  documento_empresa: { rotulo: 'Documento da empresa', area: 'empresa', pasta: 'documentos', semColaborador: true, chaves: [] },
};
const AREAS = ['profissional', 'pessoal', 'dependentes', 'empresa'];
const SAUDE = ['aso', 'atestado'];
const CABECALHO = 800; // o título de um documento está no começo; mais adiante há menções soltas
const CONECTORES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

const normalizar = (texto) =>
  String(texto).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** Palavras separadas por um espaço, sem pontuação: base das comparações. */
const palavras = (texto) => normalizar(texto).replace(/[^a-z0-9]+/g, ' ').trim();
const slug = (texto) => palavras(texto).replace(/ /g, '_').slice(0, 60);
const semExtensao = (nome) => nome.replace(/\.[^.]+$/, '');

/** Tipo pelo conteúdo (palavra-chave que aparece primeiro no começo); sem texto, pelo nome do arquivo. */
function detectarTipo(nomeArquivo, texto) {
  // "Assinado com certificado digital" é só a assinatura do documento (CNH digital, por exemplo), não um certificado
  const corpo = palavras(texto).replace(/certificado digital/g, 'assinatura digital').slice(0, CABECALHO);
  let melhor = null;
  for (const [tipo, t] of Object.entries(TIPOS)) {
    for (const r of t.chaves) {
      const posicao = corpo.search(r);
      if (posicao >= 0 && (!melhor || posicao < melhor.posicao)) melhor = { tipo, posicao };
    }
  }
  if (melhor) return melhor.tipo;

  const nome = palavras(semExtensao(nomeArquivo));
  for (const [tipo, t] of Object.entries(TIPOS)) {
    if ([...t.chaves, ...(t.noNome ?? [])].some((r) => r.test(nome))) return tipo;
  }
  return null;
}

/** Chave usada para aprender com correções: o nome do arquivo sem números nem nomes de pessoas. */
function chaveDeAprendizado(nomeArquivo, colaboradores) {
  const nomes = new Set(colaboradores.flatMap((c) => palavras(c.nome).split(' ')));
  const chave = palavras(semExtensao(nomeArquivo))
    .split(' ')
    .filter((p) => p.length > 1 && !/\d/.test(p) && !nomes.has(p))
    .join(' ');
  // Nomes genéricos não ensinam nada
  const generico = /^(scan|img|imagem|documento|doc|arquivo|digitalizado|digitalizar|foto|whatsapp image|at)( |$)/.test(chave);
  return chave.length >= 4 && !generico ? chave.slice(0, 120) : null;
}

function dataIso(dia, mes, ano) {
  const a = ano.length === 2 ? `20${ano}` : ano;
  const iso = `${a}-${mes}-${dia}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}

/** Data do documento; senão a do nome do arquivo; senão a do recebimento. */
function detectarData(nomeArquivo, texto, hoje) {
  const plausivel = (d) => d && d >= '1990-01-01' && d <= hoje;
  const corpo = normalizar(texto);
  // O rótulo vem antes ou depois do valor, conforme o documento ("Data de emissão: 01/01/2026" ou "01/01/2026 / DATA DE EMISSÃO")
  const candidatas = [...corpo.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4})\b/g)].map((m) => ({
    iso: dataIso(m[1], m[2], m[3]),
    antes: corpo.slice(Math.max(0, m.index - 30), m.index),
    depois: corpo.slice(m.index + m[0].length, m.index + m[0].length + 25),
  })).filter(({ antes, depois }) => !/nasc|validade|valido|vencimento/.test(antes) && !/^\s*(data de )?(nasc|validade|vencimento)/.test(depois));
  const emissao = candidatas.find(({ iso, antes, depois }) => plausivel(iso) && (/emiss/.test(antes.slice(-20)) || /^\s*data de emiss/.test(depois)));
  if (emissao) return { data: emissao.iso, origem: 'documento' };
  for (const { iso } of candidatas) if (plausivel(iso)) return { data: iso, origem: 'documento' };
  const noNome = nomeArquivo.match(/(?<!\d)(\d{2})[-_. ](\d{2})[-_. ](\d{4}|\d{2})(?!\d)/);
  const d = noNome && dataIso(noNome[1], noNome[2], noNome[3]);
  if (plausivel(d)) return { data: d, origem: 'arquivo' };
  return { data: hoje, origem: 'recebimento' };
}

function detectarCid(nomeArquivo, texto) {
  const padrao = /\bcid(?:[\s_-]*10)?[\s_:-]*([a-tv-z]\d{2}(?:\.\d)?)(?![a-z0-9])/;
  const achado = normalizar(texto).match(padrao) ?? normalizar(nomeArquivo).match(padrao);
  return achado ? achado[1].toUpperCase() : null;
}

/** Resto do texto depois de cada rótulo ("Nome:", "Paciente:"...). Compara em minúsculas, devolve o original. */
function depoisDeRotulos(texto, rotulos, { quebra = true } = {}) {
  const original = String(texto);
  const sombra = original.toLowerCase();
  // Duas formas: "Rótulo:" (ou rótulo sozinho na linha) e, em fichas de tabela, rótulo no começo da linha seguido do valor
  const padrao = new RegExp(
    `(?<![\\p{L}])(?:${rotulos})(?:[ \\t]*(?:${quebra ? ':|\\n' : ':'})[ \\t]*\\n?[ \\t]*|(?<=(?:^|\\n)[ \\t]*(?:${rotulos}))[ \\t]+(?=[^\\s_]))`,
    'gu',
  );
  return [...sombra.matchAll(padrao)].map((m) => original.slice(m.index + m[0].length));
}

const ROTULOS_DE_NOME = 'nome(?: completo)?(?: d[oa] (?:colaborador|empregad[oa]|funcion[aá]ri[oa]|trabalhador|paciente))?';
// Papéis também aparecem como título de seção ("DADOS DO EMPREGADO"); por isso só valem com dois-pontos ou no começo da linha
const ROTULOS_DE_PAPEL = 'paciente|colaborador|empregad[oa]|funcion[aá]ri[oa]|trabalhador';
// Outros rótulos que costumam vir logo depois do nome, na mesma linha
const PARA_NO_NOME = new Set(['cpf', 'rg', 'cnh', 'ctps', 'pis', 'matricula', 'cargo', 'funcao', 'setor', 'data', 'nascimento',
  'idade', 'sexo', 'admissao', 'cnpj', 'empresa', 'cid', 'crm', 'telefone', 'email']);
const SEQUENCIA_DE_NOME = /^\p{Lu}[\p{L}'.-]*(?:[ \t]+(?:\p{Lu}[\p{L}'.-]*|d[aeo]s?(?=[ \t])|e(?=[ \t])))*/u;

const paraTitulo = (texto) => texto
  .split(/\s+/)
  .map((p, i) => (i && CONECTORES.has(p.toLowerCase()) ? p.toLowerCase() : p[0].toUpperCase() + p.slice(1).toLowerCase()))
  .join(' ');

/** Nomes de pessoa escritos depois de rótulos como "Nome:" ou "Paciente:", com pelo menos dois nomes. */
function nomesRotulados(texto) {
  const saida = [];
  const restos = [...depoisDeRotulos(texto, ROTULOS_DE_NOME), ...depoisDeRotulos(texto, ROTULOS_DE_PAPEL, { quebra: false })];
  for (const resto of restos) {
    const achado = resto.match(SEQUENCIA_DE_NOME)?.[0];
    if (!achado) continue;
    const tokens = [];
    for (const token of achado.split(/[ \t]+/)) {
      if (PARA_NO_NOME.has(normalizar(token).replace(/[^a-z]/g, ''))) break;
      tokens.push(token);
    }
    while (tokens.length && CONECTORES.has(tokens.at(-1).toLowerCase())) tokens.pop();
    if (tokens.filter((t) => !CONECTORES.has(t.toLowerCase())).length < 2) continue;
    const nome = tokens.join(' ').replace(/[.,;-]+$/, '');
    saida.push(nome === nome.toUpperCase() ? paraTitulo(nome) : nome);
  }
  return saida;
}

/**
 * Dono do documento nos formatos conhecidos, onde o nome pode vir antes ou depois do rótulo e
 * os nomes dos pais aparecem no mesmo texto (título de eleitor, carteira de trabalho digital).
 */
function titularDeFormato(texto) {
  const linhas = String(texto).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const norm = linhas.map((l) => palavras(l));
  const pareceNome = (l) => {
    const tokens = l.split(/\s+/);
    return tokens.length >= 2 && tokens.length <= 8 && tokens.every((t) => /^\p{L}[\p{L}'.-]*$/u.test(t))
      && tokens.filter((t) => !CONECTORES.has(t.toLowerCase())).length >= 2 && !/^nome\b/i.test(normalizar(l));
  };
  const formatar = (nome) => (nome === nome.toUpperCase() ? paraTitulo(nome) : nome);

  // Título de eleitor: o nome do eleitor vem na linha anterior ao rótulo
  const iEleitor = norm.indexOf('nome do eleitor');
  if (iEleitor > 0 && pareceNome(linhas[iEleitor - 1])) return formatar(linhas[iEleitor - 1]);

  // Carteira de trabalho digital: entre "Nome civil" e "Data de nascimento", menos o nome de quem vem antes de "Nome da mãe/pai"
  const iCivil = norm.indexOf('nome civil');
  if (iCivil >= 0) {
    const fim = norm.findIndex((n, i) => i > iCivil && n === 'data de nascimento');
    for (let i = iCivil + 1; i < (fim < 0 ? Math.min(linhas.length, iCivil + 8) : fim); i += 1) {
      const familiar = /^nome d[ao] (mae|pai)$/.test(norm[i + 1] ?? '');
      if (pareceNome(linhas[i]) && !familiar) return formatar(linhas[i]);
    }
  }
  return null;
}

const titularDoDocumento = (texto) => titularDeFormato(texto) ?? nomesRotulados(texto)[0] ?? null;

/**
 * O que falta preencher num ASO (modelo em branco ou incompleto): data do exame, conclusão e médico.
 * Só olha os campos que o documento traz; devolve a lista do que está vazio.
 */
function lacunasDoAso(texto) {
  const sombra = normalizar(texto);
  const lacunas = [];
  if (/data do exame[ \t]*_/.test(sombra)) lacunas.push('data do exame');
  if (/apto para a funcao/.test(sombra) && !/\(\s*x\s*\)\s*(?:in)?apto/.test(sombra)) lacunas.push('conclusão (apto ou inapto)');
  if (/nome do medico[ \t]*_/.test(sombra)) lacunas.push('nome do médico');
  return lacunas;
}

/** Endereço de um comprovante de residência, só para a pessoa conferir (não é guardado). */
function enderecoDoComprovante(texto) {
  const [resto] = depoisDeRotulos(texto, 'endere[cç]o');
  if (!resto) return null;
  const partes = [];
  for (const linha of resto.split(/\r?\n/).slice(0, 3)) {
    if (/^\s*(cep|cidade|estado|cpf|nota fiscal)\b/i.test(linha)) break;
    partes.push(linha.trim());
  }
  const logradouro = partes.join(' ').replace(/[\s-]+$/, '').trim();
  if (!logradouro) return null;
  const cep = resto.match(/cep:?[ \t]*(\d{5}-?\d{3})/i)?.[1] ?? null;
  const cidade = resto.match(/cidade:?[ \t]*([^\n]+?)[ \t]*-[ \t]*estado:?[ \t]*([A-Za-z]{2})\b/i);
  return { logradouro, cep, cidade: cidade?.[1] ?? null, uf: cidade?.[2]?.toUpperCase() ?? null };
}

/** Mesma pessoa? Basta coincidirem o primeiro e o último nome (os do meio costumam variar entre documentos). */
function mesmaPessoa(nomeA, nomeB) {
  const a = palavras(nomeA).split(' ').filter((p) => !CONECTORES.has(p));
  const b = palavras(nomeB).split(' ').filter((p) => !CONECTORES.has(p));
  return a.length > 1 && b.length > 1 && a[0] === b[0] && a.at(-1) === b.at(-1);
}

/**
 * Quem é a pessoa do documento. O nome escrito no conteúdo vale mais que o do arquivo.
 * Só devolve alguém quando há um único candidato; na dúvida, vai para correção.
 */
function acharColaborador(nomeArquivo, texto, colaboradores) {
  const partes = (c) => palavras(c.nome).split(' ');
  const completo = (c) => ` ${palavras(c.nome)} `;
  const primeiroEUltimo = (c) => ` ${partes(c)[0]} ${partes(c).at(-1)} `;
  const primeiro = (c) => ` ${partes(c)[0]} `;

  const formato = titularDeFormato(texto);
  const rotulados = formato ? [formato] : nomesRotulados(texto);
  if (rotulados.length) {
    for (const nome of rotulados) {
      const alvo = new Set(palavras(nome).split(' '));
      const iguais = colaboradores.filter((c) => partes(c).length === alvo.size && partes(c).every((p) => alvo.has(p)));
      if (iguais.length === 1) return iguais[0];
      const compativeis = colaboradores.filter((c) => partes(c).length > 1 && alvo.has(partes(c)[0]) && alvo.has(partes(c).at(-1)));
      if (compativeis.length === 1) return compativeis[0];
    }
    return null; // o documento nomeia alguém que não está cadastrado (ou é ambíguo)
  }

  const nome = ` ${palavras(semExtensao(nomeArquivo))} `;
  const corpo = ` ${palavras(texto)} `;
  const tentativas = [
    [corpo, completo], [corpo, primeiroEUltimo],
    [nome, completo], [nome, primeiroEUltimo], [nome, primeiro],
  ];
  for (const [onde, forma] of tentativas) {
    const candidatos = colaboradores.filter((c) => onde.includes(forma(c)));
    if (candidatos.length === 1) return candidatos[0];
    // vários nomes inteiros: não dá para saber de quem é
    if (candidatos.length > 1 && forma === completo) return null;
  }
  return null;
}

const PALAVRA_DE_TITULO = /contrato|termo|declaracao|certid|comprovante|relatorio|\bata\b|oficio|proposta|laudo|recibo|ficha|autorizacao|solicitacao|requerimento|apolice|alvara|politica|regulamento|procuracao|acordo/;

/**
 * Título do documento, tirado das primeiras linhas do conteúdo (sem números, datas nem nomes cadastrados).
 * Serve para nomear o que não tem pessoa, em vez de reaproveitar o nome do arquivo enviado.
 */
function tituloDoTexto(texto, colaboradores = []) {
  const nomes = new Set(colaboradores.flatMap((c) => palavras(c.nome).split(' ')).filter((p) => p.length > 2));
  const candidatos = [];
  for (const linha of String(texto).split(/\r?\n/).slice(0, 20)) {
    if (/[:@;]|https?|www\./i.test(linha) || linha.length > 120) continue;
    const digitos = (linha.match(/\d/g) ?? []).length;
    if (digitos > linha.length * 0.3) continue;
    const tokens = linha.split(/\s+/).filter((p) => /^\p{L}[\p{L}-]*$/u.test(p) && !nomes.has(normalizar(p)));
    while (tokens.length && CONECTORES.has(tokens[0].toLowerCase())) tokens.shift();
    const inicio = tokens.slice(0, 5);
    while (inicio.length && CONECTORES.has(inicio.at(-1).toLowerCase())) inicio.pop();
    const letras = inicio.join('').length;
    if (letras < 6 || (inicio.length < 2 && letras < 8)) continue;
    candidatos.push(inicio.join(' ').toLowerCase());
    if (candidatos.length >= 15) break;
  }
  return candidatos.find((c) => PALAVRA_DE_TITULO.test(normalizar(c))) ?? candidatos[0] ?? null;
}

/** Quem recebe o pagamento, quando o boleto traz o rótulo "Beneficiário". */
function beneficiarioDoBoleto(texto) {
  for (const resto of depoisDeRotulos(texto, 'benefici[aá]rio|cedente|favorecido')) {
    const linha = resto.split(/\r?\n/)[0];
    const tokens = linha.split(/\s+/).filter((p) => /^\p{L}[\p{L}&.-]*$/u.test(p));
    const util = [];
    for (const t of tokens) {
      if (['cnpj', 'cpf', 'agencia', 'codigo'].includes(normalizar(t))) break;
      util.push(t);
    }
    if (util.join('').length >= 4) return util.slice(0, 5).join(' ').toLowerCase().replace(/[.&-]+$/, '');
  }
  return null;
}

/** Dados de cadastro que costumam aparecer em documentos de admissão. Só o que for encontrado. */
function dadosDeAdmissao(texto) {
  const original = String(texto);
  const corpo = normalizar(original);
  const limpar = (valor) => valor.split(/ {2,}|\t/)[0].replace(/[.,;-]+$/, '').trim();
  const primeiro = (rotulos, max = 60) => {
    for (const resto of depoisDeRotulos(original, rotulos)) {
      const linha = limpar(resto.split(/\r?\n/)[0]);
      if (linha.length >= 3 && linha.length <= max && !/\d{4}/.test(linha)) return linha;
    }
    return null;
  };

  const dataAdmissao = corpo.match(/(?:admissao|admitid[oa]|inicio das atividades|inicio do contrato)[^0-9\n]{0,40}(\d{2})\/(\d{2})\/(\d{4})/);
  let vinculo = null;
  if (/estagi/.test(corpo)) vinculo = 'estagio';
  else if (/aprendiz/.test(corpo)) vinculo = 'aprendiz';
  else if (/terceiriz/.test(corpo)) vinculo = 'terceirizado';
  else if (/pessoa juridica|prestacao de servicos/.test(corpo)) vinculo = 'pj';
  else if (/\bctps\b|carteira de trabalho|\bclt\b|consolidacao das leis do trabalho|contrato de trabalho/.test(corpo)) vinculo = 'clt';

  const matricula = original.toLowerCase().match(/matr[ií]cula[ \t]*(?:n[ºo°.]*)?(?:[ \t]*[:\n][ \t]*|[ \t]+)([a-z0-9.-]{1,30})/)?.[1];
  return {
    nome: titularDoDocumento(original),
    data_admissao: dataAdmissao ? dataIso(dataAdmissao[1], dataAdmissao[2], dataAdmissao[3]) : null,
    cargo: primeiro('cargo|fun[cç][aã]o|ocupa[cç][aã]o'),
    setor: primeiro('setor|departamento|lota[cç][aã]o'),
    vinculo,
    matricula: matricula && /\d/.test(matricula) ? matricula.toUpperCase() : null,
    email: original.match(/[^\s@:;]+@[^\s@:;]+\.[^\s@:;]+/)?.[0]?.toLowerCase() ?? null,
  };
}

/** Primeiro nome; acrescenta sobrenome ou matrícula se houver outra pessoa igual. */
function apelido(colaborador, colaboradores) {
  const partes = (c) => palavras(c.nome).split(' ');
  const outros = colaboradores.filter((c) => c.id !== colaborador.id);
  const minhas = partes(colaborador);
  if (!outros.some((c) => partes(c)[0] === minhas[0])) return minhas[0];
  const longo = `${minhas[0]}_${minhas.at(-1)}`;
  if (!outros.some((c) => `${partes(c)[0]}_${partes(c).at(-1)}` === longo)) return longo;
  return `${longo}_${slug(colaborador.matricula)}`;
}

/** Pasta própria da pessoa: colaboradores/0001_ana_souza */
function pastaDaPessoa(colaborador) {
  const partes = palavras(colaborador.nome).split(' ');
  const nome = [...new Set([partes[0], partes.at(-1)])].join('_');
  return `colaboradores/${slug(colaborador.matricula) || `id${colaborador.id}`}_${nome}`;
}

/** Pastas que nascem junto com o cadastro, antes de existir qualquer documento. */
const pastasDaPessoa = (colaborador) => ['profissional', 'pessoal', 'dependentes'].map((a) => `${pastaDaPessoa(colaborador)}/${a}`);

/**
 * Pasta e nome padronizados.
 *   pessoa:   colaboradores/<matricula_nome>/<area>/<grupo>/mm_aa/tipo_nome_dd_mm_aa[_cid_x].ext
 *   empresa:  empresa/<grupo>/mm_aa/tipo_titulo_dd_mm_aa.ext
 *   dúvida:   correcao/mm_aa/titulo_dd_mm_aa.ext (o título vem do conteúdo; o nome enviado é o último recurso)
 */
function montarDestino({ tipo, area, colaborador, colaboradores, data, cid, nomeOriginal, extensao, titulo }) {
  const [ano, mes, dia] = data.split('-');
  const curta = `${dia}_${mes}_${ano.slice(2)}`;
  const periodo = `${mes}_${ano.slice(2)}`;
  const t = TIPOS[tipo];
  const tituloSlug = titulo ? slug(titulo) : '';

  if (!t || (!colaborador && !t.semColaborador)) {
    const doArquivo = slug(semExtensao(nomeOriginal).replace(/\d{2}[-_. ]\d{2}[-_. ](\d{4}|\d{2})/g, ''));
    const base = tituloSlug || doArquivo || 'documento';
    return { area: 'correcao', pasta: `correcao/${periodo}`, nome: `${base}_${curta}.${extensao}` };
  }

  if (t.semColaborador) {
    const partes = [
      tipo === 'documento_empresa' ? null : tipo,
      tituloSlug && !tituloSlug.startsWith(tipo) ? tituloSlug : null,
      curta,
    ];
    if (tipo === 'documento_empresa' && !tituloSlug) partes.unshift('documento');
    return { area: 'empresa', pasta: `empresa/${t.pasta}/${periodo}`, nome: `${partes.filter(Boolean).join('_')}.${extensao}` };
  }

  const areaFinal = area || t.area;
  const partes = [tipo, apelido(colaborador, colaboradores), curta];
  if (cid && SAUDE.includes(tipo)) partes.push('cid', cid.toLowerCase().replace('.', '_'));
  return {
    area: areaFinal,
    pasta: `${pastaDaPessoa(colaborador)}/${areaFinal}/${t.pasta}/${periodo}`,
    nome: `${partes.join('_')}.${extensao}`,
  };
}

/** Remove dados pessoais antes de qualquer envio para fora. */
function mascarar(texto, colaboradores) {
  let saida = String(texto)
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[EMAIL]')
    // quem assina ou é citado depois de um rótulo, mesmo sem estar cadastrado
    .replace(/\b(nome|paciente|colaborador|empregad[oa]|funcion[aá]ri[oa]|m[eé]dic[oa]|dr\.?a?|filh[oa]|m[aã]e|pai)\b([\s.:\-]*)((?:\p{Lu}[\p{L}'.]*\s*(?:d[aeo]s?\s+)?){1,6})/giu,
      (inteiro, rotulo, separador, nome) => (/^\p{Lu}/u.test(nome) ? `${rotulo}${separador}[NOME] ` : inteiro))
    .replace(/\bcid(?:[\s-]*10)?[\s:-]*[a-z]\d{2}(?:\.\d)?/gi, '[CID]')
    // CPF, CNPJ, RG, PIS, telefones, contas e outros números longos
    .replace(/\d(?:[\d.\-/() ]{3,})\d/g, '[NUM]');

  const nomes = new Set(
    colaboradores.flatMap((c) => palavras(c.nome).split(' ')).filter((p) => p.length > 2 && !['das', 'dos'].includes(p)),
  );
  saida = saida.replace(/\p{L}+/gu, (p) => (nomes.has(normalizar(p)) ? '[NOME]' : p));
  return saida;
}

module.exports = {
  TIPOS,
  AREAS,
  SAUDE,
  detectarTipo,
  chaveDeAprendizado,
  detectarData,
  detectarCid,
  nomesRotulados,
  titularDoDocumento,
  enderecoDoComprovante,
  lacunasDoAso,
  mesmaPessoa,
  acharColaborador,
  tituloDoTexto,
  beneficiarioDoBoleto,
  dadosDeAdmissao,
  pastaDaPessoa,
  pastasDaPessoa,
  montarDestino,
  mascarar,
};
