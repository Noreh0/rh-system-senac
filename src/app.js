const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const config = require('./config');
const { ErroHttp } = require('./validate');

const app = express();
const publico = path.join(__dirname, '..', 'public');

// Em produção há um proxy na frente (Render): sem isto, todos os acessos pareceriam vir do mesmo IP
// e o limite de tentativas de login bloquearia todo mundo de uma vez.
if (config.producao) app.set('trust proxy', 1);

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
  // Os envios de arquivo usam tipos que também exigem CORS. Devolver/sair não têm corpo.
  const semCorpo = req.path === '/auth/logout' || /^\/epis\/entregas\/\d+\/devolver$/.test(req.path);
  const arquivo = {
    '/compromissos/ler-boleto': 'application/pdf',
    '/documentos': 'application/octet-stream',
    '/documentos/analisar-novo': 'application/octet-stream',
  };
  const tipo = (req.method === 'POST' && arquivo[req.path]) || 'application/json';
  if (['POST', 'PUT'].includes(req.method) && !semCorpo && !req.is(tipo)) {
    throw new ErroHttp(415, 'Formato de envio não aceito.');
  }
  next();
});
app.use('/api/auth', require('./routes/auth'));
app.use('/api/usuarios', require('./routes/usuarios'));
app.use('/api/colaboradores', require('./routes/colaboradores'));
app.use('/api/ferias', require('./routes/ferias'));
app.use('/api/compromissos', require('./routes/compromissos'));
app.use('/api/epis', require('./routes/epis'));
app.use('/api/documentos', require('./routes/documentos'));
const { ocorrencias, indicadores } = require('./routes/ocorrencias');
app.use('/api/ocorrencias', ocorrencias);
app.use('/api/indicadores', indicadores);
app.use('/api/assistente', require('./routes/assistente'));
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
