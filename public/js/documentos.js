import { api } from './api.js';
import { el, dataBr, selo } from './dom.js';

const $ = (s) => document.querySelector(s);
const AREAS = {
  profissional: 'Profissional',
  pessoal: 'Pessoal',
  dependentes: 'Dependentes',
  empresa: 'Empresa',
  correcao: 'Para corrigir',
};
const CORES = { profissional: 'ferias', pessoal: 'ativo', dependentes: 'afastado', empresa: '', correcao: 'desligado' };
const IDENTIFICADO = { regra: 'regra', aprendizado: 'aprendizado', ia: 'IA', manual: 'correção manual', nenhum: 'não identificado' };
const ACEITOS = /\.(pdf|jpe?g|png)$/i;

let opcoes = { tipos: {}, colaboradores: [], iaAtiva: false };
let editando = null;
let aoMudar = () => {};

const botao = (texto, classe, onclick) =>
  el('button', { type: 'button', className: `botao ${classe} pequeno`, textContent: texto, onclick });
const mensagemDe = (erro) => Object.values(erro.campos ?? {}).join(' ') || erro.message;

export async function carregarDocumentos() {
  const area = $('#filtro-area').value;
  const [lista, novas] = await Promise.all([api(`/documentos${area ? `?area=${area}` : ''}`), api('/documentos/opcoes')]);
  opcoes = novas;
  const escolhido = $('#envio-colaborador').value;
  $('#envio-colaborador').replaceChildren(
    opcao('', 'Identificar pelo documento'),
    ...opcoes.colaboradores.map((c) => opcao(c.id, `${c.nome} (${c.matricula})`)),
  );
  $('#envio-colaborador').value = escolhido;
  $('#ia-estado').textContent = opcoes.iaAtiva
    ? 'IA ligada: usada só quando as regras não identificam o tipo, com dados pessoais mascarados.'
    : 'IA desligada: sem GROQ_API_KEY no .env, valem as regras locais.';
  $('#lista-documentos').replaceChildren(
    ...(lista.length
      ? lista.map(linha)
      : [el('p', { className: 'suave', textContent: 'Nenhum documento aqui ainda.' })]),
  );
}

function linha(d) {
  const detalhes = [
    d.caminho.slice(0, d.caminho.lastIndexOf('/')),
    opcoes.tipos[d.tipo] ?? 'tipo não identificado',
    d.colaborador,
    `${dataBr(d.data_documento)}${d.origem_data === 'recebimento' ? ' (data do recebimento)' : ''}`,
    `identificado por: ${IDENTIFICADO[d.identificado_por]}`,
    d.nome_original === d.nome_arquivo ? null : `enviado como ${d.nome_original}`,
  ].filter(Boolean).join(' · ');

  return el('div', { className: 'aviso-ferias documento' },
    el('div', {}, el('strong', { textContent: d.nome_arquivo }), el('span', { className: 'suave', textContent: detalhes })),
    selo(CORES[d.area], AREAS[d.area]),
    el('div', { className: 'aviso-botoes' },
      el('a', { className: 'botao secundario pequeno', href: `/api/documentos/${d.id}/arquivo`, textContent: 'Baixar' }),
      botao('Corrigir', 'secundario', () => abrirCorrecao(d)),
      botao('Excluir', 'perigo', async () => {
        if (!confirm(`Excluir "${d.nome_arquivo}"? O arquivo é apagado da pasta e não tem como desfazer.`)) return;
        $('#aviso').textContent = '';
        try {
          await api(`/documentos/${d.id}`, { metodo: 'DELETE' });
          aoMudar();
        } catch (erro) {
          $('#aviso').textContent = erro.message;
        }
      })));
}

const AJUDA = {
  colaborador: 'O sistema lê o conteúdo, identifica o colaborador e guarda na pasta dele. Escolha o colaborador abaixo se o arquivo for foto ou PDF escaneado.',
  novo: 'Envie a ficha ou o contrato: o sistema lê o que conseguir, você confere os dados, cadastra e os arquivos já vão para a pasta do novo funcionário.',
  empresa: 'Contratos, notas fiscais e certidões da empresa. O nome do arquivo vem do título dentro do documento.',
  boleto: 'Guarda o boleto em Empresa e cria o pagamento com vencimento e valor lidos da linha digitável. Se já existe um pagamento com o mesmo nome, ele é atualizado.',
  boleto_passado: 'Só arquiva boletos antigos em Empresa. Nenhum pagamento é criado.',
};

const modoAtual = () => document.querySelector('input[name="modo"]:checked').value;

async function enviarArquivo(arquivo, extras = {}) {
  if (!ACEITOS.test(arquivo.name)) throw new Error('Envie PDF, JPG ou PNG.');
  if (arquivo.size > 10 * 1024 * 1024) throw new Error('Arquivo maior que 10 MB.');
  const resposta = await fetch('/api/documentos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name), ...extras },
    body: arquivo,
  });
  const dados = await resposta.json().catch(() => ({}));
  if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível enviar.');
  return dados;
}

/** Cabeçalhos do envio de acordo com a opção marcada. */
function cabecalhosDoModo(modo) {
  const h = { 'X-Modo': modo };
  if (modo === 'colaborador' && $('#envio-colaborador').value) h['X-Colaborador-Id'] = $('#envio-colaborador').value;
  if (modo === 'boleto') {
    if ($('#envio-titulo').value.trim()) h['X-Titulo'] = encodeURIComponent($('#envio-titulo').value.trim());
    if ($('#envio-recorrente').checked) h['X-Recorrente'] = '1';
  }
  return h;
}

function descreverEnvio(d) {
  const partes = [d.caminho];
  if (d.pagamento) partes.push(`pagamento ${{ criado: 'criado', atualizado: 'atualizado', existente: 'já existia' }[d.pagamento.acao]}`);
  if (d.tipo === 'residencia' && d.endereco) {
    const { logradouro, cidade, uf } = d.endereco;
    partes.push(`endereço lido: ${[logradouro, [cidade, uf].filter(Boolean).join('/')].filter(Boolean).join(', ')}${d.titular ? ` (em nome de ${d.titular})` : ''}`);
  }
  if (d.aviso) partes.push(d.aviso);
  if (d.area === 'correcao') {
    partes.push(d.nome_detectado
      ? `o documento cita "${d.nome_detectado}", que não está cadastrado: use "Novo funcionário" ou corrija depois`
      : 'não identifiquei com segurança: corrija na lista abaixo');
  }
  return partes.join(' · ');
}

// Um de cada vez, mostrando para onde cada arquivo foi.
async function enviarVarios(arquivos, extras) {
  const entrada = $('#envio');
  const resultado = $('#envio-resultado');
  entrada.disabled = true;
  for (const arquivo of arquivos) {
    const item = el('li', { textContent: `${arquivo.name}: enviando…` });
    resultado.append(item);
    try {
      item.textContent = `${arquivo.name} → ${descreverEnvio(await enviarArquivo(arquivo, extras))}`;
    } catch (erro) {
      item.textContent = `${arquivo.name}: ${erro.message}`;
      item.className = 'erro-campo';
    }
  }
  entrada.disabled = false;
  entrada.value = '';
  aoMudar();
}

// Novo funcionário: lê os arquivos, preenche o que achar e espera a confirmação.
let arquivosNovos = [];

async function prepararNovo(arquivos) {
  const form = $('#form-novo-funcionario');
  arquivosNovos = arquivos;
  form.hidden = !arquivos.length;
  if (!arquivos.length) return;
  form.querySelector('.mensagem').textContent = '';
  $('#novo-ajuda').textContent = 'Lendo os arquivos…';
  const achados = {};
  let leu = false;
  for (const arquivo of arquivos) {
    if (!ACEITOS.test(arquivo.name) || arquivo.size > 10 * 1024 * 1024) continue;
    try {
      const resposta = await fetch('/api/documentos/analisar-novo', {
        method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: arquivo,
      });
      const dados = await resposta.json().catch(() => ({}));
      if (!resposta.ok) continue;
      leu ||= dados.lido;
      for (const [campo, valor] of Object.entries(dados.sugestoes)) if (valor && !achados[campo]) achados[campo] = valor;
    } catch { /* sem conexão: o formulário fica para preencher à mão */ }
  }
  const campos = form.elements;
  for (const campo of ['matricula', 'nome', 'email', 'cargo', 'setor', 'vinculo', 'data_admissao']) {
    campos[campo].value = achados[campo] ?? (campo === 'vinculo' ? 'clt' : '');
  }
  $('#novo-ajuda').textContent = leu
    ? 'Preenchi o que consegui ler. Confira tudo antes de cadastrar; o que faltar é com você.'
    : 'Não consegui ler texto nestes arquivos (foto ou PDF escaneado). Preencha os dados à mão.';
}

async function cadastrarNovo(evento) {
  evento.preventDefault();
  const form = evento.target;
  const campos = form.elements;
  const mensagem = form.querySelector('.mensagem');
  const salvar = form.querySelector('[type="submit"]');
  mensagem.textContent = '';
  salvar.disabled = true;
  try {
    const criado = await api('/colaboradores', {
      metodo: 'POST',
      corpo: {
        matricula: campos.matricula.value.trim(), nome: campos.nome.value.trim(), email: campos.email.value.trim(),
        cargo: campos.cargo.value.trim(), setor: campos.setor.value.trim(), vinculo: campos.vinculo.value,
        data_admissao: campos.data_admissao.value, status: 'ativo',
      },
    });
    const arquivos = arquivosNovos;
    form.hidden = true;
    arquivosNovos = [];
    $('#envio').value = '';
    $('#envio-resultado').append(el('li', { textContent: `${criado.nome} cadastrado(a) com a pasta própria.` }));
    await enviarVarios(arquivos, { 'X-Colaborador-Id': String(criado.id) });
  } catch (erro) {
    mensagem.textContent = mensagemDe(erro);
  } finally {
    salvar.disabled = false;
  }
}

function atualizarModo() {
  const modo = modoAtual();
  $('#modo-ajuda').textContent = AJUDA[modo];
  $('#campo-colaborador').hidden = modo !== 'colaborador';
  $('#campo-titulo').hidden = modo !== 'boleto';
  $('#campo-recorrente').hidden = modo !== 'boleto';
  $('#form-novo-funcionario').hidden = true;
  arquivosNovos = [];
  $('#envio').value = '';
}

async function reorganizar() {
  const botaoOrganizar = $('#reorganizar');
  const saida = $('#reorganizar-resultado');
  botaoOrganizar.disabled = true;
  saida.textContent = 'Organizando…';
  try {
    const r = await api('/documentos/reorganizar', { metodo: 'POST', corpo: {} });
    saida.textContent = `${r.resolvidos} identificados, ${r.movidos} movidos, ${r.restam} ainda para corrigir${r.erros ? `, ${r.erros} com erro` : ''}.`;
    aoMudar();
  } catch (erro) {
    saida.textContent = erro.message;
  } finally {
    botaoOrganizar.disabled = false;
  }
}

function opcao(value, textContent) {
  return el('option', { value, textContent });
}

function abrirCorrecao(d) {
  editando = d;
  const form = $('#form-documento');
  const campos = form.elements;
  form.querySelector('.mensagem').textContent = '';
  $('#documento-titulo').textContent = d.nome_arquivo;

  campos.tipo.replaceChildren(opcao('', 'Escolha o tipo'), ...Object.entries(opcoes.tipos).map(([v, t]) => opcao(v, t)));
  campos.colaborador_id.replaceChildren(
    opcao('', 'Sem colaborador'),
    ...opcoes.colaboradores.map((c) => opcao(c.id, `${c.nome} (${c.matricula})`)),
  );
  campos.area.replaceChildren(
    opcao('', 'Automática pelo tipo'),
    ...Object.entries(AREAS).filter(([v]) => v !== 'correcao').map(([v, t]) => opcao(v, t)),
  );
  campos.tipo.value = d.tipo ?? '';
  campos.colaborador_id.value = d.colaborador_id ?? '';
  campos.area.value = '';
  campos.data_documento.value = d.data_documento;
  campos.cid.value = d.cid ?? '';
  $('#dialogo-documento').showModal();
}

export function iniciarDocumentos(callback) {
  aoMudar = callback;
  const form = $('#form-documento');
  const dialogo = $('#dialogo-documento');
  dialogo.querySelector('[data-fechar]').addEventListener('click', () => dialogo.close());
  $('#envio').addEventListener('change', (evento) => {
    const arquivos = [...evento.target.files];
    if (!arquivos.length) return;
    const modo = modoAtual();
    if (modo === 'novo') prepararNovo(arquivos);
    else enviarVarios(arquivos, cabecalhosDoModo(modo));
  });
  document.querySelectorAll('input[name="modo"]').forEach((r) => r.addEventListener('change', atualizarModo));
  $('#form-novo-funcionario').addEventListener('submit', cadastrarNovo);
  $('#reorganizar').addEventListener('click', reorganizar);
  atualizarModo();
  $('#filtro-area').addEventListener('change', () => aoMudar());

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const campos = form.elements;
    const corpo = {
      tipo: campos.tipo.value,
      area: campos.area.value,
      colaborador_id: campos.colaborador_id.value ? Number(campos.colaborador_id.value) : null,
      data_documento: campos.data_documento.value,
      cid: campos.cid.value,
    };
    // Mantém a área atual quando o tipo não muda
    if (!corpo.area && corpo.tipo === editando.tipo && editando.area !== 'correcao') corpo.area = editando.area;

    const salvar = form.querySelector('[type="submit"]');
    salvar.disabled = true;
    try {
      await api(`/documentos/${editando.id}`, { metodo: 'PUT', corpo });
      dialogo.close();
      aoMudar();
    } catch (erro) {
      form.querySelector('.mensagem').textContent = mensagemDe(erro);
    } finally {
      salvar.disabled = false;
    }
  });
}
