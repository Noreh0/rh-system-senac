// CRUD da equipe de RH. Somente administradores.
const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin, exigirAdmin } = require('../auth');

const router = express.Router();
router.use(exigirLogin, exigirAdmin);

const CAMPOS = 'id, nome, email, perfil, ativo, criado_em';

const regras = (senhaObrigatoria) => ({
  nome: { max: 120, obrigatorio: true },
  email: { tipo: 'email', obrigatorio: true },
  senha: { tipo: 'senha', obrigatorio: senhaObrigatoria },
  perfil: { opcoes: ['admin', 'rh'], obrigatorio: true },
  ativo: { tipo: 'booleano', padrao: true },
});

async function buscar(id) {
  const [[u]] = await db.execute(`SELECT ${CAMPOS} FROM usuarios_rh WHERE id = ?`, [id]);
  if (!u) throw new ErroHttp(404, 'Usuário não encontrado.');
  return u;
}

function traduzirDuplicado(erro) {
  if (erro.code === 'ER_DUP_ENTRY') {
    throw new ErroHttp(409, 'Confira os campos destacados.', { email: 'Este e-mail já está em uso.' });
  }
  throw erro;
}

router.get('/', async (req, res) => {
  const [lista] = await db.query(`SELECT ${CAMPOS} FROM usuarios_rh ORDER BY nome`);
  res.json(lista);
});

router.get('/:id', async (req, res) => res.json(await buscar(idDaRota(req))));

router.post('/', async (req, res) => {
  const d = validar(req.body, regras(true));
  const [r] = await db
    .execute('INSERT INTO usuarios_rh (nome, email, senha_hash, perfil, ativo) VALUES (?, ?, ?, ?, ?)', [
      d.nome, d.email, await bcrypt.hash(d.senha, 12), d.perfil, d.ativo,
    ])
    .catch(traduzirDuplicado);
  res.status(201).json(await buscar(r.insertId));
});

router.put('/:id', async (req, res) => {
  const id = idDaRota(req);
  await buscar(id);
  const d = validar(req.body, regras(false));

  // Impede que o administrador se tranque para fora; assim sempre sobra um admin ativo.
  if (id === req.usuario.id && (d.perfil !== 'admin' || !d.ativo)) {
    throw new ErroHttp(409, 'Você não pode remover o seu próprio acesso de administrador.');
  }

  const hash = d.senha ? await bcrypt.hash(d.senha, 12) : null;
  await db
    .execute(
      `UPDATE usuarios_rh SET nome = ?, email = ?, perfil = ?, ativo = ?,
         senha_hash = COALESCE(?, senha_hash) WHERE id = ?`,
      [d.nome, d.email, d.perfil, d.ativo, hash, id],
    )
    .catch(traduzirDuplicado);
  res.json(await buscar(id));
});

router.delete('/:id', async (req, res) => {
  const id = idDaRota(req);
  if (id === req.usuario.id) throw new ErroHttp(409, 'Você não pode excluir a própria conta.');
  const [r] = await db.execute('DELETE FROM usuarios_rh WHERE id = ?', [id]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Usuário não encontrado.');
  res.status(204).end();
});

module.exports = router;
