-- Pessoas que acessam o sistema (equipe de RH)
CREATE TABLE IF NOT EXISTS usuarios_rh (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nome          VARCHAR(120) NOT NULL,
  email         VARCHAR(160) NOT NULL UNIQUE,
  senha_hash    VARCHAR(100) NOT NULL,
  perfil        ENUM('admin','rh') NOT NULL DEFAULT 'rh',
  ativo         TINYINT(1) NOT NULL DEFAULT 1,
  criado_em     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Colaboradores da empresa (não fazem login nesta fase)
CREATE TABLE IF NOT EXISTS colaboradores (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  matricula       VARCHAR(30)  NOT NULL UNIQUE,
  nome            VARCHAR(120) NOT NULL,
  email           VARCHAR(160) NULL,
  cargo           VARCHAR(100) NOT NULL,
  setor           VARCHAR(100) NOT NULL,
  vinculo         ENUM('clt','terceirizado','estagio','pj','aprendiz') NOT NULL DEFAULT 'clt',
  data_admissao   DATE NOT NULL,
  status          ENUM('ativo','ferias','afastado','desligado') NOT NULL DEFAULT 'ativo',
  data_desligamento DATE NULL,
  motivo_desligamento ENUM('demissao','pedido','outro') NULL,
  criado_em       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_colab_nome (nome),
  INDEX idx_colab_setor (setor),
  INDEX idx_colab_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Férias lançadas. Os períodos são calculados a partir da data de admissão.
CREATE TABLE IF NOT EXISTS ferias (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  colaborador_id INT UNSIGNED NOT NULL,
  periodo        SMALLINT UNSIGNED NOT NULL,           -- 1 = primeiro ano de casa
  data_inicio    DATE NULL,                            -- NULL: quitado antes do sistema
  dias           TINYINT UNSIGNED NOT NULL,
  abono_dias     TINYINT UNSIGNED NOT NULL DEFAULT 0,  -- dias vendidos
  criado_em      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (colaborador_id) REFERENCES colaboradores(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Pagamentos com vencimento
CREATE TABLE IF NOT EXISTS compromissos (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  titulo          VARCHAR(140) NOT NULL,
  categoria       ENUM('salario','boleto','outro') NOT NULL,
  vencimento      DATE NOT NULL,                   -- o próximo em aberto
  dia_mes         TINYINT UNSIGNED NOT NULL,       -- dia original, para os mensais
  recorrente      TINYINT(1) NOT NULL DEFAULT 0,
  valor           DECIMAL(11,2) NULL,
  linha_digitavel CHAR(47) NULL,
  concluido_em    DATE NULL,
  criado_em       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_comp_aberto (concluido_em, vencimento)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Certificados de Aprovação dos equipamentos
CREATE TABLE IF NOT EXISTS cas (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  numero      VARCHAR(10) NOT NULL UNIQUE,
  equipamento VARCHAR(120) NOT NULL,
  validade    DATE NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS entregas_epi (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  colaborador_id INT UNSIGNED NOT NULL,
  ca_id          INT UNSIGNED NOT NULL,
  data_entrega   DATE NOT NULL,
  trocar_ate     DATE NULL,
  devolvido_em   DATE NULL,
  FOREIGN KEY (colaborador_id) REFERENCES colaboradores(id) ON DELETE CASCADE,
  FOREIGN KEY (ca_id) REFERENCES cas(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Documentos arquivados (o conteúdo fica na pasta de documentos)
CREATE TABLE IF NOT EXISTS documentos (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  nome_original    VARCHAR(200) NOT NULL,
  nome_arquivo     VARCHAR(255) NOT NULL,
  caminho          VARCHAR(500) NOT NULL,
  tipo             VARCHAR(30) NULL,
  area             ENUM('profissional','pessoal','dependentes','empresa','correcao') NOT NULL,
  colaborador_id   INT UNSIGNED NULL,
  titulo           VARCHAR(80) NULL,          -- tirado do conteúdo; nomeia documentos sem pessoa
  data_documento   DATE NOT NULL,
  origem_data      ENUM('documento','arquivo','recebimento','manual') NOT NULL,
  cid              VARCHAR(5) NULL,
  identificado_por ENUM('regra','aprendizado','ia','manual','nenhum') NOT NULL,
  tamanho          INT UNSIGNED NOT NULL,
  hash             CHAR(64) NOT NULL UNIQUE,  -- evita o mesmo arquivo duas vezes
  criado_em        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (colaborador_id) REFERENCES colaboradores(id) ON DELETE SET NULL,
  INDEX idx_doc_area (area)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- O que o RH ensinou ao corrigir um documento
CREATE TABLE IF NOT EXISTS aprendizados (
  chave VARCHAR(120) PRIMARY KEY,
  tipo  VARCHAR(30) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Base dos indicadores
CREATE TABLE IF NOT EXISTS ocorrencias (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  colaborador_id INT UNSIGNED NOT NULL,
  tipo           ENUM('falta','atestado','afastamento','hora_extra') NOT NULL,
  data           DATE NOT NULL,               -- primeiro dia
  dias           SMALLINT UNSIGNED NULL,      -- ausências
  horas          DECIMAL(4,2) NULL,           -- horas extras
  observacao     VARCHAR(200) NULL,
  criado_em      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (colaborador_id) REFERENCES colaboradores(id) ON DELETE CASCADE,
  INDEX idx_ocorrencia_data (data)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
