// Pagamentos com vencimento: salários, boletos e outros.
const express = require('express');
const db = require('../db');
const { proximoMes, avisoDePagamento } = require('../prazos-regras');
const { lerPdf } = require('../boleto');
const { hojeLocal } = require('../ferias-regras');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const router = express.Router();
router.use(exigirLogin);

function lerCorpo(req) {
  const d = validar(req.body, {
    titulo: { max: 140, obrigatorio: true },
    categoria: { opcoes: ['salario', 'boleto', 'outro'], obrigatorio: true },
    vencimento: { tipo: 'data', obrigatorio: true },
    recorrente: { tipo: 'booleano', padrao: false },
    valor: { max: 15 },
    linha_digitavel: { max: 60 },
  });
  const erro = (campo, texto) => { throw new ErroHttp(422, 'Confira os campos destacados.', { [campo]: texto }); };
  if (d.valor) {
    d.valor = d.valor.replace(',', '.');
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(d.valor)) erro('valor', 'Use o formato 1500,00.');
  }
  if (d.linha_digitavel) {
    d.linha_digitavel = d.linha_digitavel.replace(/\D/g, '');
    if (d.linha_digitavel.length !== 47) erro('linha_digitavel', 'A linha digitável tem 47 números.');
  }
  return d;
}

async function buscar(id) {
  const [[c]] = await db.execute('SELECT * FROM compromissos WHERE id = ?', [id]);
  if (!c) throw new ErroHttp(404, 'Compromisso não encontrado.');
  return c;
}

router.get('/', async (req, res) => {
  const [lista] = await db.query('SELECT * FROM compromissos WHERE concluido_em IS NULL ORDER BY vencimento, id');
  const hoje = hojeLocal();
  res.json(lista.map((c) => avisoDePagamento(c, hoje)));
});

// Só lê o PDF e devolve o que encontrou; quem confirma e salva é a pessoa.
router.post('/ler-boleto', express.raw({ type: 'application/pdf', limit: '5mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || req.body.subarray(0, 5).toString() !== '%PDF-') {
    throw new ErroHttp(422, 'Envie um arquivo PDF.');
  }
  const lido = await lerPdf(req.body, hojeLocal()).catch(() => {
    throw new ErroHttp(422, 'Não foi possível abrir o PDF (pode estar protegido por senha).');
  });
  if (!lido) {
    throw new ErroHttp(422, 'Não encontrei a linha digitável (PDF escaneado ou guia de arrecadação). Preencha à mão.');
  }
  res.json(lido);
});

router.post('/', async (req, res) => {
  const d = lerCorpo(req);
  const [r] = await db.execute(
    `INSERT INTO compromissos (titulo, categoria, vencimento, dia_mes, recorrente, valor, linha_digitavel)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [d.titulo, d.categoria, d.vencimento, Number(d.vencimento.slice(8)), d.recorrente, d.valor, d.linha_digitavel],
  );
  res.status(201).json(await buscar(r.insertId));
});

router.put('/:id', async (req, res) => {
  const id = idDaRota(req);
  const atual = await buscar(id);
  const d = lerCorpo(req);
  // Mantém o "dia 31" original se a data não mudou (ex.: hoje está em 28/02)
  const diaMes = d.vencimento === atual.vencimento ? atual.dia_mes : Number(d.vencimento.slice(8));
  await db.execute(
    `UPDATE compromissos SET titulo = ?, categoria = ?, vencimento = ?, dia_mes = ?,
       recorrente = ?, valor = ?, linha_digitavel = ? WHERE id = ?`,
    [d.titulo, d.categoria, d.vencimento, diaMes, d.recorrente, d.valor, d.linha_digitavel, id],
  );
  res.json(await buscar(id));
});

// Marca como pago. O vencimento enviado evita baixar duas vezes com um clique duplo.
router.post('/:id/concluir', async (req, res) => {
  const id = idDaRota(req);
  const { vencimento } = validar(req.body, { vencimento: { tipo: 'data', obrigatorio: true } });
  const c = await buscar(id);

  let sql = 'UPDATE compromissos SET concluido_em = ?';
  let valor = hojeLocal();
  if (c.recorrente) {
    // O boleto do mês seguinte tem outra linha digitável
    sql = 'UPDATE compromissos SET linha_digitavel = NULL, vencimento = ?';
    valor = proximoMes(c.vencimento, c.dia_mes);
  }
  const [r] = await db.execute(`${sql} WHERE id = ? AND vencimento = ? AND concluido_em IS NULL`, [valor, id, vencimento]);
  if (!r.affectedRows) throw new ErroHttp(409, 'Este vencimento já foi baixado. Atualize a página.');
  res.json(await buscar(id));
});

router.delete('/:id', async (req, res) => {
  const [r] = await db.execute('DELETE FROM compromissos WHERE id = ?', [idDaRota(req)]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Compromisso não encontrado.');
  res.status(204).end();
});

module.exports = router;
