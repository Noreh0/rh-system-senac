// Monta boletos e PDFs fictícios para os testes.
const { modulo10, modulo11 } = require('../src/boleto');

function linhaFicticia(fator, centavos) {
  const banco = '0019';
  const livre = '1234567890123456789012345';
  const final = String(fator).padStart(4, '0') + String(centavos).padStart(10, '0');
  const campo = (c) => c + modulo10(c);
  return campo(banco + livre.slice(0, 5)) + campo(livre.slice(5, 15)) + campo(livre.slice(15))
    + modulo11(banco + final + livre) + final;
}

/** Cada \n do texto vira uma linha do PDF. Evite parênteses e barras invertidas no texto. */
function pdfComTexto(texto) {
  const linhas = texto.split('\n').map((linha) => `(${linha}) Tj`).join(' T* ');
  const conteudo = `BT /F1 12 Tf 40 700 Td 14 TL ${linhas} ET`;
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const posicoes = objetos.map((obj, i) => {
    const posicao = pdf.length;
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return posicao;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  pdf += posicoes.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

module.exports = { linhaFicticia, pdfComTexto };
