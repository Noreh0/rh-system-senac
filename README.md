# RH System

Plataforma gratuita para centralizar o trabalho do RH.
Stack: Node (Express), MySQL, HTML/CSS/JS nativos e GSAP.

## Como rodar

1. `npm install`
2. Copie `.env.example` para `.env` e preencha `DB_PASSWORD`, `JWT_SECRET` e `ADMIN_SENHA`.
3. `npm run db:demo` (banco, tabelas, administrador e colaboradores fictícios) ou `npm run db:init` (sem dados fictícios).
4. `npm run dev` e abra http://localhost:3000

Testes: `npm test` (usa um banco separado, `<DB_NAME>_test`, apagado ao final).

## O que já existe

- Landing page, login e painel
- CRUD de colaboradores (busca, filtro e paginação)
- CRUD da equipe de RH (perfis `admin` e `rh`)
- Visão geral por situação e setor
- Férias: avisos a partir da admissão, lançamento com parcelas e abono (CLT e aprendiz)

Ao atualizar o código, rode `npm run db:init` de novo para criar as tabelas novas.

- Pagamentos: salários e boletos, repetição mensal e leitura do vencimento no PDF do boleto
- EPI: entregas por colaborador, validade do CA e data de troca

- Documentos: envio por opções (colaborador, novo funcionário, empresa, boletos), nome pelo conteúdo, pastas por pessoa/empresa e correção manual

- Indicadores: faltas, atestados, afastamentos, horas extras e desligamentos, com gráficos, CSV e impressão

- Assistente: perguntas sobre os dados cadastrados

## Assistente

Não é um modelo treinado: ele entende a pergunta, consulta o banco na hora e monta a resposta no
servidor. Nenhum registro é enviado à IA. Com `GROQ_API_KEY`, só a pergunta (nomes cadastrados e
números mascarados) vai ao Groq, e apenas quando as regras locais não entendem. Não lê o conteúdo
dos documentos e não guarda a conversa.

## Indicadores

Os lançamentos são manuais (Colaboradores → Ocorrências); não há importação de ponto nem criação
automática a partir dos documentos. Ausências contam em dias corridos. O setor é o atual da pessoa.
Taxa de desligamento = desligamentos ÷ média do quadro no início e no fim do período.

## Documentos e IA

Na tela Documentos você escolhe o que vai enviar:

- **Documentos de colaboradores**: o sistema lê o conteúdo (nome, tipo, data, CID), não o nome do arquivo.
  Escolher o colaborador antes vale para fotos e PDFs escaneados.
- **Novo funcionário**: lê a ficha ou o contrato, sugere matrícula, nome, cargo, setor, vínculo e admissão;
  você confere, cadastra e os arquivos já vão para a pasta da pessoa.
- **Documentos da empresa**: contratos, notas fiscais, certidões; o nome vem do título dentro do documento.
- **Boletos a pagar**: arquiva e cria o pagamento (vencimento e valor da linha digitável), com opção
  "repete todo mês". Mesmo nome de pagamento = atualiza, não duplica.
- **Boletos passados**: só arquiva.

Documentos pessoais reconhecidos pelo conteúdo: carteira de trabalho digital, título de eleitor, CNH/RG,
comprovante de residência (fatura de energia, água ou gás) e dependentes. Cada formato tem sua leitura
do dono do documento (o nome pode vir antes ou depois do rótulo, e os nomes dos pais são ignorados) e da
data de emissão (não a de nascimento). No comprovante, o endereço lido aparece na resposta do envio para
conferência e não é guardado. Se o dono do documento não é a pessoa escolhida (por exemplo, fatura no nome
de um familiar), o arquivo é guardado com um aviso.

Fichas em tabela (rótulo e valor na mesma linha, como "Cargo Auxiliar de Logística") também são lidas:
ficha de registro, ficha de EPI e ASO. Um ASO em branco ou incompleto (sem data do exame, conclusão ou
médico) é guardado com aviso.

Pastas em `DOCUMENTOS_DIR`:

```
colaboradores/<matricula>_<nome>/profissional|pessoal|dependentes/<grupo>/mm_aa/tipo_nome_dd_mm_aa[_cid_x].ext
empresa/boletos|documentos|notas_fiscais|certidoes/mm_aa/...
correcao/mm_aa/...   (o que não foi identificado; corrija na lista)
```

A pasta da pessoa nasce no cadastro e o esqueleto de `colaboradores`, `empresa` e `correcao` é criado ao
iniciar o servidor. O botão **Reorganizar pastas** refaz a análise do que está em correção e leva os
documentos antigos para este formato (rode `npm run db:init` antes, para criar a coluna `titulo`).

Para usar o OneDrive agora, aponte `DOCUMENTOS_DIR` para uma pasta local sincronizada (nunca um link;
a integração direta pela Microsoft Graph ainda não existe). Mova ou renomeie arquivos só pelo sistema,
senão o registro perde o arquivo.

Com `GROQ_API_KEY`, a IA é consultada apenas quando as regras não identificam o tipo, e sugere também
um título. Vai um trecho de até 1500 caracteres com nomes cadastrados, números, e-mails e CID mascarados.
A máscara não é garantia: nomes de pessoas não cadastradas e endereços podem passar. Use só arquivos
fictícios. A leitura de dados do novo funcionário é local e nunca passa pela IA.
Imagens e PDFs escaneados não têm texto: dependem do colaborador escolhido ou da correção manual.

"Aprender" aqui é guardar o tipo escolhido numa correção para arquivos com o mesmo nome base;
não há treinamento de modelo.

## Limites dos prazos

Feriados não são considerados. A leitura de boleto usa a linha digitável de boletos bancários;
PDF escaneado e guias de arrecadação precisam ser preenchidos à mão. A validade do CA é digitada
pelo RH (sem consulta automática).

## Limites das férias

Os avisos aparecem no painel (sem e-mail por enquanto). O cálculo usa 30 dias por período e não
considera faltas (art. 130 da CLT), perda por afastamento longo (art. 133), feriados na data de
início nem regras de convenção coletiva. Confirme com o DP antes de usar em produção.

## Roteiro

1. Lembretes por e-mail e consulta automática de CA
2. Importação do ponto para faltas e horas extras
3. Documentos: conexão direta com o OneDrive (Microsoft Graph) e OCR para escaneados
4. Assistente: busca no conteúdo dos documentos e modelo local

## Antes de usar dados reais

- HTTPS e `NODE_ENV=production`
- Usuário do MySQL próprio da aplicação, sem ser `root`
- Revisão de LGPD: atestados e CID são dados sensíveis de saúde
- Registro de auditoria (quem alterou o quê) e backups
- Não enviar dados reais para APIs de IA gratuitas

## Publicar no Render

1. O código precisa estar em um repositório Git **privado** (GitHub ou GitLab). O `.env` e a pasta `storage` já ficam de fora.
2. **Banco:** o Render não tem MySQL gerenciado. Use um MySQL externo com conexão criptografada
   (por exemplo Aiven ou TiDB Cloud; confira o plano gratuito vigente) e defina `DB_SSL=true`.
3. **Web Service** (Node): Build `npm install`, Start `npm start`. Variáveis de ambiente:
   `NODE_ENV=production`, `JWT_SECRET` (48+ caracteres aleatórios), `DB_HOST`, `DB_PORT`, `DB_USER`,
   `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true`, `DOCUMENTOS_DIR=/var/data/documentos` e, se quiser a IA, `GROQ_API_KEY`.
   O Render define `PORT` sozinho.
4. **Documentos:** o disco do Render é apagado a cada deploy e reinício. Para guardar arquivos é preciso um
   **Disk** (plano pago) montado em `/var/data`. No plano gratuito os documentos somem.
5. **Criar as tabelas e o administrador** uma vez, do seu computador, apontando para o banco da nuvem
   (as senhas ficam só no terminal, nunca no git):
   `DB_HOST=... DB_USER=... DB_PASSWORD=... DB_NAME=... DB_SSL=true ADMIN_EMAIL=... ADMIN_SENHA=... npm run db:init`
6. Com dados reais de funcionários, trate como dados pessoais (LGPD): repositório privado, senhas fortes e acesso só da equipe de RH.
