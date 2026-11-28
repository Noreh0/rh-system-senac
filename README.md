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

## Roteiro

1. Prazos e lembretes (salários, boletos, EPI, férias)
2. Indicadores (faltas, atestados, afastamentos, desligamentos, horas extras)
3. Documentos: OneDrive (Microsoft Graph), renomeação e organização
4. Assistente com IA

## Antes de usar dados reais

- HTTPS e `NODE_ENV=production`
- Usuário do MySQL próprio da aplicação, sem ser `root`
- Revisão de LGPD: atestados e CID são dados sensíveis de saúde
- Registro de auditoria (quem alterou o quê) e backups
- Não enviar dados reais para APIs de IA gratuitas
