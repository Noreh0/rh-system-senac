// Avisos e lançamentos de férias. Qualquer pessoa do RH logada.
const express = require('express');
const db = require('../db');
const regras = require('../ferias-regras');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const router = express.Router();
router.use(exigirLogin);

const COLUNAS = 'id, colaborador_id, periodo, data_inicio, dias, abono_dias';

async function buscarColaborador(conexao, id, travar = false) {
  const [[c]] = await conexao.execute(
    `SELECT id, nome, matricula, vinculo, status, data_admissao FROM colaboradores
      WHERE id = ?${travar ? ' FOR UPDATE' : ''}`,
    [id],
  );
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado.');
  if (!regras.VINCULOS_COM_FERIAS.includes(c.vinculo)) {
    throw new ErroHttp(409, 'Este vínculo não tem férias pela CLT.');
  }
  if (c.status === 'desligado') throw new ErroHttp(409, 'Colaborador desligado.');
  return c;
}

async function registrosDe(conexao, colaboradorId) {
  const [lista] = await conexao.execute(
    `SELECT ${COLUNAS} FROM ferias WHERE colaborador_id = ? ORDER BY periodo, data_inicio`,
    [colaboradorId],
  );
  return lista;
}

router.get('/', async (req, res) => {
  const [colaboradores] = await db.query(
    `SELECT id, nome, matricula, setor, data_admissao FROM colaboradores
      WHERE status <> 'desligado' AND vinculo IN (?) ORDER BY nome`,
    [regras.VINCULOS_COM_FERIAS],
  );
  const [registros] = await db.query(`SELECT ${COLUNAS} FROM ferias`);
  res.json(regras.montarAvisos(colaboradores, registros, regras.hojeLocal()));
});

router.get('/colaborador/:id', async (req, res) => {
  const c = await buscarColaborador(db, idDaRota(req));
  const periodos = regras.calcularPeriodos(c.data_admissao, await registrosDe(db, c.id), regras.hojeLocal());
  res.json({ colaborador: { id: c.id, nome: c.nome }, periodos });
});

router.post('/', async (req, res) => {
  const d = validar(req.body, {
    colaborador_id: { tipo: 'inteiro', obrigatorio: true },
    periodo: { tipo: 'inteiro', obrigatorio: true },
    data_inicio: { tipo: 'data' },
    dias: { tipo: 'inteiro' },
    abono_dias: { tipo: 'inteiro', padrao: 0 },
  });

  const conexao = await db.getConnection();
  try {
    await conexao.beginTransaction();
    // A trava impede que dois lançamentos simultâneos usem o mesmo saldo.
    const c = await buscarColaborador(conexao, d.colaborador_id, true);
    const existentes = await registrosDe(conexao, c.id);
    const hoje = regras.hojeLocal();
    const periodo = regras.calcularPeriodos(c.data_admissao, existentes, hoje).find((p) => p.numero === d.periodo);
    if (!periodo) throw new ErroHttp(422, 'Confira os campos destacados.', { periodo: 'Período inexistente.' });

    const { erros, registro } = regras.conferirLancamento(periodo, existentes, d, hoje);
    if (erros) throw new ErroHttp(422, 'Confira os campos destacados.', erros);

    const [r] = await conexao.execute(
      'INSERT INTO ferias (colaborador_id, periodo, data_inicio, dias, abono_dias) VALUES (?, ?, ?, ?, ?)',
      [c.id, registro.periodo, registro.data_inicio, registro.dias, registro.abono_dias],
    );
    await conexao.commit();
    res.status(201).json({ id: r.insertId, colaborador_id: c.id, ...registro });
  } catch (erro) {
    await conexao.rollback();
    throw erro;
  } finally {
    conexao.release();
  }
});

router.delete('/:id', async (req, res) => {
  const [r] = await db.execute('DELETE FROM ferias WHERE id = ?', [idDaRota(req)]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Lançamento não encontrado.');
  res.status(204).end();
});

module.exports = router;
