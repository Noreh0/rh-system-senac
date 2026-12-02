// CRUD dos colaboradores. Qualquer pessoa do RH logada.
const express = require('express');
const db = require('../db');
const analise = require('../documentos/analise');
const arquivos = require('../documentos/armazenamento');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const router = express.Router();
router.use(exigirLogin);

const VINCULOS = ['clt', 'terceirizado', 'estagio', 'pj', 'aprendiz'];
const STATUS = ['ativo', 'ferias', 'afastado', 'desligado'];

const REGRAS = {
  matricula: { max: 30, obrigatorio: true },
  nome: { max: 120, obrigatorio: true },
  email: { tipo: 'email' },
  cargo: { max: 100, obrigatorio: true },
  setor: { max: 100, obrigatorio: true },
  vinculo: { opcoes: VINCULOS, obrigatorio: true },
  data_admissao: { tipo: 'data', obrigatorio: true },
  status: { opcoes: STATUS, obrigatorio: true },
  data_desligamento: { tipo: 'data' },
  motivo_desligamento: { opcoes: ['demissao', 'pedido', 'outro'] },
};
const COLUNAS = Object.keys(REGRAS);

function lerCorpo(req) {
  const d = validar(req.body, REGRAS);
  if (d.status !== 'desligado') {
    d.data_desligamento = null;
    d.motivo_desligamento = null;
  } else if (!d.data_desligamento) {
    throw new ErroHttp(422, 'Confira os campos destacados.', { data_desligamento: 'Informe a data do desligamento.' });
  } else if (d.data_desligamento < d.data_admissao) {
    throw new ErroHttp(422, 'Confira os campos destacados.', { data_desligamento: 'Anterior à admissão.' });
  }
  return COLUNAS.map((c) => d[c]);
}

async function buscar(id) {
  const [[c]] = await db.execute('SELECT * FROM colaboradores WHERE id = ?', [id]);
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado.');
  return c;
}

function traduzirDuplicado(erro) {
  if (erro.code === 'ER_DUP_ENTRY') {
    throw new ErroHttp(409, 'Confira os campos destacados.', { matricula: 'Esta matrícula já existe.' });
  }
  throw erro;
}

router.get('/', async (req, res) => {
  const filtros = [];
  const valores = [];
  const busca = String(req.query.busca ?? '').trim().slice(0, 100);
  if (busca) {
    const termo = `%${busca.replace(/[\\%_]/g, '\\$&')}%`;
    filtros.push('(nome LIKE ? OR matricula LIKE ? OR setor LIKE ? OR cargo LIKE ?)');
    valores.push(termo, termo, termo, termo);
  }
  if (STATUS.includes(req.query.status)) {
    filtros.push('status = ?');
    valores.push(req.query.status);
  }
  const onde = filtros.length ? `WHERE ${filtros.join(' AND ')}` : '';
  const pagina = Math.min(Math.max(parseInt(req.query.pagina, 10) || 1, 1), 100000);
  const porPagina = 20;

  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM colaboradores ${onde}`, valores);
  const [itens] = await db.query(`SELECT * FROM colaboradores ${onde} ORDER BY nome, id LIMIT ? OFFSET ?`, [
    ...valores, porPagina, (pagina - 1) * porPagina,
  ]);
  res.json({ itens, total, pagina, paginas: Math.max(Math.ceil(total / porPagina), 1) });
});

// Precisa vir antes de '/:id'
router.get('/resumo', async (req, res) => {
  const [porStatus] = await db.query('SELECT status, COUNT(*) AS total FROM colaboradores GROUP BY status');
  const [porSetor] = await db.query(
    `SELECT setor, COUNT(*) AS total FROM colaboradores
      WHERE status <> 'desligado' GROUP BY setor ORDER BY total DESC, setor`,
  );
  res.json({ porStatus, porSetor });
});

router.get('/:id', async (req, res) => res.json(await buscar(idDaRota(req))));

router.post('/', async (req, res) => {
  const [r] = await db
    .execute(
      `INSERT INTO colaboradores (${COLUNAS.join(', ')}) VALUES (${COLUNAS.map(() => '?').join(', ')})`,
      lerCorpo(req),
    )
    .catch(traduzirDuplicado);
  const criado = await buscar(r.insertId);
  // A pasta da pessoa nasce com o cadastro; se a pasta de documentos estiver indisponível, o cadastro vale mesmo assim
  await arquivos.criarPastas(analise.pastasDaPessoa(criado)).catch((erro) => {
    console.warn(`Não foi possível criar a pasta de ${criado.matricula}: ${erro.code ?? erro.message}`);
  });
  res.status(201).json(criado);
});

router.put('/:id', async (req, res) => {
  const id = idDaRota(req);
  await buscar(id);
  await db
    .execute(`UPDATE colaboradores SET ${COLUNAS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [
      ...lerCorpo(req), id,
    ])
    .catch(traduzirDuplicado);
  res.json(await buscar(id));
});

router.delete('/:id', async (req, res) => {
  const [r] = await db.execute('DELETE FROM colaboradores WHERE id = ?', [idDaRota(req)]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Colaborador não encontrado.');
  res.status(204).end();
});

module.exports = router;
