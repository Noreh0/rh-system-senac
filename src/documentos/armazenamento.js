// Armazenamento em pasta local. A integração com o OneDrive entra aqui,
// trocando estas funções e mantendo os mesmos caminhos relativos.
const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('../config');

function absoluto(relativo) {
  const raiz = path.resolve(config.pastaDocumentos);
  const alvo = path.resolve(raiz, relativo);
  if (!alvo.startsWith(raiz + path.sep)) throw new Error('Caminho fora da pasta de documentos.');
  return alvo;
}

const existe = (relativo) => fs.access(absoluto(relativo)).then(() => true, () => false);

/** Se o nome já existe, acrescenta _2, _3... Não considera o próprio arquivo como conflito. */
async function caminhoLivre(pasta, nome, atual = null) {
  const { name, ext } = path.posix.parse(nome);
  for (let n = 1; ; n += 1) {
    const candidato = `${pasta}/${n === 1 ? name : `${name}_${n}`}${ext}`;
    if (candidato === atual || !(await existe(candidato))) return candidato;
  }
}

/** Cria as pastas (e as de cima) que ainda não existem. */
async function criarPastas(lista) {
  for (const relativo of lista) await fs.mkdir(absoluto(relativo), { recursive: true });
}

/**
 * Apaga pastas que ficaram vazias depois de mover ou excluir um arquivo, mas preserva as que
 * existem desde o cadastro: colaboradores/<pessoa>/<area>, empresa e correcao.
 */
async function limparVazias(pastaRelativa) {
  const partes = pastaRelativa.split('/');
  // As pastas antigas (profissional/..., sem a pasta da pessoa) podem sumir por inteiro quando esvaziam
  let minimo = 0;
  if (partes[0] === 'colaboradores') minimo = 3;
  else if (['empresa', 'correcao'].includes(partes[0])) minimo = 1;
  while (partes.length > minimo) {
    try {
      await fs.rmdir(absoluto(partes.join('/')));
    } catch {
      return; // não está vazia (ou já não existe)
    }
    partes.pop();
  }
}

const ler = (relativo) => fs.readFile(absoluto(relativo));

async function gravar(relativo, conteudo) {
  const alvo = absoluto(relativo);
  await fs.mkdir(path.dirname(alvo), { recursive: true });
  await fs.writeFile(alvo, conteudo, { flag: 'wx' }); // nunca sobrescreve
}

async function mover(de, para) {
  if (de === para) return;
  await fs.mkdir(path.dirname(absoluto(para)), { recursive: true });
  await fs.rename(absoluto(de), absoluto(para));
  await limparVazias(path.posix.dirname(de));
}

async function remover(relativo) {
  await fs.rm(absoluto(relativo), { force: true });
  await limparVazias(path.posix.dirname(relativo));
}

module.exports = { absoluto, caminhoLivre, criarPastas, ler, gravar, mover, remover };
