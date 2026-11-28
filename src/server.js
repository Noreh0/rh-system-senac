const config = require('./config');

if (config.jwtSecret.length < 32) {
  console.error('Defina JWT_SECRET no .env com pelo menos 32 caracteres (veja o .env.example).');
  process.exit(1);
}

const app = require('./app');

app.listen(config.port, () => {
  console.log(`RH System em http://localhost:${config.port}`);
});
