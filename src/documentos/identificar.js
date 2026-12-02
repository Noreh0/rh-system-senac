// Junta as análises de um documento: tipo, pessoa, data, título e, se for o caso, o boleto.
// A ordem é sempre: o que a pessoa escolheu no envio, o conteúdo e só então o nome do arquivo.
const db = require('../db');
const analise = require('./analise');
const groq = require('./groq');
const { acharNoTexto } = require('../boleto');
const { hojeLocal } = require('../ferias-regras');

async function lerTexto(buffer) {
  try {
    const { getDocumentProxy, extractText } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: true });
    return text.slice(0, 20000);
  } catch {
    return ''; // protegido, corrompido ou imagem: sobra o nome do arquivo
  }
}

const tipoPorRegras = (nomeOriginal, texto, hoje) =>
  analise.detectarTipo(nomeOriginal, texto) ?? (acharNoTexto(texto, hoje) ? 'boleto' : null);

/** Aprendizado das correções, depois as regras (conteúdo antes do nome) e, na dúvida, a IA com texto mascarado. */
async function identificarTipo(nomeOriginal, texto, colaboradores, hoje, usarIa) {
  const chave = analise.chaveDeAprendizado(nomeOriginal, colaboradores);
  if (chave) {
    const [[aprendido]] = await db.execute('SELECT tipo FROM aprendizados WHERE chave = ?', [chave]);
    if (aprendido) return { tipo: aprendido.tipo, por: 'aprendizado', tituloIa: null };
  }
  const porRegra = tipoPorRegras(nomeOriginal, texto, hoje);
  if (porRegra) return { tipo: porRegra, por: 'regra', tituloIa: null };

  if (!usarIa) return { tipo: null, por: 'nenhum', tituloIa: null };
  // A IA só vê o trecho mascarado, sem o nome do arquivo.
  const { tipo, titulo } = await groq.classificar(analise.mascarar(texto, colaboradores));
  return tipo ? { tipo, por: 'ia', tituloIa: titulo } : { tipo: null, por: 'nenhum', tituloIa: titulo };
}

/**
 * modo: 'colaborador' (padrão), 'empresa', 'boleto' ou 'boleto_passado'.
 * `colaborador` força a pessoa; `tituloInformado` vale para boletos; `usarIa: false` dispensa a consulta à IA.
 */
async function analisar({
  nomeOriginal, texto, colaboradores, modo = 'colaborador', colaborador = null, tituloInformado = null, usarIa = true,
}) {
  const hoje = hojeLocal();
  let tipo;
  let por;
  let tituloIa = null;

  if (modo === 'boleto' || modo === 'boleto_passado') {
    tipo = 'boleto';
    por = 'regra';
  } else if (modo === 'empresa') {
    const detectado = tipoPorRegras(nomeOriginal, texto, hoje);
    tipo = detectado && analise.TIPOS[detectado].semColaborador ? detectado : 'documento_empresa';
    por = 'regra';
  } else {
    ({ tipo, por, tituloIa } = await identificarTipo(nomeOriginal, texto, colaboradores, hoje, usarIa));
  }

  const semPessoa = Boolean(analise.TIPOS[tipo]?.semColaborador);
  const pessoa = semPessoa ? null : colaborador ?? analise.acharColaborador(nomeOriginal, texto, colaboradores);
  const titular = semPessoa ? null : analise.titularDoDocumento(texto);
  const nomeDetectado = !pessoa && modo === 'colaborador' ? titular : null;
  const endereco = tipo === 'residencia' ? analise.enderecoDoComprovante(texto) : null;

  // Dono do documento diferente da pessoa escolhida: arquiva, mas avisa
  const avisos = [];
  if (pessoa && titular && !analise.mesmaPessoa(titular, pessoa.nome)) {
    avisos.push(tipo === 'residencia'
      ? `Comprovante em nome de ${titular}, não de ${pessoa.nome}. Confira se há declaração de residência.`
      : `O documento é de ${titular}, mas foi arquivado em ${pessoa.nome}. Confira se é a pessoa certa.`);
  }
  const lacunas = tipo === 'aso' ? analise.lacunasDoAso(texto) : [];
  if (lacunas.length) avisos.push(`ASO incompleto: falta ${lacunas.join(', ')}.`);

  const boleto = tipo === 'boleto' ? acharNoTexto(texto, hoje) : null;
  const data = boleto?.vencimento
    ? { data: boleto.vencimento, origem: 'documento' }
    : analise.detectarData(nomeOriginal, texto, hoje);
  const cid = analise.SAUDE.includes(tipo) ? analise.detectarCid(nomeOriginal, texto) : null;

  // O título só nomeia o que não tem pessoa certa: empresa, boleto e documentos para corrigir
  let titulo = null;
  if (tipo === 'boleto') titulo = tituloInformado || analise.beneficiarioDoBoleto(texto);
  else if (semPessoa || !pessoa || !tipo) titulo = analise.tituloDoTexto(texto, colaboradores) || tituloIa;

  return { tipo, por, colaborador: pessoa, nomeDetectado, titular, endereco, aviso: avisos.join(' ') || null, boleto, data, cid, titulo };
}

module.exports = { lerTexto, analisar };
