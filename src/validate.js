class ErroHttp extends Error {
  constructor(status, mensagem, campos) {
    super(mensagem);
    this.status = status;
    this.campos = campos;
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dataValida(valor) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const d = new Date(`${valor}T00:00:00Z`);
  // rejeita datas como 2026-02-31
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(valor) && valor >= '1900-01-01';
}

/**
 * Valida o corpo da requisição contra um conjunto de regras.
 * Só os campos descritos nas regras são devolvidos.
 */
function validar(corpo, regras) {
  const dados = {};
  const erros = {};

  for (const [campo, r] of Object.entries(regras)) {
    let v = corpo?.[campo];
    if (v !== undefined && v !== null && typeof v !== 'string' && !['booleano', 'inteiro'].includes(r.tipo)) {
      erros[campo] = 'Valor inválido.';
      continue;
    }
    if (typeof v === 'string' && r.tipo !== 'senha') v = v.trim();

    if (v === undefined || v === null || v === '') {
      if (r.obrigatorio) erros[campo] = 'Campo obrigatório.';
      else dados[campo] = r.padrao ?? null;
      continue;
    }

    if (r.tipo === 'booleano') {
      if (typeof v !== 'boolean') erros[campo] = 'Valor inválido.';
    } else if (r.tipo === 'inteiro') {
      if (!Number.isInteger(v) || v < 0 || v > 1000) erros[campo] = 'Número inválido.';
    } else if (r.tipo === 'email') {
      v = v.toLowerCase();
      if (!EMAIL.test(v) || v.length > 160) erros[campo] = 'E-mail inválido.';
    } else if (r.tipo === 'data') {
      if (!dataValida(v)) erros[campo] = 'Data inválida.';
    } else if (r.tipo === 'senha') {
      // bcrypt só considera os primeiros 72 bytes
      if (v.length < 8) erros[campo] = 'Use pelo menos 8 caracteres.';
      else if (Buffer.byteLength(v) > 72) erros[campo] = 'Senha longa demais.';
    } else if (r.opcoes) {
      if (!r.opcoes.includes(v)) erros[campo] = 'Opção inválida.';
    } else if (v.length > r.max) {
      erros[campo] = `Máximo de ${r.max} caracteres.`;
    }
    dados[campo] = v;
  }

  if (Object.keys(erros).length) throw new ErroHttp(422, 'Confira os campos destacados.', erros);
  return dados;
}

function idDaRota(req) {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new ErroHttp(404, 'Registro não encontrado.');
  return id;
}

module.exports = { ErroHttp, validar, idDaRota };
