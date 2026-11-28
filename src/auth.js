const jwt = require('jsonwebtoken');
const config = require('./config');
const db = require('./db');
const { ErroHttp } = require('./validate');

const COOKIE = 'rh_sessao';
const DURACAO_S = 8 * 60 * 60;

const opcoesCookie = {
  httpOnly: true,
  sameSite: 'strict',
  secure: config.producao,
  path: '/',
};

function abrirSessao(res, usuario) {
  const token = jwt.sign({ sub: String(usuario.id) }, config.jwtSecret, { expiresIn: DURACAO_S });
  res.cookie(COOKIE, token, { ...opcoesCookie, maxAge: DURACAO_S * 1000 });
}

function fecharSessao(res) {
  res.clearCookie(COOKIE, opcoesCookie);
}

// Consulta o banco a cada requisição: desativar um usuário corta o acesso na hora.
async function exigirLogin(req, res, next) {
  let id;
  try {
    id = jwt.verify(req.cookies?.[COOKIE] ?? '', config.jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    throw new ErroHttp(401, 'Faça login para continuar.');
  }
  const [[usuario]] = await db.execute(
    'SELECT id, nome, email, perfil FROM usuarios_rh WHERE id = ? AND ativo = 1',
    [id],
  );
  if (!usuario) throw new ErroHttp(401, 'Sessão encerrada. Faça login novamente.');
  req.usuario = usuario;
  next();
}

function exigirAdmin(req, res, next) {
  if (req.usuario.perfil !== 'admin') throw new ErroHttp(403, 'Apenas administradores podem fazer isso.');
  next();
}

module.exports = { abrirSessao, fecharSessao, exigirLogin, exigirAdmin };
