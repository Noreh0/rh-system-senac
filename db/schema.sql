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
  criado_em       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  atualizado_em   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_colab_nome (nome),
  INDEX idx_colab_setor (setor),
  INDEX idx_colab_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
