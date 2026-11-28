const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { validar, ErroHttp } = require('../validate');
const { abrirSessao, fecharSessao, exigirLogin } = require('../auth');

const router = express.Router();

const limiteLogin = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { erro: 'Muitas tentativas. Aguarde 15 minutos.' },
});

// Hash usado quando o e-mail não existe, para o tempo de resposta não revelar isso.
const HASH_FALSO = bcrypt.hashSync('senha-inexistente', 12);

router.post('/login', limiteLogin, async (req, res) => {
  const { email, senha } = validar(req.body, {
    email: { tipo: 'email', obrigatorio: true },
    senha: { max: 72, obrigatorio: true },
  });
  const [[u]] = await db.execute('SELECT * FROM usuarios_rh WHERE email = ?', [email]);
  const confere = await bcrypt.compare(senha, u?.senha_hash ?? HASH_FALSO);
  if (!u || !u.ativo || !confere) throw new ErroHttp(401, 'E-mail ou senha incorretos.');

  abrirSessao(res, u);
  res.json({ id: u.id, nome: u.nome, email: u.email, perfil: u.perfil });
});

router.post('/logout', (req, res) => {
  fecharSessao(res);
  res.status(204).end();
});

router.get('/eu', exigirLogin, (req, res) => res.json(req.usuario));

module.exports = router;
