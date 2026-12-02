const path = require('node:path');
const fs = require('node:fs');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const raiz = path.join(__dirname, '..');

/**
 * Alguns provedores (Aiven, por exemplo) assinam o banco com uma CA própria. DB_SSL_CA aceita o caminho do
 * arquivo .pem ou o próprio texto do certificado (útil no Render, onde não há arquivo). A verificação continua ligada.
 */
function certificadoDaCa() {
  const valor = (env.DB_SSL_CA || '').trim();
  if (!valor) return {};
  if (valor.includes('BEGIN CERTIFICATE')) return { ca: valor.replace(/\\n/g, '\n') };
  return { ca: fs.readFileSync(path.resolve(raiz, valor), 'utf8') };
}

module.exports = {
  port: Number(env.PORT || 3000),
  producao: env.NODE_ENV === 'production',
  jwtSecret: env.JWT_SECRET || '',
  pastaDocumentos: path.resolve(raiz, env.DOCUMENTOS_DIR || 'storage/documentos'),
  groq: {
    chave: env.GROQ_API_KEY || '',
    modelo: env.GROQ_MODEL || 'openai/gpt-oss-20b',
    url: 'https://api.groq.com/openai/v1/chat/completions',
  },
  db: {
    host: env.DB_HOST || '127.0.0.1',
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER || 'root',
    password: env.DB_PASSWORD || '',
    database: env.DB_NAME || 'rh_system',
    ...(env.DB_SSL === 'true' && { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true, ...certificadoDaCa() } }),
  },
};
