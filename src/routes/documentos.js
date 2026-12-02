// Recebe documentos, identifica, renomeia e guarda na pasta certa.
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const db = require('../db');
const analise = require('../documentos/analise');
const identificar = require('../documentos/identificar');
const groq = require('../documentos/groq');
const arquivos = require('../documentos/armazenamento');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const router = express.Router();
router.use(exigirLogin);

// O que a pessoa está enviando: define a análise e o destino
const MODOS = ['colaborador', 'empresa', 'boleto', 'boleto_passado'];

const LISTA = `
  SELECT d.id, d.nome_original, d.nome_arquivo, d.caminho, d.tipo, d.area, d.colaborador_id, d.titulo,
         d.data_documento, d.origem_data, d.cid, d.identificado_por, c.nome AS colaborador
    FROM documentos d LEFT JOIN colaboradores c ON c.id = d.colaborador_id`;

// Um arquivamento por vez, para dois envios não disputarem o mesmo nome.
let fila = Promise.resolve();
function emFila(tarefa) {
  const resultado = fila.then(tarefa);
  fila = resultado.catch(() => {});
  return resultado;
}

async function buscar(id) {
  const [[d]] = await db.execute(`${LISTA} WHERE d.id = ?`, [id]);
  if (!d) throw new ErroHttp(404, 'Documento não encontrado.');
  return d;
}

async function todosColaboradores() {
  const [lista] = await db.query('SELECT id, nome, matricula FROM colaboradores ORDER BY nome');
  return lista;
}

/** O tipo vem do conteúdo, não da extensão informada. */
function formatoDe(buffer) {
  if (buffer.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  if (buffer.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  return null;
}

const cabecalho = (req, nome, max) => {
  try {
    return decodeURIComponent(req.get(nome) ?? '').trim().slice(0, max);
  } catch {
    return '';
  }
};

/** Boleto a pagar: cria o pagamento ou atualiza o que já existe com o mesmo título ou a mesma linha digitável. */
async function registrarPagamento({ titulo, boleto, recorrente }) {
  if (!boleto?.vencimento) return null;
  const [[igual]] = await db.execute(
    'SELECT id FROM compromissos WHERE concluido_em IS NULL AND linha_digitavel = ?', [boleto.linha_digitavel],
  );
  if (igual) return { acao: 'existente', id: igual.id };

  const diaMes = Number(boleto.vencimento.slice(8));
  if (titulo) {
    const [[mesmo]] = await db.execute(
      `SELECT id FROM compromissos WHERE concluido_em IS NULL AND categoria = 'boleto' AND LOWER(titulo) = LOWER(?)
        ORDER BY vencimento LIMIT 1`,
      [titulo],
    );
    if (mesmo) {
      await db.execute(
        'UPDATE compromissos SET vencimento = ?, dia_mes = ?, valor = ?, linha_digitavel = ? WHERE id = ?',
        [boleto.vencimento, diaMes, boleto.valor, boleto.linha_digitavel, mesmo.id],
      );
      return { acao: 'atualizado', id: mesmo.id };
    }
  }
  const [dia, mes] = [boleto.vencimento.slice(8), boleto.vencimento.slice(5, 7)];
  const [r] = await db.execute(
    `INSERT INTO compromissos (titulo, categoria, vencimento, dia_mes, recorrente, valor, linha_digitavel)
     VALUES (?, 'boleto', ?, ?, ?, ?, ?)`,
    [titulo || `Boleto ${dia}/${mes}`, boleto.vencimento, diaMes, recorrente, boleto.valor, boleto.linha_digitavel],
  );
  return { acao: 'criado', id: r.insertId };
}

async function mudarDeLugar(doc, destino, extras = {}) {
  const caminho = await arquivos.caminhoLivre(destino.pasta, destino.nome, doc.caminho);
  const campos = { ...extras, area: destino.area, caminho, nome_arquivo: path.posix.basename(caminho) };
  await arquivos.mover(doc.caminho, caminho);
  try {
    await db.query('UPDATE documentos SET ? WHERE id = ?', [campos, doc.id]);
  } catch (erro) {
    await arquivos.mover(caminho, doc.caminho);
    throw erro;
  }
}

router.get('/', async (req, res) => {
  const area = [...analise.AREAS, 'correcao'].includes(req.query.area) ? req.query.area : null;
  const [lista] = await db.execute(
    `${LISTA} ${area ? 'WHERE d.area = ?' : ''} ORDER BY d.id DESC LIMIT 200`,
    area ? [area] : [],
  );
  res.json(lista);
});

router.get('/opcoes', async (req, res) => {
  res.json({
    tipos: Object.fromEntries(Object.entries(analise.TIPOS).map(([id, t]) => [id, t.rotulo])),
    colaboradores: await todosColaboradores(),
    iaAtiva: groq.ativo(),
  });
});

// Só lê o arquivo e sugere os dados de cadastro; quem confirma e salva é a pessoa. Nada é gravado.
router.post('/analisar-novo', express.raw({ type: 'application/octet-stream', limit: '10mb' }), async (req, res) => {
  const extensao = Buffer.isBuffer(req.body) ? formatoDe(req.body) : null;
  if (!extensao) throw new ErroHttp(422, 'Envie um arquivo PDF, JPG ou PNG.');
  const texto = extensao === 'pdf' ? await identificar.lerTexto(req.body) : '';
  res.json({ lido: Boolean(texto.trim()), sugestoes: analise.dadosDeAdmissao(texto) });
});

router.post('/', express.raw({ type: 'application/octet-stream', limit: '10mb' }), async (req, res) => {
  const nomeOriginal = path.basename(cabecalho(req, 'x-nome-arquivo', 400)).slice(-200);
  const extensao = Buffer.isBuffer(req.body) ? formatoDe(req.body) : null;
  if (!nomeOriginal || !extensao) throw new ErroHttp(422, 'Envie um arquivo PDF, JPG ou PNG.');

  const modo = req.get('x-modo') || 'colaborador';
  if (!MODOS.includes(modo)) throw new ErroHttp(422, 'Modo de envio inválido.');
  const tituloInformado = cabecalho(req, 'x-titulo', 100) || null;
  const recorrente = req.get('x-recorrente') === '1';

  const colaboradores = await todosColaboradores();
  let forcado = null;
  if (req.get('x-colaborador-id')) {
    forcado = colaboradores.find((c) => String(c.id) === req.get('x-colaborador-id'));
    if (!forcado || modo !== 'colaborador') throw new ErroHttp(422, 'Colaborador não encontrado.');
  }

  const hash = crypto.createHash('sha256').update(req.body).digest('hex');
  const repetido = async () => {
    const [[d]] = await db.execute('SELECT nome_arquivo FROM documentos WHERE hash = ?', [hash]);
    if (d) throw new ErroHttp(409, `Este arquivo já foi enviado como ${d.nome_arquivo}.`);
  };
  await repetido();

  const texto = extensao === 'pdf' ? await identificar.lerTexto(req.body) : '';
  const a = await identificar.analisar({
    nomeOriginal, texto, colaboradores, modo, colaborador: forcado, tituloInformado,
  });

  const id = await emFila(async () => {
    await repetido();
    const destino = analise.montarDestino({
      tipo: a.tipo, colaborador: a.colaborador, colaboradores, data: a.data.data, cid: a.cid, nomeOriginal, extensao, titulo: a.titulo,
    });
    const caminho = await arquivos.caminhoLivre(destino.pasta, destino.nome);
    await arquivos.gravar(caminho, req.body);
    try {
      const [r] = await db.query('INSERT INTO documentos SET ?', [{
        nome_original: nomeOriginal,
        nome_arquivo: path.posix.basename(caminho),
        caminho,
        tipo: a.tipo,
        area: destino.area,
        colaborador_id: a.colaborador?.id ?? null,
        titulo: a.titulo?.slice(0, 80) ?? null,
        data_documento: a.data.data,
        origem_data: a.data.origem,
        cid: a.cid,
        identificado_por: a.por,
        tamanho: req.body.length,
        hash,
      }]);
      return r.insertId;
    } catch (erro) {
      await arquivos.remover(caminho);
      throw erro;
    }
  });

  // Boleto a pagar: o arquivo já está guardado; se o pagamento falhar, a pessoa é avisada
  let pagamento = null;
  let aviso = a.aviso;
  if (modo === 'boleto') {
    try {
      const nome = tituloInformado || (a.titulo ? a.titulo[0].toUpperCase() + a.titulo.slice(1) : null);
      pagamento = await registrarPagamento({ titulo: nome, boleto: a.boleto, recorrente });
      if (!pagamento) aviso = 'Arquivado, mas não encontrei a linha digitável: o pagamento não foi criado. Cadastre em Pagamentos.';
    } catch (erro) {
      console.error(erro);
      aviso = 'Arquivado, mas não foi possível criar o pagamento. Cadastre em Pagamentos.';
    }
  }
  // titular e endereço só voltam na resposta, para conferência; não são guardados
  res.status(201).json({
    ...(await buscar(id)), pagamento, aviso, nome_detectado: a.nomeDetectado, titular: a.titular, endereco: a.endereco,
  });
});

// Põe em ordem o que já foi enviado: refaz a análise dos que estão em correção e leva os demais para as pastas atuais.
router.post('/reorganizar', async (req, res) => {
  const colaboradores = await todosColaboradores();
  const resumo = { resolvidos: 0, movidos: 0, restam: 0, erros: 0 };
  await emFila(async () => {
    const [docs] = await db.query('SELECT * FROM documentos ORDER BY id');
    for (const d of docs) {
      try {
        const extensao = path.extname(d.caminho).slice(1);
        if (d.area === 'correcao') {
          const texto = extensao === 'pdf' ? await identificar.lerTexto(await arquivos.ler(d.caminho)) : '';
          const a = await identificar.analisar({ nomeOriginal: d.nome_original, texto, colaboradores, usarIa: false });
          if (!a.tipo || !(a.colaborador || analise.TIPOS[a.tipo].semColaborador)) {
            resumo.restam += 1;
            continue;
          }
          // sem data no conteúdo, vale a que o documento já tinha
          const data = a.data.origem === 'recebimento' ? { data: d.data_documento, origem: d.origem_data } : a.data;
          const destino = analise.montarDestino({
            tipo: a.tipo, colaborador: a.colaborador, colaboradores, data: data.data, cid: a.cid,
            nomeOriginal: d.nome_original, extensao, titulo: a.titulo,
          });
          await mudarDeLugar(d, destino, {
            tipo: a.tipo,
            colaborador_id: a.colaborador?.id ?? null,
            titulo: a.titulo?.slice(0, 80) ?? null,
            data_documento: data.data,
            origem_data: data.origem,
            cid: a.cid,
            identificado_por: a.por,
          });
          resumo.resolvidos += 1;
        } else {
          const colaborador = colaboradores.find((c) => c.id === d.colaborador_id) ?? null;
          const destino = analise.montarDestino({
            tipo: d.tipo, area: d.area, colaborador, colaboradores, data: d.data_documento, cid: d.cid,
            nomeOriginal: d.nome_original, extensao, titulo: d.titulo,
          });
          if (destino.area === 'correcao' || path.posix.dirname(d.caminho) === destino.pasta) continue;
          await mudarDeLugar(d, { ...destino, nome: d.nome_arquivo }); // muda a pasta e mantém o nome
          resumo.movidos += 1;
        }
      } catch (erro) {
        console.error(erro);
        resumo.erros += 1;
      }
    }
  });
  res.json(resumo);
});

// Correção manual: renomeia, move e aprende com o nome original.
router.put('/:id', async (req, res) => {
  const id = idDaRota(req);
  const d = validar(req.body, {
    tipo: { opcoes: Object.keys(analise.TIPOS), obrigatorio: true },
    area: { opcoes: analise.AREAS },
    colaborador_id: { tipo: 'inteiro' },
    data_documento: { tipo: 'data', obrigatorio: true },
    cid: { max: 5 },
  });
  const erro = (campo, texto) => { throw new ErroHttp(422, 'Confira os campos destacados.', { [campo]: texto }); };
  if (d.cid && !/^[a-z]\d{2}(\.\d)?$/i.test(d.cid)) erro('cid', 'CID no formato J11 ou M54.5.');

  const colaboradores = await todosColaboradores();
  const semColaborador = analise.TIPOS[d.tipo].semColaborador;
  const colaborador = semColaborador ? null : colaboradores.find((c) => c.id === d.colaborador_id);
  if (!semColaborador && !colaborador) erro('colaborador_id', 'Escolha o colaborador.');
  const cid = analise.SAUDE.includes(d.tipo) ? d.cid?.toUpperCase() ?? null : null;

  await emFila(async () => {
    const atual = await buscar(id);
    const destino = analise.montarDestino({
      tipo: d.tipo, area: d.area, colaborador, colaboradores, data: d.data_documento, cid,
      nomeOriginal: atual.nome_original, extensao: path.extname(atual.caminho).slice(1), titulo: atual.titulo,
    });
    await mudarDeLugar(atual, destino, {
      tipo: d.tipo,
      colaborador_id: colaborador?.id ?? null,
      data_documento: d.data_documento,
      origem_data: d.data_documento === atual.data_documento ? atual.origem_data : 'manual',
      cid,
      identificado_por: 'manual',
    });

    const chave = analise.chaveDeAprendizado(atual.nome_original, colaboradores);
    if (chave && d.tipo !== atual.tipo) {
      await db.execute(
        'INSERT INTO aprendizados (chave, tipo) VALUES (?, ?) AS novo ON DUPLICATE KEY UPDATE tipo = novo.tipo',
        [chave, d.tipo],
      );
    }
  });
  res.json(await buscar(id));
});

router.get('/:id/arquivo', async (req, res, next) => {
  const d = await buscar(idDaRota(req));
  res.download(arquivos.absoluto(d.caminho), d.nome_arquivo, { dotfiles: 'allow' }, (erro) => {
    if (erro && !res.headersSent) next(new ErroHttp(404, 'Arquivo não encontrado na pasta.'));
  });
});

router.delete('/:id', async (req, res) => {
  const id = idDaRota(req);
  await emFila(async () => {
    const d = await buscar(id);
    await arquivos.remover(d.caminho);
    await db.execute('DELETE FROM documentos WHERE id = ?', [id]);
  });
  res.status(204).end();
});

module.exports = router;
