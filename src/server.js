const config = require('./config');

if (config.jwtSecret.length < 32) {
  console.error('Defina JWT_SECRET no .env com pelo menos 32 caracteres (veja o .env.example).');
  process.exit(1);
}

// Link do navegador não serve: os arquivos são gravados em uma pasta do computador
if (/https?:/i.test(process.env.DOCUMENTOS_DIR ?? '')) {
  console.error('DOCUMENTOS_DIR é um link. Use o caminho da pasta sincronizada pelo OneDrive, '
    + 'por exemplo C:/Users/voce/OneDrive - Instituicao/RH-Documentos.');
  process.exit(1);
}

const app = require('./app');
const arquivos = require('./documentos/armazenamento');

// As pastas-base já existem antes do primeiro envio (na pasta do OneDrive, se for o caso)
arquivos.criarPastas(['colaboradores', 'empresa', 'correcao']).catch((erro) => {
  console.warn(`Não foi possível criar as pastas de documentos em ${config.pastaDocumentos}: ${erro.code ?? erro.message}`);
});

app.listen(config.port, () => {
  console.log(`RH System em http://localhost:${config.port}`);
});
