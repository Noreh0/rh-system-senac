// Lê vencimento e valor de um boleto bancário a partir da linha digitável (47 dígitos).
// Usar a linha digitável é mais confiável do que procurar datas soltas no texto.
// Guias de arrecadação (48 dígitos, começam com 8) não têm vencimento padronizado.
const { somarDias } = require('./ferias-regras');

const PADRAO = /\d{5}[.\s]*\d{5}\s*\d{5}[.\s]*\d{6}\s*\d{5}[.\s]*\d{6}\s*\d\s*\d{14}/g;

function modulo10(numero) {
  let soma = 0;
  [...numero].reverse().forEach((digito, i) => {
    const produto = Number(digito) * (i % 2 === 0 ? 2 : 1);
    soma += produto > 9 ? produto - 9 : produto;
  });
  return (10 - (soma % 10)) % 10;
}

function modulo11(numero) {
  let soma = 0;
  [...numero].reverse().forEach((digito, i) => { soma += Number(digito) * ((i % 8) + 2); });
  const dv = 11 - (soma % 11);
  return dv > 9 ? 1 : dv;
}

/** O fator de vencimento voltou a 1000 em 22/02/2025; escolhe o ciclo mais próximo de hoje. */
function dataDoFator(fator, hoje) {
  if (fator < 1000) return null;
  const opcoes = [somarDias('1997-10-07', fator), somarDias('2025-02-22', fator - 1000)];
  const distancia = (d) => Math.abs(Date.parse(d) - Date.parse(hoje));
  return opcoes.sort((a, b) => distancia(a) - distancia(b))[0];
}

function lerLinhaDigitavel(linha, hoje) {
  const d = linha.replace(/\D/g, '');
  if (d.length !== 47) return null;

  const campos = [d.slice(0, 10), d.slice(10, 21), d.slice(21, 32)];
  if (campos.some((c) => modulo10(c.slice(0, -1)) !== Number(c.at(-1)))) return null;

  const livre = d.slice(4, 9) + d.slice(10, 20) + d.slice(21, 31);
  if (modulo11(d.slice(0, 4) + d.slice(33) + livre) !== Number(d[32])) return null;

  const centavos = Number(d.slice(37));
  return {
    linha_digitavel: d,
    vencimento: dataDoFator(Number(d.slice(33, 37)), hoje),
    valor: centavos ? (centavos / 100).toFixed(2) : null,
  };
}

function acharNoTexto(texto, hoje) {
  for (const [trecho] of texto.matchAll(PADRAO)) {
    const lido = lerLinhaDigitavel(trecho, hoje);
    if (lido) return lido;
  }
  return null;
}

/** Extrai o texto do PDF em memória; o arquivo não é salvo. PDF escaneado não tem texto. */
async function lerPdf(buffer, hoje) {
  const { getDocumentProxy, extractText } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return acharNoTexto(text, hoje);
  } finally {
    await pdf.destroy?.();
  }
}

module.exports = { modulo10, modulo11, lerLinhaDigitavel, acharNoTexto, lerPdf };
