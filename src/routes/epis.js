// Ficha de EPI: certificados (CA) e entregas por colaborador.
// A validade do CA é informada pelo RH; ainda não há consulta automática na internet.
const express = require('express');
const db = require('../db');
const { avisosDeEpi } = require('../prazos-regras');
const { hojeLocal } = require('../ferias-regras');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const router = express.Router();
router.use(exigirLogin);

const ENTREGAS = `
  SELECT e.id, e.colaborador_id, e.data_entrega, e.trocar_ate, e.devolvido_em,
         ca.numero AS ca_numero, ca.equipamento, ca.validade AS ca_validade, c.nome
    FROM entregas_epi e
    JOIN cas ca ON ca.id = e.ca_id
    JOIN colaboradores c ON c.id = e.colaborador_id`;

const REGRAS_CA = {
  equipamento: { max: 120, obrigatorio: true },
  validade: { tipo: 'data', obrigatorio: true },
};

router.get('/avisos', async (req, res) => {
  const [entregas] = await db.query(`${ENTREGAS} WHERE e.devolvido_em IS NULL AND c.status <> 'desligado'`);
  res.json(avisosDeEpi(entregas, hojeLocal()));
});

router.get('/cas', async (req, res) => {
  const [lista] = await db.query('SELECT id, numero, equipamento, validade FROM cas ORDER BY validade, numero');
  res.json(lista);
});

// Atualizar o CA vale para todas as entregas dele.
router.put('/cas/:id', async (req, res) => {
  const id = idDaRota(req);
  const d = validar(req.body, REGRAS_CA);
  const [r] = await db.execute('UPDATE cas SET equipamento = ?, validade = ? WHERE id = ?', [d.equipamento, d.validade, id]);
  if (!r.affectedRows) throw new ErroHttp(404, 'CA não encontrado.');
  res.json({ id, ...d });
});

router.get('/colaborador/:id', async (req, res) => {
  const id = idDaRota(req);
  const [[c]] = await db.execute('SELECT id, nome FROM colaboradores WHERE id = ?', [id]);
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado.');
  const [entregas] = await db.execute(`${ENTREGAS} WHERE e.colaborador_id = ? ORDER BY e.data_entrega DESC, e.id DESC`, [id]);
  res.json({ colaborador: c, entregas });
});

router.post('/entregas', async (req, res) => {
  const d = validar(req.body, {
    colaborador_id: { tipo: 'inteiro', obrigatorio: true },
    ca_numero: { max: 10, obrigatorio: true },
    ...REGRAS_CA,
    data_entrega: { tipo: 'data', obrigatorio: true },
    trocar_ate: { tipo: 'data' },
  });
  const erro = (campo, texto) => { throw new ErroHttp(422, 'Confira os campos destacados.', { [campo]: texto }); };
  if (!/^\d{1,10}$/.test(d.ca_numero)) erro('ca_numero', 'Use apenas números.');
  if (d.trocar_ate && d.trocar_ate < d.data_entrega) erro('trocar_ate', 'Anterior à entrega.');

  const [[c]] = await db.execute("SELECT id FROM colaboradores WHERE id = ? AND status <> 'desligado'", [d.colaborador_id]);
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado ou desligado.');

  await db.execute(
    `INSERT INTO cas (numero, equipamento, validade) VALUES (?, ?, ?) AS novo
     ON DUPLICATE KEY UPDATE equipamento = novo.equipamento, validade = novo.validade`,
    [d.ca_numero, d.equipamento, d.validade],
  );
  const [r] = await db.execute(
    `INSERT INTO entregas_epi (colaborador_id, ca_id, data_entrega, trocar_ate)
     SELECT ?, id, ?, ? FROM cas WHERE numero = ?`,
    [c.id, d.data_entrega, d.trocar_ate, d.ca_numero],
  );
  res.status(201).json({ id: r.insertId });
});

router.post('/entregas/:id/devolver', async (req, res) => {
  const [r] = await db.execute('UPDATE entregas_epi SET devolvido_em = ? WHERE id = ? AND devolvido_em IS NULL', [
    hojeLocal(), idDaRota(req),
  ]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Entrega não encontrada ou já baixada.');
  res.status(204).end();
});

router.delete('/entregas/:id', async (req, res) => {
  const [r] = await db.execute('DELETE FROM entregas_epi WHERE id = ?', [idDaRota(req)]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Entrega não encontrada.');
  res.status(204).end();
});

module.exports = router;
