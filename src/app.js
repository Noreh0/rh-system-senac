const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { ErroHttp } = require('./validate');

const app = express();
const publico = path.join(__dirname, '..', 'public');

app.use(
  helmet({
    // HTTPS forçado só em produção; em desenvolvimento rodamos em http://localhost
    strictTransportSecurity: config.producao,
    contentSecurityPolicy: {
      directives: config.producao ? {} : { 'upgrade-insecure-requests': null },
    },
  }),
);
app.use(express.json({ limit: '50kb' }));
app.use(cookieParser());

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  // Formulários de outros sites não conseguem enviar JSON sem passar pelo CORS (proteção CSRF)
  if (['POST', 'PUT'].includes(req.method) && req.path !== '/auth/logout' && !req.is('application/json')) {
    throw new ErroHttp(415, 'Envie os dados em JSON.');
  }
  next();
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api/usuarios', require('./routes/usuarios'));
app.use('/api/colaboradores', require('./routes/colaboradores'));
app.use('/api', () => {
  throw new ErroHttp(404, 'Rota não encontrada.');
});

app.use('/vendor/gsap', express.static(path.join(__dirname, '..', 'node_modules', 'gsap', 'dist')));
app.use(express.static(publico, { extensions: ['html'] }));

app.use((erro, req, res, next) => {
  const status = erro.status || 500;
  if (status >= 500) console.error(erro);
  let mensagem = 'Requisição inválida.';
  if (erro instanceof ErroHttp) mensagem = erro.message;
  else if (status >= 500) mensagem = 'Erro interno. Tente novamente.';
  res.status(status).json({ erro: mensagem, campos: erro.campos });
});

module.exports = app;
