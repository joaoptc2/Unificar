/**
 * Configuração por variáveis de ambiente, validada com Zod na partida.
 *
 * O servidor se recusa a subir com configuração inválida: um SESSION_SECRET
 * curto ou um APP_URL sem https em produção não são detalhes para descobrir
 * depois, no primeiro login. Os nomes espelham o config.php do PHP onde há
 * equivalente (security.session_lifetime → SESSION_IDLE_SECONDS,
 * security.login_max_attempts → LOGIN_MAX_ATTEMPTS, ...), e os padrões são
 * os mesmos valores.
 */
import { z } from 'zod';
import { lerAcessosPadrao } from './nucleo/acessosPadrao';
import { listaDeIpsIsentos } from './nucleo/ipsIsentos';

const booleano = z
  .enum(['0', '1', 'true', 'false', 'sim', 'nao'])
  .transform((v) => v === '1' || v === 'true' || v === 'sim');

const EsquemaAmbiente = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    /** Endereço público do app (origem dos navegadores). Ex.: https://portal.hospital.org.br */
    APP_URL: z.url(),
    /** Prefixo sob o qual o app novo vive nesta fase (o PHP fica com o resto). */
    BASE_PATH: z
      .string()
      .regex(/^\/[a-z0-9-]+$/, 'BASE_PATH deve ser algo como /app (uma barra, sem barra final)')
      .default('/app'),
    /** Nome de reserva da marca, como app.name no config.php. */
    APP_NAME: z.string().min(1).default('Portal Corporativo'),
    /**
     * Onde o Nginx servia os arquivos gravados. As imagens de uploads/ já saem
     * de UPLOADS_URL (abaixo; vazio = `<LEGACY_URL>/uploads`); o LEGACY_URL
     * fica só como reserva dele e para um caminho gravado fora de uploads/.
     * Nenhum link de tela aponta para o PHP (docs/migracao-total.md, §6, item
     * 19; docs/porte-aparencia.md, XA4).
     */
    LEGACY_URL: z.string().default('/'),
    /**
     * Onde o Nginx serve a pasta uploads/ (logos e fundo da marca, imagens
     * dos layouts e da Intranet), relativo à origem do app ou absoluto
     * (docs/porte-aparencia.md §3.5, XA4). Vazio = `<LEGACY_URL>/uploads`,
     * como hoje; no webapp.env da virada vira `/uploads` e a CSP deixa de
     * listar o endereço do PHP. Padrão a confirmar pelo dono (§4, item 4).
     */
    UPLOADS_URL: z
      .string()
      .regex(/^(?:$|\/[A-Za-z0-9/_.-]*|https?:\/\/[A-Za-z0-9.:-]+(?:\/[A-Za-z0-9/_.-]*)?)$/, {
        message: 'UPLOADS_URL deve ser vazio, um caminho (/uploads) ou http(s)://host/caminho',
      })
      .default(''),
    /**
     * O código dos redirecionamentos dos endereços antigos (a rota pública do
     * tradutor, que o Nginx chama para `/index.php?...`, e o desvio do canal
     * de denúncias no Nginx sem PHP, que o provisionar lê daqui; etapa 11,
     * webapp/docs/virada.md V27): 0 = 302, o padrão, até o fim da
     * contingência R2 (manhã de D+1; um 301 o navegador guarda para sempre e
     * prenderia em /app/ quem voltasse ao PHP); 1 = 301, na limpeza de D+1
     * (virada.md §9): só trocar a variável e reiniciar.
     */
    ENDERECOS_ANTIGOS_PERMANENTE: z
      .enum(['0', '1'], { message: 'ENDERECOS_ANTIGOS_PERMANENTE deve ser 0 (302) ou 1 (301)' })
      .default('0')
      .transform((v) => v === '1'),

    DB_HOST: z.string().default('localhost'),
    DB_PORT: z.coerce.number().int().default(3306),
    /** Socket Unix do MariaDB; quando definido, vence DB_HOST/DB_PORT. */
    DB_SOCKET: z.string().optional(),
    DB_USER: z.string().min(1),
    DB_PASSWORD: z.string().default(''),
    DB_NAME: z.string().regex(/^[A-Za-z0-9_]{1,64}$/),

    REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
    /** Prefixo de todas as chaves no Redis (isola instalações e testes). */
    REDIS_PREFIX: z.string().default('unificar:'),

    /** Segredo das chaves de sessão no Redis (HMAC do ID). Mínimo 32 caracteres. */
    SESSION_SECRET: z.string().min(32, 'SESSION_SECRET precisa de pelo menos 32 caracteres'),
    /** Inatividade máxima — security.session_lifetime do PHP (8 h). */
    SESSION_IDLE_SECONDS: z.coerce.number().int().positive().default(28800),
    /** Teto absoluto da sessão, mesmo com uso contínuo (12 h). */
    SESSION_MAX_SECONDS: z.coerce.number().int().positive().default(43200),

    LOGIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    LOGIN_LOCKOUT_MIN: z.coerce.number().int().positive().default(15),
    /**
     * Teto de falhas por IP (security.login_max_attempts_ip). Alto porque o
     * hospital inteiro sai por um IP só (NAT) e um login certo não apaga as
     * falhas do IP. Calibrar com a medição (docs/correcoes-login-producao.md).
     */
    LOGIN_MAX_ATTEMPTS_IP: z.coerce.number().int().positive().default(100),
    /** IPs/redes CIDR sem o teto do IP, separados por vírgula (security.login_ip_exempt). */
    LOGIN_IP_EXEMPT: z.string().default(''),
    /** Teto de requisições por minuto e por IP nas rotas de login e 2FA. */
    RATE_LIMIT_LOGIN_PER_MIN: z.coerce.number().int().positive().default(20),
    /** Teto de requisições por minuto e por IP no restante do contexto público. */
    RATE_LIMIT_PUBLIC_PER_MIN: z.coerce.number().int().positive().default(120),
    /**
     * Teto por minuto e por IP das folhas da marca e do manifesto (contexto
     * estático; docs/porte-aparencia.md, revisão 1, carga1-02). Alto de
     * propósito: o hospital inteiro pode sair por um IP só (NAT), e cada
     * página aberta pede duas folhas.
     */
    RATE_LIMIT_ESTATICO_PER_MIN: z.coerce.number().int().positive().default(3000),
    /** Validade, em ms, da marca guardada em memória para as folhas (0 desliga; carga1-02). */
    MARCA_CACHE_MS: z.coerce.number().int().min(0).default(2000),

    /**
     * Credenciais e vínculo das contas gravados pela visão
     * unificar_webapp_contas, que não enxerga administradores (pdf2-04).
     * Ligado em produção (o usuário do banco do Node não tem UPDATE nessas
     * colunas de users); desligado nos testes e no desenvolvimento.
     */
    DB_CONTAS_PELA_VISAO: booleano.default(false),
    /**
     * As chaves de settings que o Node grava (registro de execução das
     * tarefas e marcas da limpeza) pela visão unificar_webapp_configuracoes,
     * que só enxerga essas chaves (nucleo/settings.ts). Ligado em produção (o
     * usuário do banco do Node não grava em settings); desligado nos testes e
     * no desenvolvimento. Ligado, a limpeza também apaga a auditoria e a
     * fila de e-mail pelas visões com o piso do alvo
     * (unificar_webapp_auditoria_vencida e unificar_webapp_fila_vencida,
     * nucleo/limpeza.ts): o usuário do banco do Node não tem DELETE direto
     * nessas tabelas (achado seg1-06).
     */
    DB_CONFIGURACOES_PELA_VISAO: booleano.default(false),

    MOODLE_ENABLED: booleano.default(false),
    MOODLE_URL: z.string().default(''),
    MOODLE_SERVICE: z.string().default('moodle_mobile_app'),
    MOODLE_ADMIN_TOKEN: z.string().default(''),
    /**
     * O extendedusernamechars do Moodle está ligado? (moodle.extended_username_chars
     * do PHP). Desligado, o padrão do Moodle, o usuário vai ao Moodle e à chave
     * do limite como o Moodle o lê: minúsculas, sem espaço, só [-.@_a-z0-9].
     */
    MOODLE_EXTENDED_USERNAME_CHARS: booleano.default(false),
    MOODLE_LINK_LABEL: z.string().default('Moodle'),

    /**
     * Acessos padrão das contas criadas pelo login do Moodle (o
     * moodle.default_access do config.php; decisão DA3 de
     * docs/porte-administracao.md): "slug:preset[,slug:preset]", cada preset
     * do catálogo do módulo. Vazio = nenhum acesso. Preset ou módulo
     * desconhecido recusa a partida.
     */
    MOODLE_DEFAULT_ACCESS: z.string().default(''),

    // Conta e Administração — docs/porte-administracao.md §3.5.
    /** Pedidos de recuperação de senha por IP em 15 minutos (XA1): passou → 429. */
    RECUPERACAO_POR_IP: z.coerce.number().int().min(1).max(1000).default(10),
    /** E-mails de recuperação por conta por hora (XA1): passou, a resposta não muda e nada sai. */
    RECUPERACAO_POR_CONTA: z.coerce.number().int().min(1).max(100).default(3),
    /** O mail.dkim_selector do config.php (diagnóstico do DNS, AD82). Vazio = DKIM não verificável. */
    MAIL_DKIM_SELECTOR: z
      .string()
      .regex(/^[A-Za-z0-9._-]{0,63}$/, 'MAIL_DKIM_SELECTOR: só letras, dígitos, ponto, hífen e sublinhado')
      .default(''),
    /**
     * Redes internas aceitas como servidor SMTP ou IMAP (XA17), CIDR separadas
     * por vírgula — o relay interno do hospital. Loopback, link-local e
     * reservados nunca são aceitos, mesmo listados.
     */
    EMAIL_REDES_PERMITIDAS: z.string().default(''),
    /**
     * A trava de rede do SMTP e do IMAP (XA17) fora de produção: em produção
     * ela vale sempre; nos testes e no desenvolvimento, só com 1 (o SMTP de
     * teste roda em 127.0.0.1, que a trava recusa).
     */
    EMAIL_TRAVA_REDE: booleano.default(false),
    /** A pasta sql/migrations da versão publicada (tela de Atualizações, aviso e checkup). */
    MIGRACOES_DIR: z.string().default(''),
    /** O estado.json do backup (tela de status, AD106; checkup). Vazio = nenhum backup registrado. */
    BACKUP_ESTADO: z.string().default(''),
    /** O resultado do último smoke-test --raiz (checkup, AD103). Vazio = sem resultado. */
    SMOKE_ESTADO: z.string().default(''),

    /** Pasta do build do web (apps/web/dist). Sem ela, a API não serve o shell. */
    WEB_DIST: z.string().optional(),

    /**
     * Pasta uploads/ do PHP (UPLOADS_PATH): imagens dos layouts de documentos
     * (uploads/layouts). Sem ela, o cadastro de layouts não grava imagens e o
     * PDF sai sem logo e sem fundo.
     */
    UPLOADS_DIR: z.string().optional(),
    /**
     * STORAGE_PATH do PHP: a raiz PRIVADA dos arquivos (<STORAGE_DIR>/uploads,
     * os tokens storage/uploads/... do RH). Vazio = sem raiz privada
     * (docs/porte-nucleo.md §3.3 e §3.6).
     */
    STORAGE_DIR: z.string().default(''),

    // Serviços do núcleo — docs/porte-nucleo.md §3.6.
    /**
     * O valor EXATO da app.key do config.php: a chave das senhas guardadas
     * (mail.pass, mail.inbox.password, ia.chave; NC29). Vazio = app.key
     * ausente ("sem-chave" do PHP); em produção a fila recusa o vazio
     * (fid1-04) — para um config.php sem app.key, APP_KEY=sem-chave.
     */
    APP_KEY: z.string().default(''),
    // Meu espaço e Assistente (etapa 8; docs/porte-meu-espaco.md §3.5): início
    /**
     * Portas de saída permitidas da caixa de e-mail pessoal (DMS3, XMS8):
     * listas separadas por vírgula; o host vem da pessoa, a porta só destas.
     */
    MEU_EMAIL_PORTAS_IMAP: z
      .string()
      .default('993,143')
      .refine((v) => /^\s*\d{1,5}(\s*,\s*\d{1,5})*\s*$/.test(v), 'lista de portas inválida'),
    MEU_EMAIL_PORTAS_SMTP: z
      .string()
      .default('465,587')
      .refine((v) => /^\s*\d{1,5}(\s*,\s*\d{1,5})*\s*$/.test(v), 'lista de portas inválida'),
    /**
     * Lista de modelos e preços do Assistente (JSON `[{id, rotulo, entrada,
     * saida}]`), usada quando `ia.modelos` não está gravada em settings
     * (DMS6). Ausente nas duas → Assistente indisponível. Nunca no repositório.
     */
    IA_MODELOS: z.string().default(''),
    // Meu espaço e Assistente (etapa 8): fim
    /**
     * A camada "arquivo" da configuração de e-mail (o bloco mail do
     * config.php; NC17): vale para a chave que settings não tem. Vazio =
     * ausente (herda o padrão de fábrica). MAIL_ENCRYPTION aceita tls, ssl ou
     * nenhuma; MAIL_PASS só no webapp.env do servidor, nunca em modelo.
     */
    MAIL_ENABLED: z.string().optional(),
    MAIL_HOST: z.string().optional(),
    MAIL_PORT: z.string().optional(),
    MAIL_ENCRYPTION: z.enum(['', 'tls', 'ssl', 'nenhuma']).optional(),
    MAIL_USER: z.string().optional(),
    MAIL_PASS: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    MAIL_FROM_NAME: z.string().optional(),
    MAIL_REPLY_TO: z.string().optional(),
    MAIL_EHLO: z.string().optional(),
    MAIL_TIMEOUT: z.string().optional(),
    /** mail.lock do config.php: com 1, settings é ignorado e só a camada arquivo vale. */
    MAIL_LOCK: booleano.default(false),
    /**
     * Arquivo que o backup do dia escreve ao terminar bem
     * ({"fim":"AAAA-MM-DD hh:mm:ss","snapshot":"<hex>"}; §4.2). Vazio = a
     * limpeza não apaga (só simula e registra "recusada").
     */
    BACKUP_COMPROVANTE: z.string().default(''),
    /** A limpeza exige o comprovante do backup do dia? 0 só em desenvolvimento e testes. */
    LIMPEZA_EXIGE_BACKUP: booleano.default(true),
    /** Pasta dos pacotes do backup interno (o alvo backup_tmp olha <BACKUP_DIR>/tmp); vazio = alvo pulado. */
    BACKUP_DIR: z.string().default(''),
    /** Pastas do alvo `logs` da limpeza, separadas por ':' (XN13); vazio = alvo pulado. */
    LIMPEZA_LOGS_DIRS: z.string().default(''),
    /** Mensagens por rodada da tarefa fila-email (1..1000). */
    TAREFAS_FILA_LIMITE: z.coerce.number().int().min(1).max(1000).default(300),
    /** Versão publicada (o id curto do commit), gravada no registro de execução das tarefas. */
    UNIFICAR_VERSAO: z
      .string()
      .regex(/^[0-9a-zA-Z._-]{0,40}$/)
      .default(''),

    // PDF gerado no servidor (Chromium headless) — docs/piloto-intranet.md, §5.
    /** Executável do Chromium; vazio = o do playwright-core (PLAYWRIGHT_BROWSERS_PATH). */
    PDF_CHROMIUM_PATH: z.string().default(''),
    PDF_CONCORRENCIA: z.coerce.number().int().min(1).max(16).default(2),
    PDF_FILA_MAX: z.coerce.number().int().min(0).max(200).default(8),
    PDF_ESPERA_MAX_MS: z.coerce.number().int().min(0).default(10000),
    PDF_TEMPO_MAX_MS: z.coerce.number().int().min(100).default(20000),
    PDF_TAMANHO_MAX_MB: z.coerce.number().positive().default(40),
    PDF_PAGINAS_MAX: z.coerce.number().int().positive().default(500),
    PDF_IMAGEM_MAX_MP: z.coerce.number().positive().default(40),
    PDF_IMAGENS_MAX_MP: z.coerce.number().positive().default(150),
    PDF_RENDERIZACOES_POR_NAVEGADOR: z.coerce.number().int().positive().default(100),
    PDF_OCIOSO_MS: z.coerce.number().int().positive().default(300000),
    /**
     * Só para ambientes sem sandbox de usuário (contêiner de CI sem
     * namespaces): desliga o sandbox do Chromium. Recusado em produção.
     */
    PDF_SEM_SANDBOX: booleano.default(false),
    /**
     * Recusa barata, ANTES de abrir o navegador: papel com mais que isto de
     * HTML fora das imagens data: (1,5 MB de texto corrido a 12pt ≈ 600 páginas, pico de ~370 MB no Chromium)
     * → 422 pdf_grande. O teto de páginas só é conferido depois de o Chromium
     * paginar tudo, e um texto de 3 MB já levava o conjunto a ~875 MB.
     */
    PDF_HTML_MAX_MB: z.coerce.number().positive().default(1.5),
    /**
     * Elementos do papel (tags), contados antes de abrir o navegador: o custo
     * do Chromium depende da estrutura, não dos bytes — uma tabela de planilha
     * de 0,9 MB (6 000 linhas × 10 colunas, 223 páginas) passava pelo teto de
     * texto e levava o Chromium a ~1,6 GB (pdf2-01). Calibrado em ~20 KB de
     * PSS por elemento no papel: 25 000 ≈ 500 MB por PDF, ~2 200 linhas de 10
     * colunas ou ~25 000 parágrafos. Acima → 422 pdf_grande.
     */
    PDF_ELEMENTOS_MAX: z.coerce.number().int().positive().default(25_000),
    /**
     * PDFs em andamento (gerando ou na fila) por pessoa. Gerando ao mesmo
     * tempo, no máximo min(PDF_POR_PESSOA, PDF_CONCORRENCIA − 1): sempre
     * sobra uma vaga para os outros (seg-09/pdf2-02).
     */
    PDF_POR_PESSOA: z.coerce.number().int().min(1).max(20).default(2),
    /**
     * carga2-02: o papel INTEIRO de um PDF — texto, capa e as imagens data:
     * do conteúdo, da capa e do layout. PDF_HTML_MAX_MB só mede o texto fora
     * das imagens, e o editor embute a foto inteira: um documento com 4 fotos
     * no texto e 4 na capa (~29 MB) esgotava sozinho o heap de 512 MB e
     * derrubava o processo (com ~22 MB passava, pico de ~740 MB de RSS).
     * Acima → 422 pdf_grande, antes de ler o documento (pelo tamanho gravado)
     * e de novo com o papel montado, antes de abrir o navegador.
     */
    PDF_PAPEL_MAX_MB: z.coerce.number().positive().default(12),
    /**
     * carga2-02: soma dos papéis em montagem para PDF ao mesmo tempo (dois
     * PDFs de 12 MB juntos pesam como um de 24 MB). Não cabe → 503
     * pdf_ocupado com Retry-After. Nunca menor que PDF_PAPEL_MAX_MB.
     * v3-carga_pdf-05: 12, não 16 — duas montagens de 7,7 MB de fotos ao mesmo
     * tempo (cabiam nos 16) levaram o processo a 541 MB de RSS; com 12, ou uma
     * montagem grande ou duas de até 6 MB.
     */
    PDF_MONTAGEM_MAX_MB: z.coerce.number().positive().default(12),
    /**
     * carga2-05: soma dos PDFs prontos que ainda não saíram pelo socket
     * (cliente lento). No teto, o PDF novo recebe 503 pdf_ocupado com
     * Retry-After, antes de ler o documento — como o CSV e o papel.
     */
    PDF_ENTREGA_MAX_MB: z.coerce.number().positive().default(64),

    // Páginas pesadas de documento (papel, cópia pública, editor) —
    // nucleo/documentos/carga.ts e docs/piloto-intranet.md, §5.3.
    /** Teto da memória do conteúdo já sanitizado, reaproveitado entre pedidos (LRU). */
    PAPEL_CACHE_MB: z.coerce.number().min(0).default(64),
    /** Acima disto (conteúdo + capa), o documento conta como grande: vagas e teto por pessoa. */
    PAPEL_PESADO_KB: z.coerce.number().int().min(0).default(1024),
    PAPEL_PESADOS_SIMULTANEOS: z.coerce.number().int().min(1).max(64).default(3),
    PAPEL_PESADOS_FILA: z.coerce.number().int().min(0).max(500).default(12),
    PAPEL_PESADOS_ESPERA_MS: z.coerce.number().int().min(0).default(10000),
    /** Documentos grandes abertos ao mesmo tempo por pessoa (por IP, na cópia pública). */
    PAPEL_PESADOS_POR_PESSOA: z.coerce.number().int().min(1).max(64).default(2),
    /**
     * v3-carga_pdf-01/03: o papel da TELA (impressão, versão, cópia pública,
     * pré-visualização de layout) medido antes de montar — o texto, a capa, o
     * cabeçalho, o rodapé e o modelo de capa do layout, com as variáveis
     * trocadas. Acima → 422 papel_grande. Antes não havia teto: uma capa de
     * 1 MB de "{{titulo}}" dava um papel de 156 MB e dois pedidos derrubavam
     * o processo; um cabeçalho de 9 MB não contava como documento grande.
     */
    PAPEL_MAX_MB: z.coerce.number().positive().default(32),
    /**
     * v3-carga_pdf-03: soma dos papéis grandes da tela em montagem ou à espera
     * de cliente lento. Não cabe → 503 com Retry-After. Nunca menor que
     * PAPEL_MAX_MB.
     */
    PAPEL_MONTAGEM_MAX_MB: z.coerce.number().positive().default(64),
    /** Teto próprio, menor, da página da cópia pública (por IP e por minuto). */
    RATE_LIMIT_PAPEL_PUBLICO_PER_MIN: z.coerce.number().int().positive().default(60),

    // Manutenção, parte (a) — docs/porte-manutencao.md §3.6 (DM8, XM7).
    /** POST públicos do QR do local (limpeza e chamado) por IP em 10 minutos. */
    RATE_LIMIT_MAN_PUBLICO_IP: z.coerce.number().int().positive().default(10),
    /**
     * POST públicos do QR por local, por hora: por local e IP fora da rede
     * isenta; por local e APARELHO (cookie do GET do local) atrás do IP
     * isento (seg1-01, seg2-01).
     */
    RATE_LIMIT_MAN_PUBLICO_LOCAL: z.coerce.number().int().positive().default(60),
    /**
     * POST públicos do QR por local, por hora, atrás do IP isento e SEM o
     * cookie do aparelho: um balde comum pequeno, que não bloqueia quem tem o
     * cookie (seg2-01).
     */
    RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO: z.coerce.number().int().positive().default(10),
    /**
     * POST públicos do QR por local, por hora, somando TODOS os aparelhos da
     * rede isenta (seg3-01): o teto do quarto para o NAT inteiro. Cada aparelho
     * continua com o seu RATE_LIMIT_MAN_PUBLICO_LOCAL; o pedido recusado pelo
     * balde do aparelho não conta aqui (um aparelho sozinho não esgota o quarto).
     */
    RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE: z.coerce.number().int().positive().default(300),
    /**
     * IPs/redes CIDR sem o limite por IP dos POST públicos do QR, além dos de
     * LOGIN_IP_EXEMPT (o IP de saída do hospital, posto lá para o login, já
     * vale aqui: o hospital inteiro sai por um IP só). Para eles o limite por
     * local passa a contar por aparelho, não por IP (seg2-01, DM8); o teto
     * global do contexto público (RATE_LIMIT_PUBLIC_PER_MIN, por IP) continua
     * valendo e é dividido pela rede inteira.
     */
    MAN_PUBLICO_IP_EXEMPT: z.string().default(''),
    /**
     * Teto do CSV e da impressão das OS: acima, 413 sem gerar (XM7). O máximo
     * aceito é 50 000 (carga1-03): com 99 900 linhas três impressões juntas já
     * levavam o processo a 714 MB, acima do heap de 512 MB da unit.
     */
    MAN_CSV_MAX_LINHAS: z.coerce.number().int().min(1).max(50_000).default(20_000),
    /** Etiquetas, CSV e impressão das OS ao mesmo tempo no processo (carga1-02/03); uma por pessoa. */
    MAN_PESADOS_SIMULTANEOS: z.coerce.number().int().min(1).max(10).default(2),
    /** Pedidos pesados esperando vaga (acima → 503). */
    MAN_PESADOS_FILA: z.coerce.number().int().min(0).max(50).default(4),
    /** Espera máxima por uma vaga, em ms (acima → 503). */
    MAN_PESADOS_ESPERA_MS: z.coerce.number().int().min(0).default(10_000),

    // RH, parte (a) — docs/porte-rh.md §3.4 e DR1 (CEP pelo servidor do app).
    /**
     * Endereço base da consulta de CEP (`<base>/<8 dígitos>/json/`). Só o CEP
     * sai; os testes apontam para um servidor falso local.
     */
    RH_CEP_URL: z.string().url().default('https://viacep.com.br/ws'),
    /** Prazo da consulta de CEP, em ms (acima: "não respondeu"). */
    RH_CEP_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(4_000),
    /** Consultas de CEP por pessoa por minuto (acima: 429). */
    RH_CEP_POR_MINUTO: z.coerce.number().int().min(1).max(1_000).default(30),
    /** Teto de linhas do CSV de funcionários (XR13). */
    RH_CSV_MAX_LINHAS: z.coerce.number().int().min(1).max(50_000).default(20_000),
    /**
     * Exportações CSV de funcionários (XR36, carga1-01 da revisão 1): saem em
     * fluxo, em lotes de 500 linhas, mas cada uma segura uma conexão do banco
     * e uma vaga: por pessoa (o resto recebe 429) e no processo, com fila
     * curta e espera máxima (o resto recebe 503).
     */
    RH_CSV_POR_PESSOA: z.coerce.number().int().min(1).max(10).default(1),
    RH_CSV_SIMULTANEOS: z.coerce.number().int().min(1).max(20).default(2),
    RH_CSV_FILA: z.coerce.number().int().min(0).max(100).default(4),
    RH_CSV_ESPERA_MS: z.coerce.number().int().min(0).default(10000),

    // RH, parte (c): início — docs/porte-rh-parte-c.md §3.7 (sem segredo).
    /**
     * Administrador global e as denúncias (DR204, padrão a confirmar pelo
     * dono): `le` = paridade com o PHP (o curinga do administrador lê o
     * canal); `nao` = só quem tem a chave complaints.* dada (preset comissao
     * ou concessão própria) lê, recebe o aviso e baixa o anexo.
     */
    RH_CANAL_ADMIN_GLOBAL: z.enum(['le', 'nao']).default('le'),
    /** Prazo do bilhete de uso único da abertura de denúncia, em minutos (DR201). */
    RH_CANAL_BILHETE_MINUTOS: z.coerce.number().int().min(1).max(120).default(15),
    /**
     * Teto GLOBAL de bilhetes por hora cheia (DR201), contado só na memória do
     * processo e aplicado só a partir do 2º bilhete de cada conta: o 1º de
     * cada conta na hora nunca é negado (revisão 1, seg1-02/carga1-05).
     */
    RH_CANAL_BILHETES_POR_HORA: z.coerce.number().int().min(1).max(100_000).default(500),
    /**
     * Bilhetes por conta por hora cheia (DR201, revisão 1): na memória do
     * processo, pela conta passada num HMAC com sal que troca a cada hora.
     * A tela pede um ao abrir e renova a cada 10 minutos (6 por hora).
     */
    RH_CANAL_BILHETES_POR_CONTA: z.coerce.number().int().min(1).max(1_000).default(12),
    /** Falhas do acompanhamento por endereço (HMAC) em 15 min antes de a mensagem mudar (DR203). */
    RH_CANAL_FALHAS_LIMITE: z.coerce.number().int().min(1).max(10_000).default(30),
    /** Candidaturas públicas por hora por IP (public_apply_max_per_hour, R/config/app.php; RHC62). */
    RH_CANDIDATURAS_POR_HORA: z.coerce.number().int().min(1).max(1_000).default(3),
    /** Data da versão do texto da política de privacidade, AAAA-MM-DD (DR215, XR226). */
    RH_POLITICA_ATUALIZADA_EM: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .default('2026-12-25'),
    // RH, parte (c): fim

    // Envio e download de arquivos dos Documentos — docs/porte-documentos.md, §6 e X14.
    /** Envios (gravação com arquivo) em andamento por pessoa: o resto recebe 429. */
    DOCUMENTOS_ENVIOS_POR_PESSOA: z.coerce.number().int().min(1).max(20).default(2),
    /** Envios em andamento no processo inteiro (cada um segura um descritor, disco e o detector de tipo). */
    DOCUMENTOS_ENVIOS_MAX: z.coerce.number().int().min(1).max(100).default(6),
    /** Downloads de arquivo em andamento por pessoa. */
    DOCUMENTOS_DOWNLOADS_POR_PESSOA: z.coerce.number().int().min(1).max(50).default(4),
    /**
     * Exportações CSV (até 10 000 linhas cada, inteiras na memória até a
     * entrega): por pessoa (o resto recebe 429) e no processo, com fila curta
     * e espera máxima (o resto recebe 503) — carga-01.
     */
    DOCUMENTOS_CSV_POR_PESSOA: z.coerce.number().int().min(1).max(10).default(1),
    DOCUMENTOS_CSV_SIMULTANEOS: z.coerce.number().int().min(1).max(20).default(2),
    DOCUMENTOS_CSV_FILA: z.coerce.number().int().min(0).max(100).default(6),
    DOCUMENTOS_CSV_ESPERA_MS: z.coerce.number().int().min(0).default(10000),

    // Indicadores (Documentos, parte 2) — docs/porte-documentos-parte2.md, XI2 e XI13.
    /** Importação CSV: tamanho máximo do arquivo (o arquivo inteiro fica na memória durante a leitura). */
    DOCUMENTOS_IMPORTACAO_MAX_BYTES: z.coerce.number().int().min(1024).max(52428800).default(2097152),
    /** Importação CSV: linhas depois do cabeçalho (acima, o arquivo é recusado antes de gravar). */
    DOCUMENTOS_IMPORTACAO_MAX_LINHAS: z.coerce.number().int().min(1).max(1000000).default(5000),
    /** Importação CSV: tempo máximo de gravação; passou, para com o total já gravado. */
    DOCUMENTOS_IMPORTACAO_TEMPO_MS: z.coerce.number().int().min(1000).default(60000),
    /** Importações em andamento por pessoa e no processo (o resto recebe 429). */
    DOCUMENTOS_IMPORTACOES_POR_PESSOA: z.coerce.number().int().min(1).max(10).default(1),
    DOCUMENTOS_IMPORTACOES_MAX: z.coerce.number().int().min(1).max(50).default(2),
    /** Pontos de UMA série lidos para a lista e a análise (acima, os mais recentes, com aviso). */
    DOCUMENTOS_SERIE_MAX_PONTOS: z.coerce.number().int().min(100).max(1000000).default(50000),
    /**
     * Pontos de TODAS as séries lidos num pedido da lista de indicadores
     * (carga1-03): acima, as séries mais longas são cortadas nos lançamentos
     * mais recentes, com aviso. O PHP carrega tudo e morre no memory_limit.
     */
    DOCUMENTOS_LISTA_MAX_PONTOS: z.coerce.number().int().min(1000).max(10000000).default(200000),
    /**
     * Tamanho (bytes) da resposta da exportação CSV/JSON de um indicador
     * (carga1-01, carga2-03): estimado no banco antes de ler os lançamentos,
     * com o pior caso do escape das observações (aspas e barras viram 2
     * bytes); acima, recusada. Durante a saída em fluxo, os bytes escritos
     * também são contados, e a resposta é cortada se passar do teto.
     */
    DOCUMENTOS_EXPORTACAO_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(65536)
      .max(1073741824)
      .default(64 * 1024 * 1024),
    /**
     * Tempo máximo (ms) de uma exportação de indicador, da vaga à entrega
     * (carga2-02): quem lê devagar demais tem a conexão cortada e a vaga volta.
     * 10 minutos dão ~110 KB/s para uma exportação no teto de bytes.
     */
    DOCUMENTOS_EXPORTACAO_TEMPO_MS: z.coerce.number().int().min(1000).default(600000),
    /**
     * Lista de indicadores e série de um indicador em andamento por pessoa
     * (carga2-05): acima, 429 — uma pessoa com muitas abas ou um script não
     * ocupa sozinha o pool de conexões do banco.
     */
    DOCUMENTOS_LISTA_POR_PESSOA: z.coerce.number().int().min(1).max(20).default(2),

    // Busca do chat — docs/porte-chat.md §17 (carga2-02). LIKE '%termo%' sobre
    // as mensagens dos canais da pessoa: no processo único do Node, cada uma
    // segura uma das conexões do pool por até segundos.
    /** Buscas em andamento no processo inteiro: o resto recebe 429. */
    CHAT_BUSCAS_SIMULTANEAS: z.coerce.number().int().min(1).max(10).default(2),
    /** Buscas em andamento por pessoa: o resto recebe 429. */
    CHAT_BUSCAS_POR_PESSOA: z.coerce.number().int().min(1).max(5).default(1),
    /** Tempo máximo da consulta da busca no MariaDB (max_statement_time), em ms: acima, 422 "refine o termo". */
    CHAT_BUSCA_TEMPO_MAX_MS: z.coerce.number().int().min(1).max(60000).default(8000),
  })
  .superRefine((v, ctx) => {
    if (v.NODE_ENV === 'production' && !v.APP_URL.startsWith('https://')) {
      ctx.addIssue({ code: 'custom', path: ['APP_URL'], message: 'em produção o APP_URL precisa ser https' });
    }
    if (v.NODE_ENV === 'production' && /troque|exemplo|change-me/i.test(v.SESSION_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SESSION_SECRET'],
        message: 'troque o SESSION_SECRET de exemplo',
      });
    }
    if (v.SESSION_MAX_SECONDS < v.SESSION_IDLE_SECONDS) {
      ctx.addIssue({
        code: 'custom',
        path: ['SESSION_MAX_SECONDS'],
        message: 'o teto absoluto não pode ser menor que a inatividade',
      });
    }
    if (v.NODE_ENV === 'production' && !v.LIMPEZA_EXIGE_BACKUP) {
      ctx.addIssue({
        code: 'custom',
        path: ['LIMPEZA_EXIGE_BACKUP'],
        message: 'em produção a limpeza só apaga com o comprovante do backup do dia',
      });
    }
    if (v.NODE_ENV === 'production' && v.PDF_SEM_SANDBOX) {
      ctx.addIssue({
        code: 'custom',
        path: ['PDF_SEM_SANDBOX'],
        message: 'o sandbox do Chromium não pode ser desligado em produção',
      });
    }
    if (v.PDF_MONTAGEM_MAX_MB < v.PDF_PAPEL_MAX_MB) {
      ctx.addIssue({
        code: 'custom',
        path: ['PDF_MONTAGEM_MAX_MB'],
        message: 'a soma em montagem não pode ser menor que o teto de um papel (PDF_PAPEL_MAX_MB)',
      });
    }
    if (v.PAPEL_MONTAGEM_MAX_MB < v.PAPEL_MAX_MB) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAPEL_MONTAGEM_MAX_MB'],
        message: 'a soma em montagem não pode ser menor que o teto de um papel (PAPEL_MAX_MB)',
      });
    }
    try {
      listaDeIpsIsentos(v.LOGIN_IP_EXEMPT);
    } catch (e) {
      ctx.addIssue({ code: 'custom', path: ['LOGIN_IP_EXEMPT'], message: (e as Error).message });
    }
    try {
      listaDeIpsIsentos(v.MAN_PUBLICO_IP_EXEMPT);
    } catch (e) {
      const mensagem = (e as Error).message.replace('LOGIN_IP_EXEMPT', 'MAN_PUBLICO_IP_EXEMPT');
      ctx.addIssue({ code: 'custom', path: ['MAN_PUBLICO_IP_EXEMPT'], message: mensagem });
    }
    try {
      lerAcessosPadrao(v.MOODLE_DEFAULT_ACCESS);
    } catch (e) {
      ctx.addIssue({ code: 'custom', path: ['MOODLE_DEFAULT_ACCESS'], message: (e as Error).message });
    }
    try {
      listaDeIpsIsentos(v.EMAIL_REDES_PERMITIDAS);
    } catch (e) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_REDES_PERMITIDAS'],
        message: (e as Error).message.replace('LOGIN_IP_EXEMPT', 'EMAIL_REDES_PERMITIDAS'),
      });
    }
    if (v.MOODLE_ENABLED && !/^https?:\/\//.test(v.MOODLE_URL)) {
      ctx.addIssue({ code: 'custom', path: ['MOODLE_URL'], message: 'MOODLE_ENABLED exige MOODLE_URL' });
    }
  });

export type Ambiente = z.infer<typeof EsquemaAmbiente>;

export interface Config extends Ambiente {
  /** Origem (esquema://host:porta) do APP_URL, usada na checagem de Origin. */
  origem: string;
  /** https → cookies Secure e prefixo __Host-. */
  cookieSeguro: boolean;
  nomeCookieSessao: string;
  nomeCookie2fa: string;
}

export function carregarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = EsquemaAmbiente.safeParse(env);
  if (!r.success) {
    throw new Error(`Configuração inválida:\n${z.prettifyError(r.error)}`);
  }
  const a = r.data;
  const url = new URL(a.APP_URL);
  const seguro = url.protocol === 'https:';
  // __Host- exige Secure, Path=/ e nenhum Domain: o navegador recusa o
  // cookie se qualquer um faltar. Em desenvolvimento sobre http não há
  // Secure, então o nome é outro (e o navegador aceita).
  const prefixo = seguro ? '__Host-' : '';
  return {
    ...a,
    origem: url.origin,
    cookieSeguro: seguro,
    nomeCookieSessao: `${prefixo}unificar_sessao`,
    nomeCookie2fa: `${prefixo}unificar_2fa`,
  };
}
