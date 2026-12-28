/**
 * O que o deploy/vps promete sobre o app novo bate com o código?
 *
 * A publicação no VPS (deploy/vps, README "App novo (/app)") fixa versões e
 * limites em arquivos que o TypeScript não importa. Estes testes amarram os
 * dois lados, para uma troca de um sem o outro falhar no `pnpm test`, e não
 * no servidor:
 *  - o modelo do /etc/unificar/webapp.env, preenchido, é uma configuração de
 *    PRODUÇÃO válida, e nenhuma chave dele é ignorada em silêncio pelo Zod
 *    (um erro de digitação viraria o valor padrão);
 *  - o pnpm fixado em versoes.conf é o do "packageManager" (o pnpm 10 troca
 *    sozinho de versão se forem diferentes) e o Node atende o "engines";
 *  - o Chromium fixado é o que o playwright-core instalado procura;
 *  - o corpo máximo do Nginx em /app/ é o maior corpo que a API aceita, e os
 *    limites de /app/api/documentos/ são os da API dos Documentos (as rotas
 *    de envio, enumeradas da própria API, e o resto);
 *  - a importação da Enfermagem não tem bloco próprio no Nginx até a etapa
 *    11 (herda o corpo de /app/; quem recusa acima de 6 MiB é o Node), e o
 *    porte-enfermagem.md e os comentários dizem isso (carga1-08);
 *  - a unit do Node grava só nas duas pastas de uploads (layouts e
 *    documentos) e na raiz privada da Manutenção (<STORAGE_DIR>/uploads/
 *    manutencao), que o unificar-permissoes deixa só do Node;
 *  - as tarefas agendadas (etapa 1 da migração total): a unit modelo tem a
 *    caixa da API, não grava pasta nenhuma e só sai para o SMTP; há um timer
 *    por tarefa do código, com a agenda do código e Persistent=true; a
 *    limpeza espera o backup do dia; o backup grava o comprovante no
 *    formato que a limpeza lê; o modelo do webapp.env leva o APP_KEY e o
 *    MAIL_* vazios;
 *  - o ensaio local confere, antes de criar ou instalar qualquer coisa, que o
 *    usuário deploy lê o que vai ler do repositório (carga-05);
 *  - Conta e Administração (etapa 3): o modelo mapeia o config.php (sem o
 *    cron_secret), leva MIGRACOES_DIR/BACKUP_ESTADO/SMOKE_ESTADO; o estado.json
 *    que backup.sh, --conferir e restaurar-ensaio.sh gravam passa no contrato
 *    da tela de status (EstadoBackup), por troca de nome e 0644; o resultado
 *    do smoke-test é o que o checkup lê; a unit da API continua sem gravar
 *    fora dos uploads; os comandos do operador recusam arquivo de senha
 *    aberto; a visão de configurações segue a trava MAIL_LOCK.
 */
import { spawn, spawnSync } from 'node:child_process';
import {
  existsSync,
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { Administracao, Chat, Documentos, Enfermagem, Manutencao, Nucleo, RH } from '@unificar/shared';
import { carregarConfig } from '../../src/config';
import { MODULOS } from '../../src/modulos';
import { fontesDeImagem } from '../../src/nucleo/documentos/pagina';
import { listarTarefas } from '../../src/nucleo/tarefas/executor';
import { baseAbsolutaDosUploads } from '../../src/nucleo/uploads';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { chat } from '../../src/modulos/chat/modulo';
import { PERFIL_EMOJI } from '../../src/modulos/chat/anexos';
import { documentos } from '../../src/modulos/documentos/modulo';
import { MENSAGENS_ENVIO } from '../../src/modulos/manutencao/fotos';
import { manutencao } from '../../src/modulos/manutencao/modulo';
import { FOLGA_DO_ENVELOPE_DA_IMPORTACAO } from '../../src/modulos/documentos/indicadores/rotas';
import { PERFIL_CHAT } from '../../src/nucleo/arquivos';
import { MENSAGENS_ENVIO_RH, SUBPASTAS_RH, TETO_PEDIDO_RH } from '../../src/modulos/rh/arquivos';
import { rh } from '../../src/modulos/rh/modulo';
import { SUBPASTA_VACINAS } from '../../src/modulos/rh/vacinas/rotas';
// parte (d): início
import { SUBPASTA_BRINDES } from '../../src/modulos/rh/brindes';
// parte (d): fim
import { SUBPASTA_DENUNCIAS, SUBPASTAS_PUBLICAS_RH } from '../../src/nucleo/arquivos/raizes';
import { LIMITE_CORPO_GRAVACAO } from '../../src/modulos/intranet/rotas';
import { TETO_PEDIDO_IMPORTACAO } from '../../src/modulos/enfermagem/rotas';
import { construirApp } from '../../src/servidor';
import { configDeTeste } from '../apoio/ambiente';

const VPS = new URL('../../../../../deploy/vps/', import.meta.url);
const ler = (rel: string) => readFileSync(new URL(rel, VPS), 'utf8');

/** CHAVE=valor de um arquivo no formato do systemd (aspas duplas retiradas). */
function lerAmbiente(texto: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const linha of texto.split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(linha.trim());
    if (m) env[m[1]!] = m[2]!.replace(/^"(.*)"$/, '$1');
  }
  return env;
}

function versoes(): Record<string, string> {
  return lerAmbiente(ler('webapp/versoes.conf'));
}

describe('webapp.env.modelo (o /etc/unificar/webapp.env do VPS)', () => {
  const preenchido = ler('webapp/webapp.env.modelo').replace(/@@([A-Z0-9_]+)@@/g, (_t, chave: string) => {
    const exemplos: Record<string, string> = {
      WEBAPP_PORTA: '3000',
      APP_URL: 'https://portal.exemplo.org',
      DB_USUARIO_WEBAPP: 'unificar_webapp',
      DB_SENHA_WEBAPP: 'a1'.repeat(24),
      DB_NOME: 'portal_unificado',
      REDIS_URL: `redis://:${'b2'.repeat(24)}@127.0.0.1:6379`,
      REDIS_PREFIXO: 'unificar:',
      SESSION_SECRET: 'c3'.repeat(32),
      RATE_LIMIT_LOGIN: '20',
      RATE_LIMIT_PUBLICO: '120',
      WEBAPP_ATUAL: '/srv/unificar/webapp/atual',
      UPLOADS_DIR: '/srv/unificar/portal/uploads',
      STORAGE_DIR: '/srv/unificar/portal/storage',
      PW_BROWSERS: '/opt/unificar/pw-browsers',
      BACKUP_COMPROVANTE: '/var/lib/unificar/backup-comprovante/ultimo.json',
      BACKUP_ESTADO: '/var/lib/unificar/backup-comprovante/estado.json',
      SMOKE_ESTADO: '/var/lib/unificar/smoke/ultimo.json',
      APP_KEY: '',
    };
    const v = exemplos[chave];
    if (v === undefined) throw new Error(`marcador sem exemplo no teste: ${chave}`);
    return v;
  });
  const env = lerAmbiente(preenchido);

  it('é uma configuração de produção válida, com o sandbox do PDF ligado', () => {
    const c = carregarConfig(env);
    expect(c.NODE_ENV).toBe('production');
    expect(c.HOST).toBe('127.0.0.1');
    expect(c.cookieSeguro).toBe(true);
    expect(c.nomeCookieSessao).toBe('__Host-unificar_sessao');
    expect(c.PDF_SEM_SANDBOX).toBe(false);
    expect(c.DB_SOCKET).toBe('/run/mysqld/mysqld.sock');
    expect(c.WEB_DIST).toBe('/srv/unificar/webapp/atual/web');
    expect(c.APP_NAME).toBe('Portal Corporativo');
  });

  it('UPLOADS_URL (XA4): vazio até a virada = <LEGACY_URL>/uploads; com /uploads, a CSP não lista o PHP', () => {
    expect(env.UPLOADS_URL).toBe('');
    const hoje = carregarConfig({ ...env, LEGACY_URL: 'https://php.exemplo.org' });
    expect(fontesDeImagem(hoje)).toContain('https://php.exemplo.org/uploads/layouts/');
    const virada = carregarConfig({ ...env, LEGACY_URL: 'https://php.exemplo.org', UPLOADS_URL: '/uploads' });
    const fontes = fontesDeImagem(virada);
    expect(fontes).toContain('https://portal.exemplo.org/uploads/layouts/');
    expect(fontes.join(' ')).not.toContain('php.exemplo.org');
    expect(baseAbsolutaDosUploads(virada)).toBe('https://portal.exemplo.org/uploads');
  });

  it('nenhuma chave do modelo é desconhecida da API (o Zod a descartaria calado)', () => {
    const c = carregarConfig(env) as unknown as Record<string, unknown>;
    // PLAYWRIGHT_BROWSERS_PATH é lida pelo playwright-core, não pela API.
    const desconhecidas = Object.keys(env).filter((k) => !(k in c) && k !== 'PLAYWRIGHT_BROWSERS_PATH');
    expect(desconhecidas).toEqual([]);
  });

  it('carga2-06: toda chave DOCUMENTOS_* da API está no modelo e no .env.example, com o padrão da API', () => {
    // O padrão de cada chave: a configuração montada sem nenhuma DOCUMENTOS_*.
    const semDocumentos = Object.fromEntries(
      Object.entries(env).filter(([k]) => !k.startsWith('DOCUMENTOS_')),
    );
    const padrao = carregarConfig(semDocumentos) as unknown as Record<string, unknown>;
    const chaves = Object.keys(padrao).filter((k) => k.startsWith('DOCUMENTOS_'));
    // as da parte 1 e as da parte 2 (as que a revisão 2 achou faltando inclusive)
    expect(chaves).toEqual(
      expect.arrayContaining([
        'DOCUMENTOS_CSV_POR_PESSOA',
        'DOCUMENTOS_IMPORTACAO_MAX_BYTES',
        'DOCUMENTOS_LISTA_MAX_PONTOS',
        'DOCUMENTOS_EXPORTACAO_MAX_BYTES',
        'DOCUMENTOS_EXPORTACAO_TEMPO_MS',
        'DOCUMENTOS_LISTA_POR_PESSOA',
      ]),
    );
    const exemplo = lerAmbiente(readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'));
    for (const k of chaves) {
      expect(env[k], `${k} no webapp.env.modelo`).toBe(String(padrao[k]));
      expect(exemplo[k], `${k} no .env.example`).toBe(String(padrao[k]));
    }
  });
});

describe('deploy/vps/webapp/versoes.conf', () => {
  const raiz = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8')) as {
    packageManager: string;
    engines: { node: string };
  };

  it('o pnpm é o do packageManager do webapp', () => {
    expect(`pnpm@${versoes().PNPM_VERSAO}`).toBe(raiz.packageManager);
  });

  it('o Node atende o engines (>=) e é da mesma série dos testes', () => {
    const [maj, min, pat] = versoes().NODE_VERSAO!.split('.').map(Number);
    const minimo = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(raiz.engines.node)!.slice(1).map(Number);
    expect(maj! * 1e6 + min! * 1e3 + pat!).toBeGreaterThanOrEqual(
      minimo[0]! * 1e6 + minimo[1]! * 1e3 + minimo[2]!,
    );
    expect(`v${maj}`).toBe(process.version.split('.')[0]);
  });

  it('o Chromium é o que o playwright-core instalado procura', () => {
    // browsers.json não está nos "exports" do pacote: lido ao lado do index.js.
    const indice = createRequire(import.meta.url).resolve('playwright-core');
    const navegadores = JSON.parse(readFileSync(join(dirname(indice), 'browsers.json'), 'utf8')) as {
      browsers: { name: string; revision: string; browserVersion: string }[];
    };
    const shell = navegadores.browsers.find((b) => b.name === 'chromium-headless-shell')!;
    expect(versoes().CHROMIUM_REVISAO).toBe(shell.revision);
    expect(versoes().CHROMIUM_VERSAO).toBe(shell.browserVersion);
  });
});

describe('Nginx do app novo (deploy/vps/nginx/unificar-app.conf)', () => {
  const conf = ler('nginx/unificar-app.conf');

  it('etapa 11 (V17): /app/ em 1 MB; o maior corpo da API (salvar documento da Intranet, 72 MB) só na rota dela', () => {
    const blocoApp = conf.slice(
      conf.indexOf('location ^~ /app/ {'),
      conf.indexOf('location @unificar_app_fora'),
    );
    // o primeiro client_max_body_size do bloco de fora (antes de qualquer location aninhado)
    const deFora = blocoApp.slice(0, blocoApp.indexOf('    location /app/api/ {'));
    expect(/\n {4}client_max_body_size (\d+)m;/.exec(deFora)?.[1]).toBe('1');
    const intranet = /location ~ \^\/app\/api\/intranet\/documentos\(\/\[0-9\]\+\)\?\$ \{([\s\S]*?)\}/.exec(
      conf,
    );
    expect(/client_max_body_size (\d+)m;/.exec(intranet?.[1] ?? '')?.[1]).toBe(
      String(LIMITE_CORPO_GRAVACAO / 1024 / 1024),
    );
  });

  it('o canal sem rastro: sem a barra final, sem access log, error_log em /dev/null, sem X-Forwarded-For', () => {
    const inicio = conf.indexOf('location ^~ /app/api/sem-rastro {');
    const bloco = conf.slice(inicio, conf.indexOf('location = /app/api/rh/denuncias/bilhete'));
    expect(bloco).toMatch(/access_log off;/);
    expect(bloco).toMatch(/error_log \/dev\/null;/);
    expect(bloco).toMatch(/proxy_set_header X-Forwarded-For "";/);
    // parte (c): o endereço só chega pelo cabeçalho do canal, posto pelo Nginx
    // na consulta e na resposta (o HMAC das falhas, XR204); nunca no XFF
    for (const l of bloco.split('\n').filter((x) => x.includes('$remote_addr')))
      expect(l.trim()).toBe('proxy_set_header X-Unificar-Canal-Origem $remote_addr;');
    expect(bloco.match(/X-Unificar-Canal-Origem \$remote_addr/g)).toHaveLength(2);
    // fora da abertura, o limite padrão do Fastify (bodyLimit 1 MiB)
    expect(bloco).toMatch(/client_max_body_size 1m;/);
  });

  it('nenhuma CSP no Nginx: a de /app/ é a do Node', () => {
    expect(conf).not.toMatch(/Content-Security-Policy/i);
  });
});

describe('Nginx × importação da Enfermagem (carga1-08)', () => {
  const conf = ler('nginx/unificar-app.conf');
  const doc = readFileSync(new URL('../../../../docs/porte-enfermagem.md', import.meta.url), 'utf8');
  const rotas = readFileSync(new URL('../../src/modulos/enfermagem/rotas.ts', import.meta.url), 'utf8');
  const temBlocoProprio = /location[^{\n]*\/app\/api\/enfermagem/.test(conf);

  it('etapa 11 (V17): bloco próprio — a importação com o teto do Node (6 MiB) e o resto em 1 MB, com o 413 em JSON', () => {
    expect(temBlocoProprio).toBe(true);
    expect(
      /^ {4}location \/app\/api\/enfermagem\/ \{\n[^\n]*\n {8}client_max_body_size 1m;/m.test(conf),
    ).toBe(true);
    const imp = /location = \/app\/api\/enfermagem\/importacao \{([\s\S]*?)\}/.exec(conf)?.[1] ?? '';
    expect(Number(/client_max_body_size (\d+)m;/.exec(imp)?.[1]) * 1024 * 1024).toBe(TETO_PEDIDO_IMPORTACAO);
    expect(TETO_PEDIDO_IMPORTACAO).toBe(6 * 1024 * 1024);
    expect(imp).toMatch(/error_page 413 = @unificar_enfermagem_grande;/);
    const grande = /location @unificar_enfermagem_grande \{([\s\S]*?)\n\}/.exec(conf)?.[1] ?? '';
    expect(grande).toContain(`"mensagem":"${Enfermagem.MENSAGENS_ENFERMAGEM.arquivoGrande}"`);
  });

  it('o documento e os comentários dizem o limite que o Nginx tem (6 MiB na rota, desde a etapa 11)', () => {
    const linha = doc.split('\n').find((l) => l.startsWith('| Arquivo da importação'))!;
    expect(linha).toBeDefined();
    expect(linha).toMatch(/Nginx 6 MiB na rota/);
    expect(rotas).toMatch(/O Nginx usa 6 MiB na rota/);
    expect(rotas).toMatch(/o Nginx faz o mesmo com 6 MiB/);
    expect(rotas).not.toMatch(/fica para a\s+\* etapa 11|o Nginx só na etapa 11/);
  });
});

describe('Nginx × API dos Documentos (porte da parte 1)', () => {
  const conf = ler('nginx/unificar-app.conf');
  const envio = /location ~ (\^\/app\/api\/documentos\/\S+) \{([\s\S]*?)\n {8}\}/.exec(conf)!;
  const resto = conf.slice(
    conf.indexOf('location /app/api/documentos/ {'),
    conf.indexOf('location ~ ^/app/api/documentos/'),
  );
  const mb = (trecho: string) => Number(/client_max_body_size (\d+)m;/.exec(trecho)?.[1]) * 1024 * 1024;
  const reEnvio = new RegExp(envio[1]!);

  /** As rotas que o módulo registra, com as opções do Fastify (a mesma API do VPS). */
  async function rotasDoModulo(): Promise<RouteOptions[]> {
    const rotas: RouteOptions[] = [];
    const deps = criarDependencias(configDeTeste());
    const modulo = {
      ...documentos,
      rotas: (async (app, opcoes) => {
        app.addHook('onRoute', (r) => {
          rotas.push(r);
        });
        await documentos.rotas!(app, opcoes);
      }) as typeof documentos.rotas,
    };
    const app = await construirApp(deps, { modulos: [modulo], logger: false });
    try {
      await app.ready();
    } finally {
      await app.close();
      await encerrarDependencias(deps);
    }
    return rotas;
  }
  const temEnvio = (r: RouteOptions) =>
    [r.onRequest ?? []].flat().some((f) => (f as { name?: string }).name === 'reservarEnvio');

  it('gravar documento (multipart): 55 MB no Nginx, o mesmo teto do pedido na API (X7)', () => {
    expect(mb(envio[2]!)).toBe(Documentos.UPLOAD_DOCUMENTOS.bytesMaxPedido);
  });

  it('o resto da API dos Documentos: 1 MB, o bodyLimit padrão do Fastify (nenhuma rota do módulo o aumenta)', async () => {
    expect(mb(resto)).toBe(1024 * 1024);
    const rotas = await rotasDoModulo();
    expect(rotas.length).toBeGreaterThan(30);
    for (const r of rotas) {
      expect(r.url, `${String(r.method)} ${r.url}`).toMatch(/^\/app\/api\/documentos\//);
      expect(r.bodyLimit ?? 1024 * 1024, `${String(r.method)} ${r.url}`).toBeLessThanOrEqual(1024 * 1024);
    }
  });

  it('a regra do envio cobre exatamente as rotas que gravam arquivo (as que reservam vaga de envio, X14)', async () => {
    const rotas = await rotasDoModulo();
    const comEnvio = rotas.filter(temEnvio);
    expect(comEnvio.map((r) => `${String(r.method)} ${r.url}`).sort()).toEqual([
      'POST /app/api/documentos/documentos',
      'PUT /app/api/documentos/documentos/:id',
    ]);
    for (const r of comEnvio) expect(reEnvio.test(r.url.replace(':id', '123'))).toBe(true);
    // e nenhuma outra rota de corpo (POST/PUT) cai nos 55 MB
    for (const r of rotas.filter((x) => !temEnvio(x) && ['POST', 'PUT'].includes(String(x.method))))
      expect(reEnvio.test(r.url.replace(/:[a-zA-Z]+/g, '123')), r.url).toBe(false);
  });

  it('acima de 55 MB, o Nginx responde o mesmo 413 em JSON da API (a tela mostra a mensagem dela)', () => {
    expect(envio[2]).toMatch(/error_page 413 = @unificar_documentos_grande;/);
    // o error_page de dentro apagaria o herdado: o do Node fora do ar é repetido
    expect(envio[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    const nomeado = conf.slice(conf.indexOf('location @unificar_documentos_grande {'));
    const corpo = /return 413 '([^']+)';/.exec(nomeado)?.[1];
    expect(JSON.parse(corpo!)).toEqual({
      erro: 'grande',
      mensagem: Documentos.MENSAGENS_DOCUMENTOS.pedidoGrande,
    });
    expect(nomeado.slice(0, nomeado.indexOf('}'))).toMatch(/Strict-Transport-Security[\s\S]*no-store/);
  });

  it('o bloco dos Documentos é prefixo comum (sem "^~"): as negações de oculto e de .map continuam valendo', () => {
    expect(conf).toMatch(/\n {4}location \/app\/api\/documentos\/ \{/);
    expect(conf).not.toMatch(/location \^~ \/app\/api\/documentos/);
  });

  // ---- Parte 2: a importação CSV dos indicadores (XI13) ----------------------
  // Multipart lido em fluxo (o bodyLimit do Fastify não vale para ele): o teto
  // é DOCUMENTOS_IMPORTACAO_MAX_BYTES + a folga do envelope. Com o 1 MB do
  // resto dos Documentos, um CSV de 1,5 MB que a API aceita morreria no Nginx
  // com a página de erro dele.
  const importacao = /location ~ (\^\/app\/api\/documentos\/indicadores\/\S+) \{([\s\S]*?)\n {8}\}/.exec(
    conf,
  );
  const modelo = lerAmbiente(ler('webapp/webapp.env.modelo'));

  it('importação CSV: o Nginx aceita o mesmo teto da API (2 MB + a folga do envelope), nem mais nem menos', () => {
    expect(importacao, 'location da importação no unificar-app.conf').not.toBeNull();
    const kb = Number(/client_max_body_size (\d+)k;/.exec(importacao![2]!)?.[1]);
    const maxBytes = Number(modelo.DOCUMENTOS_IMPORTACAO_MAX_BYTES);
    // o modelo do webapp.env leva o padrão da API, e a mensagem do 413 diz "2 MB"
    expect(maxBytes).toBe(configDeTeste().DOCUMENTOS_IMPORTACAO_MAX_BYTES);
    expect(maxBytes).toBe(2 * 1024 * 1024);
    expect(Documentos.MENSAGENS_INDICADORES.csvGrande).toContain('2 MB');
    expect(kb * 1024).toBe(maxBytes + FOLGA_DO_ENVELOPE_DA_IMPORTACAO);
  });

  it('importação CSV: a regra cobre exatamente a rota de importação (nenhuma outra rota de corpo cai nela)', async () => {
    const rotas = await rotasDoModulo();
    const re = new RegExp(importacao![1]!);
    const comCorpo = rotas.filter((r) => ['POST', 'PUT', 'PATCH'].includes(String(r.method)));
    const cobertas = comCorpo.filter((r) => re.test(r.url.replace(/:[a-zA-Z]+/g, '123')));
    expect(cobertas.map((r) => `${String(r.method)} ${r.url}`)).toEqual([
      'POST /app/api/documentos/indicadores/:id/importacao',
    ]);
    // e ela não cai na regra dos 55 MB
    expect(reEnvio.test('/app/api/documentos/indicadores/123/importacao')).toBe(false);
  });

  it('importação CSV: acima do teto, o mesmo 413 em JSON da API; o Nginx espera além do teto de tempo do Node', () => {
    expect(importacao![2]).toMatch(/error_page 413 = @unificar_importacao_grande;/);
    expect(importacao![2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    const nomeado = conf.slice(conf.indexOf('location @unificar_importacao_grande {'));
    const corpo = /return 413 '([^']+)';/.exec(nomeado)?.[1];
    expect(JSON.parse(corpo!)).toEqual({
      erro: 'grande',
      mensagem: Documentos.MENSAGENS_INDICADORES.csvGrande,
    });
    expect(nomeado.slice(0, nomeado.indexOf('}'))).toMatch(/Strict-Transport-Security[\s\S]*no-store/);
    // ao bater no teto de tempo, o Node responde quantas linhas gravou: o
    // Nginx não pode cortar antes com 504
    const leitura = Number(/proxy_read_timeout (\d+)s;/.exec(importacao![2]!)?.[1]);
    expect(leitura * 1000).toBeGreaterThan(Number(modelo.DOCUMENTOS_IMPORTACAO_TEMPO_MS) + 10_000);
  });
});

describe('Nginx × API da Manutenção (partes a e b, carga1-04)', () => {
  const conf = ler('nginx/unificar-app.conf');
  /** O bloco de prefixo (com o aninhado) que começa em `inicio`. */
  const blocoDe = (inicio: string) => {
    const i = conf.indexOf(inicio);
    expect(i, inicio).toBeGreaterThan(-1);
    return conf.slice(i, conf.indexOf('\n    }', i) + 6);
  };
  const autenticada = blocoDe('location /app/api/manutencao/ {');
  const publica = blocoDe('location /app/api/publico/manutencao/ {');
  const aninhado = (bloco: string) => /\n {8}location ([^{]+)\{([\s\S]*?)\n {8}\}/.exec(bloco)!;
  const mb = (trecho: string) => Number(/client_max_body_size (\d+)m;/.exec(trecho)?.[1]) * 1024 * 1024;
  const foraDoAninhado = (bloco: string) => bloco.replace(aninhado(bloco)[0], '');

  async function rotasDoModulo(): Promise<RouteOptions[]> {
    const rotas: RouteOptions[] = [];
    const deps = criarDependencias(configDeTeste());
    const modulo = {
      ...manutencao,
      rotas: (async (app, opcoes) => {
        app.addHook('onRoute', (r) => {
          rotas.push(r);
        });
        await manutencao.rotas!(app, opcoes);
      }) as typeof manutencao.rotas,
      rotasPublicas: (async (app, opcoes) => {
        app.addHook('onRoute', (r) => {
          rotas.push(r);
        });
        await manutencao.rotasPublicas!(app, opcoes);
      }) as typeof manutencao.rotasPublicas,
    };
    const app = await construirApp(deps, { modulos: [modulo], logger: false });
    try {
      await app.ready();
    } finally {
      await app.close();
      await encerrarDependencias(deps);
    }
    return rotas;
  }

  it('o resto da API (autenticada e pública): 1 MB, o bodyLimit padrão do Fastify', () => {
    expect(mb(foraDoAninhado(autenticada))).toBe(1024 * 1024);
    expect(mb(foraDoAninhado(publica))).toBe(1024 * 1024);
  });

  it('rotas com arquivo (OS, chamado público, calibração, limpeza, inspeção): 6 MB, o mesmo teto do pedido na API (pedidoChamadoBytesMax)', () => {
    const teto = Manutencao.LIMITES_MANUTENCAO.pedidoChamadoBytesMax;
    expect(mb(aninhado(autenticada)[2]!)).toBe(teto);
    expect(mb(aninhado(publica)[2]!)).toBe(teto);
    // e o teto de fora (/app/, 72 MB) não vale para nenhum dos dois
    expect(teto).toBeLessThan(LIMITE_CORPO_GRAVACAO);
  });

  it('as regras de 6 MB cobrem exatamente as rotas que leem arquivo no Node (o hook conferirTamanho e o chamado público)', async () => {
    const reArquivo = new RegExp(aninhado(autenticada)[1]!.replace(/^~\s*/, '').trim());
    const chamado = aninhado(publica)[1]!.replace(/^=\s*/, '').trim();
    expect(chamado).toBe('/app/api/publico/manutencao/locais/chamado');
    const rotas = await rotasDoModulo();
    expect(rotas.length).toBeGreaterThan(40);
    // a rota da criação é '/os/' no Fastify (prefixo + '/'); o endereço da tela é sem a barra
    const endereco = (r: RouteOptions) => `${String(r.method)} ${r.url.replace(/\/$/, '')}`;
    const comCorpo = rotas.filter((r) => ['POST', 'PUT'].includes(String(r.method)));
    const nos6 = comCorpo
      .filter((r) => {
        const url = r.url.replace(/\/$/, '');
        return reArquivo.test(url.replace(/:[a-zA-Z]+/g, '123')) || url === chamado;
      })
      .map(endereco)
      .sort();
    // Quem lê arquivo no Node: toda rota autenticada com o hook do teto do
    // pedido (conferirTamanho, 413 antes de ler o corpo), mais o chamado
    // público (que confere o teto no próprio hook). Uma rota de envio nova
    // sem a regra do Nginx cairia no 1 MB (o 413 em HTML do Nginx).
    const leArquivo = comCorpo
      .filter(
        (r) =>
          [r.onRequest].flat().some((f) => typeof f === 'function' && f.name === 'conferirTamanho') ||
          r.url.replace(/\/$/, '') === chamado,
      )
      .map(endereco)
      .sort();
    expect(nos6).toEqual(leArquivo);
    expect(nos6).toEqual([
      'POST /app/api/manutencao/calibracoes',
      'POST /app/api/manutencao/calibracoes/:id',
      'POST /app/api/manutencao/inspecoes',
      'POST /app/api/manutencao/limpeza/execucoes',
      'POST /app/api/manutencao/os',
      'POST /app/api/publico/manutencao/locais/chamado',
      'PUT /app/api/manutencao/os/:id',
    ]);
    // nenhuma rota do módulo aumenta o bodyLimit do Fastify (o multipart lê o próprio teto)
    for (const r of rotas)
      expect(r.bodyLimit ?? 1024 * 1024, `${String(r.method)} ${r.url}`).toBeLessThanOrEqual(1024 * 1024);
  });

  it('acima de 6 MB, o 413 em JSON do Nginx é o mesmo da API; o fora do ar é repetido', () => {
    for (const bloco of [aninhado(autenticada)[2]!, aninhado(publica)[2]!]) {
      expect(bloco).toMatch(/error_page 413 = @unificar_manutencao_grande;/);
      expect(bloco).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    }
    const nomeado = conf.slice(conf.indexOf('location @unificar_manutencao_grande {'));
    const corpo = /return 413 '([^']+)';/.exec(nomeado)?.[1];
    expect(JSON.parse(corpo!)).toEqual({ erro: 'grande', mensagem: MENSAGENS_ENVIO.pedidoGrande });
    expect(nomeado.slice(0, nomeado.indexOf('}'))).toMatch(/Strict-Transport-Security[\s\S]*no-store/);
  });

  it('os blocos da Manutenção são prefixo comum (sem "^~"): as negações de oculto e de .map continuam valendo', () => {
    expect(conf).toMatch(/\n {4}location \/app\/api\/manutencao\/ \{/);
    expect(conf).toMatch(/\n {4}location \/app\/api\/publico\/manutencao\/ \{/);
    expect(conf).not.toMatch(/location \^~ \/app\/api\/(publico\/)?manutencao/);
  });
});

describe('Nginx × API do chat (etapa 10 da migração total, porte-chat.md §14)', () => {
  const conf = ler('nginx/unificar-app.conf');
  const envio = /location ~ (\^\/app\/api\/chat\/\S+) \{([\s\S]*?)\n {8}\}/.exec(conf)!;
  const resto = conf.slice(
    conf.indexOf('location /app/api/chat/ {'),
    conf.indexOf('location ~ ^/app/api/chat/'),
  );
  const mb = (trecho: string) => Number(/client_max_body_size (\d+)m;/.exec(trecho)?.[1]) * 1024 * 1024;
  const reEnvio = new RegExp(envio[1]!);

  /** As rotas que o módulo registra, com as opções do Fastify (a mesma API do VPS). */
  async function rotasDoModulo(): Promise<RouteOptions[]> {
    const rotas: RouteOptions[] = [];
    const deps = criarDependencias(configDeTeste());
    const modulo = {
      ...chat,
      rotas: (async (app, opcoes) => {
        app.addHook('onRoute', (r) => {
          rotas.push(r);
        });
        await chat.rotas!(app, opcoes);
      }) as typeof chat.rotas,
    };
    const app = await construirApp(deps, { modulos: [modulo], logger: false });
    try {
      await app.ready();
    } finally {
      await app.close();
      await encerrarDependencias(deps);
    }
    return rotas;
  }
  /** As rotas de envio de arquivo: as que recusam pelo Content-Length antes de ler (pedidoGrandeDemais). */
  const temEnvio = (r: RouteOptions) =>
    [r.onRequest ?? []].flat().some((f) => String(f).includes('pedidoGrandeDemais'));

  it('mensagem com anexo (multipart): 11 MB no Nginx, o mesmo teto do pedido na API', () => {
    expect(mb(envio[2]!)).toBe(PERFIL_CHAT.tetos.pedido);
  });

  it('o resto da API do chat: 1 MB, o bodyLimit padrão do Fastify (o emoji fica abaixo disso)', async () => {
    expect(mb(resto)).toBe(1024 * 1024);
    expect(PERFIL_EMOJI.tetos.pedido).toBeLessThanOrEqual(1024 * 1024);
    const rotas = await rotasDoModulo();
    expect(rotas.length).toBeGreaterThan(40);
    for (const r of rotas) {
      expect(r.url, `${String(r.method)} ${r.url}`).toMatch(/^\/app\/api\/chat\//);
      expect(r.bodyLimit ?? 1024 * 1024, `${String(r.method)} ${r.url}`).toBeLessThanOrEqual(1024 * 1024);
    }
  });

  it('a regra dos 11 MB cobre só a mensagem com anexo; o emoji fica no 1 MB', async () => {
    const rotas = await rotasDoModulo();
    const comEnvio = rotas.filter(temEnvio);
    expect(comEnvio.map((r) => `${String(r.method)} ${r.url}`).sort()).toEqual([
      'POST /app/api/chat/canais/:id/mensagens/anexo',
      'POST /app/api/chat/configuracao/emojis',
    ]);
    expect(reEnvio.test('/app/api/chat/canais/123/mensagens/anexo')).toBe(true);
    for (const r of rotas.filter((x) => !x.url.endsWith('/mensagens/anexo')))
      expect(reEnvio.test(r.url.replace(/:[a-zA-Z]+/g, '123')), r.url).toBe(false);
  });

  it('acima de 11 MB, o Nginx responde o mesmo 413 em JSON da API (a tela mostra a mensagem dela)', () => {
    expect(envio[2]).toMatch(/error_page 413 = @unificar_chat_grande;/);
    expect(envio[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    const nomeado = conf.slice(conf.indexOf('location @unificar_chat_grande {'));
    const corpo = /return 413 '([^']+)';/.exec(nomeado)?.[1];
    expect(JSON.parse(corpo!)).toEqual({ erro: 'grande', mensagem: Chat.MENSAGENS_CHAT.envioGrande });
    expect(nomeado.slice(0, nomeado.indexOf('}'))).toMatch(/Strict-Transport-Security[\s\S]*no-store/);
  });

  it('o bloco do chat é prefixo comum (sem "^~"), e a pasta dos anexos continua negada pelo domínio', () => {
    expect(conf).toMatch(/\n {4}location \/app\/api\/chat\/ \{/);
    expect(conf).not.toMatch(/location \^~ \/app\/api\/chat/);
    const site = ler('nginx/unificar.conf');
    const bloco = site.slice(site.indexOf('location ^~ /uploads/chat/ {'));
    expect(bloco.slice(0, bloco.indexOf('location ^~ /uploads/chat/emojis/'))).toMatch(/deny all;/);
    expect(site).not.toMatch(/location[^\n]*\/uploads\/chat\/attachments/);
  });
});

describe('Nginx × API do RH (partes a e b, etapas 6a e 6b)', () => {
  const conf = ler('nginx/unificar-app.conf');
  const inicio = conf.indexOf('location /app/api/rh/ {');
  const bloco = conf.slice(inicio, conf.indexOf('\n    }', inicio) + 6);
  const aninhados = [...bloco.matchAll(/\n {8}location ([^{]+)\{([\s\S]*?)\n {8}\}/g)];
  const mb = (trecho: string) => Number(/client_max_body_size (\d+)m;/.exec(trecho)?.[1]) * 1024 * 1024;
  const envio = aninhados.find((m) => m[1]!.startsWith('~'))!;
  const reenvio = aninhados.find((m) => m[1]!.startsWith('='))!;

  async function rotasDoModulo(): Promise<RouteOptions[]> {
    const rotas: RouteOptions[] = [];
    const deps = criarDependencias(configDeTeste());
    const modulo = {
      ...rh,
      rotas: (async (app, opcoes) => {
        app.addHook('onRoute', (r) => {
          rotas.push(r);
        });
        await rh.rotas!(app, opcoes);
      }) as typeof rh.rotas,
    };
    const app = await construirApp(deps, { modulos: [modulo], logger: false });
    try {
      await app.ready();
    } finally {
      await app.close();
      await encerrarDependencias(deps);
    }
    return rotas;
  }

  it('o bloco existe, é prefixo comum (sem "^~") e o resto da API do RH fica em 1 MB', () => {
    expect(inicio).toBeGreaterThan(-1);
    expect(conf).toMatch(/\n {4}location \/app\/api\/rh\/ \{/);
    expect(conf).not.toMatch(/location \^~ \/app\/api\/rh/);
    let fora = bloco;
    for (const a of aninhados) fora = fora.replace(a[0], '');
    expect(mb(fora)).toBe(1024 * 1024);
  });

  it('rotas com arquivo: 10 MB, o TETO_PEDIDO_RH da API (arquivo de 5 MB e formulário)', () => {
    expect(mb(envio[2]!)).toBe(TETO_PEDIDO_RH);
    expect(TETO_PEDIDO_RH).toBe(10 * 1024 * 1024);
    expect(TETO_PEDIDO_RH).toBeLessThan(LIMITE_CORPO_GRAVACAO);
  });

  it('a regra de 10 MB cobre exatamente as rotas com arquivo (foto, documento, atestado, certificado, advertência; vencimento e comprovante de vacina)', async () => {
    const re = new RegExp(envio[1]!.replace(/^~\s*/, '').trim());
    const rotas = await rotasDoModulo();
    expect(rotas.length).toBeGreaterThan(40);
    const com10 = rotas
      .filter((r) => ['POST', 'PUT'].includes(String(r.method)))
      .map((r) => ({ metodo: String(r.method), url: r.url.replace(/\/$/, '') }))
      .filter((r) => re.test(r.url.replace(/:[a-zA-Z]+/g, '123')))
      .map((r) => `${r.metodo} ${r.url}`)
      .sort();
    // parte (d): a imagem do brinde (POST e PUT /brindes) e o comprovante de vacina da Minha Área
    expect(com10).toEqual([
      'POST /app/api/rh/brindes',
      'POST /app/api/rh/funcionarios',
      'POST /app/api/rh/funcionarios/:id/advertencias',
      'POST /app/api/rh/funcionarios/:id/atestados',
      'POST /app/api/rh/funcionarios/:id/documentos',
      'POST /app/api/rh/funcionarios/:id/treinamentos',
      'POST /app/api/rh/minha-area/vacinas/comprovante',
      'POST /app/api/rh/vacinas/registros',
      'POST /app/api/rh/vencimentos',
      'PUT /app/api/rh/brindes/:id',
      'PUT /app/api/rh/funcionarios/:id',
      'PUT /app/api/rh/vencimentos/:id',
    ]);
    // nenhuma rota do módulo aumenta o bodyLimit do Fastify (o multipart lê o próprio teto)
    for (const r of rotas)
      expect(r.bodyLimit ?? 1024 * 1024, `${String(r.method)} ${r.url}`).toBeLessThanOrEqual(1024 * 1024);
    // e as subpastas que essas rotas gravam são as do permissoes.sh / webapp_rh_escrita
    // (a parte b grava o anexo do vencimento em documents/ e o comprovante em vaccines/;
    // a parte d, a imagem do brinde em rewards/, pública como no PHP)
    expect([...Object.values(SUBPASTAS_RH), SUBPASTA_VACINAS, SUBPASTA_BRINDES].sort()).toEqual([
      'certificates',
      'documents',
      'employees',
      'rewards',
      'vaccines',
    ]);
    expect(SUBPASTAS_PUBLICAS_RH).toContain(SUBPASTA_BRINDES);
  });

  it('etapa 6b: toda rota do RH que lê arquivo (varredura do código) cai na regra de 10 MB, e só elas', async () => {
    // Uma rota nova com arquivo fora da regra pararia no 413 do Nginx (1 MB,
    // em HTML) antes de chegar ao Node — o comprovante de vacina de 2 MB da
    // parte (b) parava assim antes desta etapa. A varredura acha, em cada
    // app.post/app.put do módulo, o handler que chama um leitor do multipart
    // (ler(req, …), lerFuncionario(req, …) ou lerFormularioRh(req, …): no
    // módulo, só eles começam com "ler" e recebem o pedido inteiro).
    const raiz = fileURLToPath(new URL('../../src/modulos/rh/', import.meta.url));
    const arquivos = (readdirSync(raiz, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'));
    const comArquivo = new Set<string>();
    for (const f of arquivos) {
      const fonte = readFileSync(join(raiz, f), 'utf8');
      const partes = fonte.split(/(?=\bapp\.(?:get|post|put|delete|patch)\()/);
      for (const parte of partes) {
        const m = /^app\.(post|put)\(\s*'([^']+)'/.exec(parte);
        if (m && /\bawait\s+ler\w*\(\s*req\s*,/.test(parte))
          comArquivo.add(`${m[1]!.toUpperCase()} ${m[2]!.replace(/\/$/, '')}`);
      }
    }
    expect(comArquivo.size).toBeGreaterThanOrEqual(9);
    const re = new RegExp(envio[1]!.replace(/^~\s*/, '').trim());
    const rotas = await rotasDoModulo();
    for (const r of rotas.filter((x) => ['POST', 'PUT'].includes(String(x.method)))) {
      const relativa = r.url.replace(/^\/app\/api\/rh/, '').replace(/\/$/, '');
      const chave = `${String(r.method)} ${relativa}`;
      const leArquivo = comArquivo.has(chave) || comArquivo.has(chave.replace(' /config/', ' /'));
      expect(re.test(r.url.replace(/:[a-zA-Z]+/g, '123')), `${chave} (lê arquivo: ${leArquivo})`).toBe(
        leArquivo,
      );
    }
  });

  it('acima de 10 MB, o 413 em JSON do Nginx é o mesmo da API; o fora do ar é repetido', () => {
    expect(envio[2]).toMatch(/error_page 413 = @unificar_rh_grande;/);
    expect(envio[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    const nomeado = conf.slice(conf.indexOf('location @unificar_rh_grande {'));
    const corpo = /return 413 '([^']+)';/.exec(nomeado)?.[1];
    expect(JSON.parse(corpo!)).toEqual({ erro: 'grande', mensagem: MENSAGENS_ENVIO_RH.pedidoGrande });
    expect(nomeado.slice(0, nomeado.indexOf('}'))).toMatch(/Strict-Transport-Security[\s\S]*no-store/);
  });

  it('carga1-06 (revisão 1): o comentário do reenvio não diz que ele enfileira e-mails', () => {
    const bloco = conf.slice(conf.indexOf('# ---- RH'), conf.indexOf('location /app/api/rh/ {'));
    expect(bloco).toMatch(/reenvio em massa/);
    expect(bloco).not.toMatch(/enfileira os e-mails|e-mails DENTRO/);
    expect(bloco).toMatch(/nenhum e-mail é enviado nem enfileirado/);
    expect(bloco).toMatch(/rh-senhas-reenviar/);
  });

  it('DR9: o reenvio em massa tem 300 s de resposta só na rota dele (que a API registra)', async () => {
    expect(reenvio[1]!.replace(/^=\s*/, '').trim()).toBe('/app/api/rh/config/acessos/reenvio');
    expect(reenvio[2]).toMatch(/proxy_read_timeout 300s;/);
    expect(reenvio[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    // e o "criar acessos para todos" (§17.6: ~250 ms por funcionário); o resto do /app/ continua com 60 s
    const criarTodos = aninhados.find((m) => m[1]!.trim() === '= /app/api/rh/config/acessos/criar-todos');
    expect(criarTodos?.[2]).toMatch(/proxy_read_timeout 300s;/);
    expect(criarTodos?.[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    // e o "Pedir a todos" das vacinas (revisão 1 carga1-01, XR124: ~90 s com 9 000 ativos)
    const lote = aninhados.find((m) => m[1]!.trim() === '= /app/api/rh/vacinas/solicitacoes/lote');
    expect(lote?.[2]).toMatch(/proxy_read_timeout 300s;/);
    expect(lote?.[2]).toMatch(/error_page 502 504 = @unificar_app_fora;/);
    expect(conf.match(/proxy_read_timeout 300s;/g)).toHaveLength(3);
    expect(
      (await rotasDoModulo())
        .filter((r) => r.url === '/app/api/rh/vacinas/solicitacoes/lote')
        .map((r) => String(r.method)),
    ).toEqual(['POST']);
    expect(
      (await rotasDoModulo())
        .filter((r) => r.url === '/app/api/rh/config/acessos/criar-todos')
        .map((r) => String(r.method)),
    ).toEqual(['POST']);
    const rotas = await rotasDoModulo();
    const doReenvio = rotas
      .filter((r) => r.url === '/app/api/rh/config/acessos/reenvio')
      .map((r) => String(r.method))
      .sort();
    expect(doReenvio).toEqual(['GET', 'POST']);
  });

  it('o PHP continua servindo só as públicas do RH e negando as privadas antigas e o storage/', () => {
    const php = ler('nginx/unificar.conf');
    const publicas = SUBPASTAS_PUBLICAS_RH.join('|');
    expect(php).toContain(`location ~* ^/uploads/rh/(${publicas})/`);
    const rhPhp = php.slice(php.indexOf('location ^~ /uploads/rh/ {'));
    expect(rhPhp.slice(0, rhPhp.indexOf('\n        }\n'))).toMatch(/\n {12}deny all;$/);
    expect(php).toMatch(/location ~ \^\/\(core\|config\|sql\|storage\|/);
  });
});

describe('conferência da pasta dos Documentos no publicar (7b) e no smoke', () => {
  it('o publicar confere /healthz/documentos, e o Nginx não a expõe', () => {
    expect(ler('publicar.sh')).toContain(
      'webapp_conferir_documentos "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/documentos"',
    );
    expect(ler('nginx/unificar-app.conf')).toMatch(
      /location = \/app\/api\/healthz\/documentos \{\s*return 404;/,
    );
    expect(ler('smoke-test.sh')).toContain('/app/api/healthz/documentos');
  });

  it('pasta com problema reprova; versão anterior aos Documentos (404 sem "ok") passa', async () => {
    const respostas: [number, string][] = [];
    const srv = createServer((_req, res) => {
      const [cod, corpo] = respostas.shift()!;
      res.writeHead(cod, { 'content-type': 'application/json' });
      res.end(corpo);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/app/api/healthz/documentos`;
    const conferir = () =>
      new Promise<number>((resolver) => {
        const p = spawn(
          'bash',
          [
            '-c',
            'source "$1"; source "$2"; webapp_conferir_documentos "$3"',
            'bash',
            fileURLToPath(new URL('lib/comum.sh', VPS)),
            fileURLToPath(new URL('lib/webapp.sh', VPS)),
            url,
          ],
          { stdio: 'ignore' },
        );
        p.on('exit', (c) => resolver(c ?? 1));
      });
    try {
      respostas.push([200, '{"ok":true,"pastas":2}']);
      expect(await conferir()).toBe(0);
      respostas.push([503, '{"ok":false,"erro":"sem_gravacao","pasta":"documentos/hospital_1"}']);
      expect(await conferir()).toBe(1);
      respostas.push([404, '{"erro":"nao_encontrado","mensagem":"x"}']);
      expect(await conferir()).toBe(0);
      respostas.push([404, '{"ok":false,"erro":"nao_encontrado"}']); // o Node recusou o IP: não é "versão antiga"
      expect(await conferir()).toBe(1);
    } finally {
      srv.close();
    }
  }, 30_000);
});

describe('unit do Node e uploads (deploy/vps/systemd/unificar-webapp.service)', () => {
  it('grava pelo modo (webapp_api_escrita, V14): com o PHP, uploads/layouts, uploads/documentos e as raízes da Manutenção e do RH; sem o PHP, uploads/ e storage/uploads', () => {
    const unit = ler('systemd/unificar-webapp.service');
    expect(unit.match(/^ReadWritePaths=.*$/gm)).toBeNull();
    expect(unit).toMatch(/^ProtectSystem=strict\n@@WEBAPP_ESCRITA@@$/m);
    expect(unit).toMatch(/^@@WEBAPP_CPU@@$/m);
    expect(unit).not.toMatch(/^CPUWeight=/m);
    const prov = ler('provisionar.sh');
    expect(prov).toMatch(/escrita=\$\(webapp_api_escrita "\$WEBAPP_ENV" "\$MODO_PHP" "\$RAIZ\/uploads"\)/);
    expect(prov).toMatch(/WEBAPP_ESCRITA="\$escrita" WEBAPP_CPU="\$cpu"/);
    const dir = mkdtempSync(join(tmpdir(), 'escrita-env-'));
    const rodar = (codigo: string, env: string) =>
      spawnSync(
        'bash',
        ['-c', `source "$1"; source "$2"; ${codigo}`, 'bash',
        fileURLToPath(new URL('lib/comum.sh', VPS)), fileURLToPath(new URL('lib/webapp.sh', VPS)), env], // prettier-ignore
        { encoding: 'utf8' },
      );
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(
        env,
        'STORAGE_DIR=/srv/unificar/portal/storage\nUPLOADS_DIR=/srv/unificar/portal/uploads\n',
      );
      const php = rodar('webapp_api_escrita "$3" php /srv/unificar/portal/uploads', env);
      expect(php.status).toBe(0);
      expect(php.stdout.match(/^ReadWritePaths=.*$/gm)).toEqual([
        'ReadWritePaths=/srv/unificar/portal/uploads/layouts /srv/unificar/portal/uploads/documentos',
        'ReadWritePaths=-/srv/unificar/portal/storage/uploads/manutencao',
        'ReadWritePaths=-/srv/unificar/portal/storage/uploads/rh -/srv/unificar/portal/uploads/rh',
      ]);
      const sem = rodar('webapp_api_escrita "$3" sem-php /srv/unificar/portal/uploads', env);
      expect(sem.status).toBe(0);
      // nunca a storage/ inteira: logs, cache, backups e as sessões do PHP ficam de fora
      expect(sem.stdout.match(/^ReadWritePaths=.*$/gm)).toEqual([
        'ReadWritePaths=/srv/unificar/portal/uploads -/srv/unificar/portal/storage/uploads',
      ]);
      expect(rodar('webapp_api_cpu php', env).stdout).toBe('CPUWeight=50\n');
      expect(rodar('webapp_api_cpu sem-php', env).stdout).not.toMatch(/^CPUWeight/m);
      expect(rodar('webapp_api_escrita "$3" outro /srv/unificar/portal/uploads', env).status).not.toBe(0);
      expect(rodar('webapp_api_escrita "$3" sem-php /srv/../etc', env).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a raiz privada da Manutenção: SÓ <STORAGE_DIR>/uploads/manutencao (com "-"), nenhuma sem STORAGE_DIR, caminho estranho recusado', () => {
    const lib = (env: string) =>
      spawnSync(
        'bash',
        ['-c', 'source "$1"; source "$2"; webapp_manutencao_escrita "$3"', 'bash',
          fileURLToPath(new URL('lib/comum.sh', VPS)), fileURLToPath(new URL('lib/webapp.sh', VPS)), env], // prettier-ignore
        { encoding: 'utf8' },
      );
    const dir = mkdtempSync(join(tmpdir(), 'man-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(env, 'STORAGE_DIR=/srv/unificar/portal/storage\n');
      expect(lib(env).stdout).toBe('ReadWritePaths=-/srv/unificar/portal/storage/uploads/manutencao\n');
      writeFileSync(env, 'STORAGE_DIR="/srv/unificar/portal/storage/"\n');
      expect(lib(env).stdout).toBe('ReadWritePaths=-/srv/unificar/portal/storage/uploads/manutencao\n');
      writeFileSync(env, 'STORAGE_DIR=\n');
      expect(lib(env).stdout).not.toMatch(/^ReadWritePaths/m);
      expect(lib(env).status).toBe(0);
      for (const ruim of ['/', '/srv/x y', 'relativo/storage', '/srv/../etc']) {
        writeFileSync(env, `STORAGE_DIR=${ruim}\n`);
        expect(lib(env).status, ruim).not.toBe(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('o webapp.env do provisionar e do ensaio leva o STORAGE_DIR (storage/ do PHP), e o provisionar lembra quando falta', () => {
    expect(ler('webapp/webapp.env.modelo')).toMatch(/^STORAGE_DIR=@@STORAGE_DIR@@$/m);
    const prov = ler('provisionar.sh');
    expect(prov).toContain('STORAGE_DIR="$RAIZ/storage"');
    expect(prov).toMatch(/\[\[ \$\(webapp_valor STORAGE_DIR\) == "\$RAIZ\/storage" \]\]/);
    expect(prov).toContain('WEBAPP_ESCRITA="$escrita"');
    expect(ler('ensaio/ensaio-local.sh')).toContain('STORAGE_DIR="$RAIZ/storage"');
  });

  it('RH: STORAGE_DIR no modelo do webapp.env (a raiz privada) e o lembrete do provisionar', () => {
    const modelo = ler('webapp/webapp.env.modelo');
    expect(modelo).toMatch(/^STORAGE_DIR=@@STORAGE_DIR@@$/m);
    const provisionar = ler('provisionar.sh');
    expect(provisionar).toMatch(/STORAGE_DIR="\$RAIZ\/storage"/);
    expect(provisionar).toMatch(/\[\[ \$\(webapp_valor STORAGE_DIR\) == "\$RAIZ\/storage" \]\]/);
  });

  it('o modelo do webapp.env leva os tetos de envio dos Documentos', () => {
    const env = lerAmbiente(ler('webapp/webapp.env.modelo'));
    expect(Number(env.DOCUMENTOS_ENVIOS_POR_PESSOA)).toBeGreaterThan(0);
    expect(Number(env.DOCUMENTOS_ENVIOS_MAX)).toBeGreaterThanOrEqual(
      Number(env.DOCUMENTOS_ENVIOS_POR_PESSOA),
    );
    expect(Number(env.DOCUMENTOS_DOWNLOADS_POR_PESSOA)).toBeGreaterThan(0);
    // carga-01: a exportação CSV tem teto por pessoa e vagas no processo.
    expect(Number(env.DOCUMENTOS_CSV_POR_PESSOA)).toBeGreaterThan(0);
    expect(Number(env.DOCUMENTOS_CSV_SIMULTANEOS)).toBeGreaterThanOrEqual(
      Number(env.DOCUMENTOS_CSV_POR_PESSOA),
    );
    expect(Number(env.DOCUMENTOS_CSV_FILA)).toBeGreaterThanOrEqual(0);
    expect(Number(env.DOCUMENTOS_CSV_ESPERA_MS)).toBeGreaterThan(0);
  });

  it('RH (carga1-01, XR36): o modelo e o .env.example levam as vagas do CSV de funcionários', () => {
    const env = lerAmbiente(ler('webapp/webapp.env.modelo'));
    const exemplo = lerAmbiente(readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'));
    for (const k of ['RH_CSV_MAX_LINHAS', 'RH_CSV_POR_PESSOA', 'RH_CSV_SIMULTANEOS', 'RH_CSV_ESPERA_MS']) {
      expect(Number(env[k]), k).toBeGreaterThan(0);
      expect(exemplo[k], k).toBe(env[k]);
    }
    expect(Number(env.RH_CSV_FILA)).toBeGreaterThanOrEqual(0);
    expect(Number(env.RH_CSV_SIMULTANEOS)).toBeGreaterThanOrEqual(Number(env.RH_CSV_POR_PESSOA));
  });

  it('Manutenção (parte a): o modelo e o .env.example levam os limites das páginas públicas e o teto do CSV', () => {
    const env = lerAmbiente(ler('webapp/webapp.env.modelo'));
    const exemplo = lerAmbiente(readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'));
    for (const k of [
      'RATE_LIMIT_MAN_PUBLICO_IP',
      'RATE_LIMIT_MAN_PUBLICO_LOCAL',
      'RATE_LIMIT_MAN_PUBLICO_SEM_APARELHO',
      'RATE_LIMIT_MAN_PUBLICO_LOCAL_REDE',
      'MAN_CSV_MAX_LINHAS',
    ]) {
      expect(Number(env[k]), k).toBeGreaterThan(0);
      expect(exemplo[k], k).toBe(env[k]);
    }
  });

  it('carga2-02/carga2-05: o modelo leva o teto do papel inteiro do PDF, a soma em montagem e a dos PDFs à espera de entrega', () => {
    const env = lerAmbiente(ler('webapp/webapp.env.modelo'));
    const papel = Number(env.PDF_PAPEL_MAX_MB);
    expect(papel).toBeGreaterThan(0);
    // um papel de ~22 MB de fotos já levava o processo a ~740 MB de pico
    expect(papel).toBeLessThanOrEqual(16);
    expect(Number(env.PDF_MONTAGEM_MAX_MB)).toBeGreaterThanOrEqual(papel);
    // v3-carga_pdf-05: duas montagens de 7,7 MB de fotos ao mesmo tempo (cabiam
    // nos 16 MB) levaram o processo a 541 MB de RSS — uma grande ou duas de 6 MB
    expect(Number(env.PDF_MONTAGEM_MAX_MB)).toBeLessThanOrEqual(12);
    // v3-carga_pdf-01/03: o papel da tela tem teto e soma próprios
    expect(Number(env.PAPEL_MAX_MB)).toBeGreaterThan(0);
    expect(Number(env.PAPEL_MONTAGEM_MAX_MB)).toBeGreaterThanOrEqual(Number(env.PAPEL_MAX_MB));
    expect(Number(env.PDF_ENTREGA_MAX_MB)).toBeGreaterThan(0);
    // o mesmo no .env.example do desenvolvimento
    const exemplo = lerAmbiente(readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'));
    for (const k of [
      'PDF_PAPEL_MAX_MB',
      'PDF_MONTAGEM_MAX_MB',
      'PDF_ENTREGA_MAX_MB',
      'PAPEL_MAX_MB',
      'PAPEL_MONTAGEM_MAX_MB',
    ]) {
      expect(exemplo[k], k).toBe(env[k]);
    }
    // e a unit não promete mais que o OOM sempre poupa o Node: depende dos tetos
    const unit = ler('systemd/unificar-webapp.service');
    expect(unit).toContain('PDF_ENTREGA_MAX_MB');
    expect(unit).toMatch(/pontos/);
  });
});

describe('serviços do núcleo no webapp.env.modelo (etapa 1 da migração total)', () => {
  const texto = ler('webapp/webapp.env.modelo');
  const env = lerAmbiente(texto);

  it('APP_KEY e MAIL_* presentes e SEM valor (segredo só no servidor), com a nota da app.key', () => {
    // O APP_KEY é marcador: vazio (copiado à mão da app.key do config.php),
    // salvo na instalação nova sem PHP (--instalar sem config.php), em que nasce aleatório.
    expect(env.APP_KEY).toBe('@@APP_KEY@@');
    const prov = ler('provisionar.sh');
    expect(prov).toMatch(/local sessao db_senha redis_senha app_key=""/);
    expect(prov).toMatch(
      /if \[\[ \$INSTALAR -eq 1 && ! -f \$CONFIG_DIR\/config\.php \]\]; then\n\s+app_key=\$\(openssl rand -hex 24\)/,
    );
    expect(prov).toContain('APP_KEY="$app_key"');
    for (const k of [
      'MAIL_ENABLED',
      'MAIL_HOST',
      'MAIL_PORT',
      'MAIL_ENCRYPTION',
      'MAIL_USER',
      'MAIL_PASS',
      'MAIL_FROM',
      'MAIL_FROM_NAME',
      'MAIL_REPLY_TO',
      'MAIL_EHLO',
      'MAIL_TIMEOUT',
    ])
      // prettier-ignore
      expect(env[k], k).toBe('');
    expect(env.MAIL_LOCK).toBe('0');
    expect(texto).toMatch(/TEM DE SER IGUAL[\s\S]{0,120}app\.key do\s+# config\.php/);
  });

  it('registro pela visão, limpeza só com o comprovante e alvos de arquivo vazios até a virada', () => {
    expect(env.DB_CONFIGURACOES_PELA_VISAO).toBe('1');
    expect(env.LIMPEZA_EXIGE_BACKUP).toBe('1');
    expect(env.BACKUP_COMPROVANTE).toBe('@@BACKUP_COMPROVANTE@@');
    expect(env.LIMPEZA_LOGS_DIRS).toBe('');
    expect(env.BACKUP_DIR).toBe('');
    expect(Number(env.TAREFAS_FILA_LIMITE)).toBe(300);
  });

  it('o comprovante: o mesmo caminho padrão no provisionar.sh e no backup.sh, e o formato que a limpeza lê', () => {
    const padrao = '/var/lib/unificar/backup-comprovante/ultimo.json';
    expect(ler('provisionar.sh')).toContain(`BACKUP_COMPROVANTE=\${BACKUP_COMPROVANTE:-${padrao}}`);
    const backup = ler('backup.sh');
    expect(backup).toContain(`COMPROVANTE=\${BACKUP_COMPROVANTE:-${padrao}}`);
    // o printf do backup.sh, com valores de exemplo, passa no contrato da limpeza
    const formato =
      /printf '(\{"fim":"%s","snapshot":"%s"\})\\n' "\$\(TZ=America\/Sao_Paulo date '\+%F %T'\)"/.exec(
        backup,
      );
    expect(formato, 'printf do comprovante').not.toBeNull();
    const exemplo = formato![1]!.replace('%s', '2026-12-12 02:58:00').replace('%s', 'a1b2c3d4');
    expect(Nucleo.ComprovanteBackup.parse(JSON.parse(exemplo))).toEqual({
      fim: '2026-12-12 02:58:00',
      snapshot: 'a1b2c3d4',
    });
    // a unit do backup pode gravar a pasta do comprovante (o resto é só leitura)
    expect(ler('systemd/unificar-backup.service')).toMatch(
      /^ReadWritePaths=@@BACKUP_TRABALHO@@ @@RESTIC_CACHE@@ -@@BACKUP_COMPROVANTE_DIR@@$/m,
    );
  });
});

describe('tarefas agendadas (deploy/vps/systemd/unificar-tarefa@*)', () => {
  const modelo = ler('systemd/unificar-tarefa@.service');
  const api = ler('systemd/unificar-webapp.service');
  const valor = (unit: string, chave: string) =>
    [...unit.matchAll(new RegExp(`^${chave}=(.*)$`, 'gm'))].map((m) => m[1]!);
  const timers = readdirSync(new URL('systemd/', VPS)).filter((f) => /^unificar-tarefa@.+\.timer$/.test(f));

  it('a unit modelo: oneshot, o usuário e o webapp.env da API, o comando das tarefas com o nome da instância', () => {
    expect(valor(modelo, 'Type')).toEqual(['oneshot']);
    expect(valor(modelo, 'User')).toEqual(['@@USUARIO_WEBAPP@@']);
    expect(valor(modelo, 'EnvironmentFile')).toEqual(valor(api, 'EnvironmentFile'));
    expect(valor(modelo, 'ExecStart')[0]).toMatch(
      /^@@NODE_BIN@@ .*@@WEBAPP_ATUAL@@\/api\/dist\/tarefas\.js %i$/,
    );
    expect(valor(modelo, 'OnFailure')).toEqual(['unificar-tarefa-falhou@%i.service']);
    expect(valor(modelo, 'LimitCORE')).toEqual(['0']);
  });

  it('a mesma caixa da unit da API (e mais apertada onde a API só abre por causa do Chromium)', () => {
    for (const k of [
      'ProtectSystem',
      'ProtectHome',
      'PrivateTmp',
      'PrivateDevices',
      'NoNewPrivileges',
      'CapabilityBoundingSet',
      'AmbientCapabilities',
      'ProtectKernelTunables',
      'ProtectKernelModules',
      'ProtectKernelLogs',
      'ProtectControlGroups',
      'ProtectClock',
      'ProtectHostname',
      'ProtectProc',
      'RestrictSUIDSGID',
      'RestrictRealtime',
      'LockPersonality',
      'SystemCallArchitectures',
    ])
      // prettier-ignore
      expect(valor(modelo, k), k).toEqual(valor(api, k));
    expect(valor(api, 'RestrictNamespaces')).toEqual(['user pid net']);
    expect(valor(modelo, 'RestrictNamespaces')).toEqual(['yes']);
    const familias = (u: string) => valor(u, 'RestrictAddressFamilies')[0]!.split(' ');
    expect(familias(modelo).every((f) => familias(api).includes(f))).toBe(true);
    expect(familias(modelo)).not.toContain('AF_NETLINK');
  });

  it('não grava pasta nenhuma e só fala com a própria máquina (o SMTP só no complemento da fila-email)', () => {
    expect(valor(modelo, 'ReadWritePaths')).toEqual([]);
    expect(valor(modelo, 'IPAddressDeny')).toEqual(['any']);
    expect(valor(modelo, 'IPAddressAllow')).toEqual(['localhost']);
    const complementos = readdirSync(new URL('systemd/', VPS)).filter((f) => f.endsWith('.service.d'));
    expect(complementos.sort()).toEqual([
      'unificar-tarefa@chat-retencao.service.d',
      'unificar-tarefa@fila-email.service.d',
      'unificar-tarefa@limpeza.service.d',
      'unificar-tarefa@rh-rotina.service.d',
    ]);
    expect(ler('systemd/unificar-tarefa@fila-email.service.d/smtp.conf')).toMatch(
      /^\[Service\]\n@@SMTP_REDE@@$/m,
    );
    expect(ler('systemd/unificar-tarefa@limpeza.service.d/limpeza.conf')).not.toMatch(/IPAddress/);
    // a retenção do chat: só a pasta dos anexos, depois do backup da noite,
    // sem rede nova (porte-chat.md §14)
    const chat = ler('systemd/unificar-tarefa@chat-retencao.service.d/anexos.conf');
    expect(chat).toMatch(/^\[Service\]\n@@CHAT_ESCRITA@@$/m);
    expect(valor(chat, 'After')).toEqual(['unificar-backup.service']);
    expect(chat).not.toMatch(/^(Requires|Wants|BindsTo|IPAddress\w*|ReadWritePaths)=/m);
    expect(ler('systemd/unificar-tarefa@rh-rotina.service.d/rh.conf')).not.toMatch(/IPAddress/);
  });

  it('a rh-rotina espera o backup (After=, sem Requires=/Wants=) e grava só pelo complemento', () => {
    const rhConf = ler('systemd/unificar-tarefa@rh-rotina.service.d/rh.conf');
    expect(valor(rhConf, 'After')).toEqual(['unificar-backup.service']);
    expect(rhConf).not.toMatch(/^(Requires|Wants|BindsTo)=/m);
    expect(rhConf).toMatch(/^\[Service\]\n@@RH_ESCRITA@@$/m);
    // o provisionar e o ensaio preenchem com o webapp_rh_escrita "rotina"
    expect(ler('provisionar.sh')).toMatch(/escrita_rh=\$\(webapp_rh_escrita "\$WEBAPP_ENV" rotina\)/);
    expect(ler('ensaio/ensaio-local.sh')).toMatch(
      /escrita_rh=\$\(webapp_rh_escrita "\$ETC\/webapp\.env" rotina\)/,
    );
    // de hora em hora, aos :05 (a agenda do código)
    expect(valor(ler('systemd/unificar-tarefa@rh-rotina.timer'), 'OnCalendar')).toEqual(['*-*-* *:05:00']);
  });

  it('um timer por tarefa do código, com a agenda do código, Persistent=true e a instância certa', () => {
    const tarefas = listarTarefas(MODULOS);
    expect(timers.map((t) => t.replace(/^unificar-tarefa@(.+)\.timer$/, '$1')).sort()).toEqual(
      tarefas.map((t) => t.nome).sort(),
    );
    for (const t of tarefas) {
      const timer = ler(`systemd/unificar-tarefa@${t.nome}.timer`);
      expect(valor(timer, 'OnCalendar'), t.nome).toEqual([t.agenda]);
      expect(valor(timer, 'Persistent'), t.nome).toEqual(['true']);
      expect(valor(timer, 'Unit'), t.nome).toEqual([`unificar-tarefa@${t.nome}.service`]);
      expect(valor(timer, 'WantedBy'), t.nome).toEqual(['timers.target']);
    }
    expect(tarefas.find((t) => t.nome === 'fila-email')?.agenda).toBe('*:0/5');
  });

  it('a limpeza espera o backup do dia (After=, sem Requires=/Wants=, que rodariam um backup novo)', () => {
    const limpeza = ler('systemd/unificar-tarefa@limpeza.service.d/limpeza.conf');
    expect(valor(limpeza, 'After')).toEqual(['unificar-backup.service']);
    expect(limpeza).not.toMatch(/^(Requires|Wants|BindsTo)=/m);
    expect(limpeza).toMatch(/^\[Service\]\n@@LIMPEZA_ESCRITA@@$/m);
    // e a agenda dela é depois da janela do backup (02:40 + até 15 min)
    const backup = valor(ler('systemd/unificar-backup.timer'), 'OnCalendar')[0]!;
    expect(backup).toBe('*-*-* 02:40:00');
    expect(valor(ler('systemd/unificar-tarefa@limpeza.timer'), 'OnCalendar')).toEqual(['*-*-* 04:20']);
  });

  /** Os comentários de um arquivo do systemd, sem os "#", numa linha só. */
  const comentario = (texto: string) =>
    texto
      .split('\n')
      .filter((l) => l.startsWith('#'))
      .map((l) => l.replace(/^#+\s*/, ''))
      .join(' ')
      .replace(/\s+/g, ' ');

  it('carga2-04: o smtp.conf diz o que a fila faz com o SMTP fora da caixa (erro de conexão gasta tentativa)', () => {
    const texto = comentario(ler('systemd/unificar-tarefa@fila-email.service.d/smtp.conf'));
    expect(Nucleo.CODIGOS_RETIDA).not.toContain('CONEXAO');
    expect(texto).not.toMatch(/retida até lá, sem perder mensagem nem gastar tentativa/);
    expect(texto).toMatch(/\(CONEXAO\) é falha temporária, não de configuração: GASTA TENTATIVA/);
  });

  it('ver1-carga-01: o smtp.conf instalado dá o prazo da falha definitiva com a espera entre as tentativas (XN31)', () => {
    const texto = comentario(ler('systemd/unificar-tarefa@fila-email.service.d/smtp.conf'));
    const F = Nucleo.FILA_EMAIL;
    // o texto de antes (sem a espera): "vira failed na 3ª rodada, uns 10 minutos depois da troca"
    expect(texto).not.toMatch(/na 3ª rodada|uns 10 minutos/);
    expect(texto).toContain(`espera de ${F.esperaEntreTentativasMinutos} min entre as tentativas (XN31`);
    const horas = ((F.maxTentativas - 1) * F.esperaEntreTentativasMinutos) / 60;
    expect(texto).toMatch(
      new RegExp(`a 3ª tentativa .*"failed" definitivo, vem cerca de ${horas} h depois da 1ª`),
    );
    // a ordem segura de troca e o reenvio depois de provisionar continuam lá
    expect(texto).toMatch(/reenvie pela tela da fila \(Administração > E-mail\)\s+depois de provisionar/);
    expect(texto).toMatch(/Ordem segura para trocar de servidor: provisionar primeiro/);
  });

  it('carga2-05: a unit não promete entrega única e dá à mensagem em voo o orçamento da conversa antes do SIGKILL', () => {
    const texto = comentario(modelo);
    expect(texto).not.toMatch(/impedem a dupla entrega mesmo se uma rodada for interrompida/);
    expect(texto).toMatch(/pelo menos uma vez/);
    const parar = valor(modelo, 'TimeoutStopSec');
    expect(parar).toHaveLength(1);
    const m = /^(\d+)(min|s)?$/.exec(parar[0]!)!;
    const segundos = Number(m[1]) * (m[2] === 'min' ? 60 : 1);
    const E = Nucleo.EMAIL_DERIVADOS;
    expect(segundos).toBeGreaterThan(E.orcamentoMultiplo * E.tempoLimiteMax);
    // o sinal da parada é o SIGTERM (o padrão), que tarefas.ts trata
    expect(valor(modelo, 'KillSignal')).toEqual([]);
    expect(readFileSync(new URL('../../src/tarefas.ts', import.meta.url), 'utf8')).toMatch(
      /process\.once\('SIGTERM'/,
    );
  });

  /** Uma função do lib/webapp.sh, rodada de verdade pelo bash. */
  function bashLib(script: string, ...args: string[]) {
    return spawnSync(
      'bash',
      ['-c', `source "$1"; source "$2"; shift 2; ${script}`, 'bash', fileURLToPath(new URL('lib/comum.sh', VPS)),
        fileURLToPath(new URL('lib/webapp.sh', VPS)), ...args], // prettier-ignore
      { encoding: 'utf8' },
    );
  }

  it('a rede da fila-email: só os endereços do SMTP (MAIL_LOCK=1 sem consultar o banco), as redes fixadas ou nada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(env, 'MAIL_LOCK=1\nMAIL_HOST=192.0.2.25\n');
      expect(bashLib('webapp_smtp_rede "$1" banco_x', env).stdout).toMatch(/^IPAddressAllow=192\.0\.2\.25$/m);
      writeFileSync(env, 'MAIL_LOCK=1\nMAIL_HOST=\n');
      const vazio = bashLib('webapp_smtp_rede "$1" banco_x', env);
      expect(vazio.status).toBe(0);
      expect(vazio.stdout).not.toMatch(/^IPAddress/m);
      expect(bashLib('webapp_smtp_rede "$1" banco_x "198.51.100.0/24 2001:db8::/32"', env).stdout).toMatch(
        /^IPAddressAllow=198\.51\.100\.0\/24 2001:db8::\/32$/m,
      );
      expect(bashLib('webapp_smtp_rede "$1" banco_x "evil;rm"', env).status).not.toBe(0);
      expect(bashLib('webapp_smtp_rede "$1" banco_x qualquer', env).stdout).toMatch(/^IPAddressDeny=$/m);
      writeFileSync(env, 'MAIL_LOCK=1\nMAIL_HOST=smtp.example.com;x\n');
      expect(bashLib('webapp_smtp_rede "$1" banco_x', env).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('SMTP na própria máquina: o provisionar avisa (o Node nunca conecta em loopback, XA17)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      for (const host of ['127.0.0.1', '127.0.1.1', '::1']) {
        writeFileSync(env, `MAIL_LOCK=1\nMAIL_HOST=${host}\n`);
        expect(bashLib('webapp_smtp_loopback "$1" banco_x', env).status, host).toBe(0);
      }
      for (const host of ['192.0.2.25', '10.0.0.5', '']) {
        writeFileSync(env, `MAIL_LOCK=1\nMAIL_HOST=${host}\n`);
        expect(bashLib('webapp_smtp_loopback "$1" banco_x', env).status, host).toBe(1);
      }
      const provisionar = ler('provisionar.sh');
      expect(provisionar).toMatch(
        /if webapp_smtp_loopback "\$WEBAPP_ENV" "\$DB_NOME"; then\n\s+lembrar "[^"]*XA17[^"]*EMAIL_REDES_PERMITIDAS/,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('as pastas da limpeza: as do webapp.env (com "-"), nenhuma quando vazias, e caminho estranho recusado', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(
        env,
        'LIMPEZA_LOGS_DIRS=/srv/unificar/portal/storage/logs\nBACKUP_DIR="/srv/unificar/backups"\n',
      );
      expect(bashLib('webapp_limpeza_escrita "$1"', env).stdout).toMatch(
        /^ReadWritePaths=-\/srv\/unificar\/portal\/storage\/logs -\/srv\/unificar\/backups\/tmp$/m,
      );
      writeFileSync(env, 'LIMPEZA_LOGS_DIRS=\nBACKUP_DIR=\n');
      expect(bashLib('webapp_limpeza_escrita "$1"', env).stdout).not.toMatch(/^ReadWritePaths/m);
      writeFileSync(env, 'LIMPEZA_LOGS_DIRS=/srv/x y\nBACKUP_DIR=\n');
      expect(bashLib('webapp_limpeza_escrita "$1"', env).status).not.toBe(0);
      writeFileSync(env, 'LIMPEZA_LOGS_DIRS=/\nBACKUP_DIR=\n');
      expect(bashLib('webapp_limpeza_escrita "$1"', env).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a gravação da retenção do chat: só <UPLOADS_DIR>/chat/attachments (com "-"), nenhuma sem UPLOADS_DIR, caminho estranho recusado', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(env, 'UPLOADS_DIR=/srv/unificar/portal/uploads\n');
      const r = bashLib('webapp_chat_escrita "$1"', env);
      expect(r.status).toBe(0);
      expect(r.stdout.match(/^ReadWritePaths=.*$/gm)).toEqual([
        'ReadWritePaths=-/srv/unificar/portal/uploads/chat/attachments',
      ]);
      writeFileSync(env, 'UPLOADS_DIR="/srv/unificar/portal/uploads/"\n');
      expect(bashLib('webapp_chat_escrita "$1"', env).stdout).toMatch(
        /^ReadWritePaths=-\/srv\/unificar\/portal\/uploads\/chat\/attachments$/m,
      );
      writeFileSync(env, 'UPLOADS_DIR=\n');
      const vazio = bashLib('webapp_chat_escrita "$1"', env);
      expect(vazio.status).toBe(0);
      expect(vazio.stdout).not.toMatch(/^ReadWritePaths/m);
      for (const ruim of ['/srv/x y', '/', 'relativo/uploads', '/srv/../etc']) {
        writeFileSync(env, `UPLOADS_DIR=${ruim}\n`);
        expect(bashLib('webapp_chat_escrita "$1"', env).status, ruim).not.toBe(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('as pastas do RH (webapp_rh_escrita): a API nas duas raízes; a rh-rotina nas três pastas da limpeza e na complaints/ privada', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(
        env,
        'UPLOADS_DIR=/srv/unificar/portal/uploads\nSTORAGE_DIR="/srv/unificar/portal/storage/"\n',
      );
      expect(bashLib('webapp_rh_escrita "$1" api', env).stdout).toMatch(
        /^ReadWritePaths=-\/srv\/unificar\/portal\/storage\/uploads\/rh -\/srv\/unificar\/portal\/uploads\/rh$/m,
      );
      const rotina = bashLib('webapp_rh_escrita "$1" rotina', env).stdout;
      const pastas = /^ReadWritePaths=(.*)$/m.exec(rotina)![1]!.split(' ');
      // as pastas da limpeza de órfãos do código (RH.PASTAS_DE_ORFAOS), privada primeiro
      // e a complaints/ da raiz privada: o passo canal muda o anexo da área de
      // espera para a pasta final na hora seguinte (revisão 1, seg1-04)
      expect(pastas).toEqual([
        ...RH.PASTAS_DE_ORFAOS.map((s) => `-/srv/unificar/portal/storage/uploads/rh/${s}`),
        ...RH.PASTAS_DE_ORFAOS.map((s) => `-/srv/unificar/portal/uploads/rh/${s}`),
        `-/srv/unificar/portal/storage/uploads/rh/${SUBPASTA_DENUNCIAS}`,
      ]);
      // nunca a complaints/ da pública legada nem as públicas
      expect(rotina).not.toContain(`/portal/uploads/rh/${SUBPASTA_DENUNCIAS}`);
      for (const p of SUBPASTAS_PUBLICAS_RH) expect(rotina).not.toContain(`/${p}`);
      // sem STORAGE_DIR, só a pública; sem os dois, nenhuma
      writeFileSync(env, 'UPLOADS_DIR=/srv/unificar/portal/uploads\nSTORAGE_DIR=\n');
      expect(bashLib('webapp_rh_escrita "$1" api', env).stdout).toMatch(
        /^ReadWritePaths=-\/srv\/unificar\/portal\/uploads\/rh$/m,
      );
      writeFileSync(env, 'UPLOADS_DIR=\nSTORAGE_DIR=\n');
      const nada = bashLib('webapp_rh_escrita "$1" api', env);
      expect(nada.status).toBe(0);
      expect(nada.stdout).not.toMatch(/^ReadWritePaths/m);
      // caminho estranho (espaço, raiz, subida) ou modo desconhecido: recusa
      for (const ruim of ['/srv/x y', '/', '/srv/../etc', 'relativo']) {
        writeFileSync(env, `UPLOADS_DIR=/srv/u\nSTORAGE_DIR=${ruim}\n`);
        expect(bashLib('webapp_rh_escrita "$1" api', env).status, ruim).not.toBe(0);
      }
      writeFileSync(env, 'UPLOADS_DIR=/srv/u\nSTORAGE_DIR=/srv/s\n');
      expect(bashLib('webapp_rh_escrita "$1" tudo', env).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('RH, DR1: a rede da API libera a consulta de CEP (RH_CEP_REDES fixas ou o host de RH_CEP_URL), e só ela', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      writeFileSync(env, 'RH_CEP_URL=https://192.0.2.80/ws\n');
      expect(bashLib('webapp_cep_rede "$1"', env).stdout).toMatch(/^IPAddressAllow=192\.0\.2\.80$/m);
      writeFileSync(env, 'RH_CEP_URL=https://192.0.2.80/ws\nRH_CEP_REDES="198.51.100.0/24 2001:db8::/32"\n');
      expect(bashLib('webapp_cep_rede "$1"', env).stdout).toMatch(
        /^IPAddressAllow=198\.51\.100\.0\/24 2001:db8::\/32$/m,
      );
      // nome que não resolve: nada liberado, só o comentário (a tela segue sem preencher)
      writeFileSync(env, 'RH_CEP_URL=https://cep.invalido.example/ws\n');
      const sem = bashLib('webapp_cep_rede "$1"', env);
      expect(sem.status).toBe(0);
      expect(sem.stdout).not.toMatch(/^IPAddress/m);
      // recusas: http, caractere estranho, rede inválida
      for (const ruim of [
        'RH_CEP_URL=http://192.0.2.80/ws',
        'RH_CEP_URL=https://a;b/ws',
        'RH_CEP_REDES=evil;rm',
      ]) {
        writeFileSync(env, `${ruim}\n`);
        expect(bashLib('webapp_cep_rede "$1"', env).status, ruim).not.toBe(0);
      }
      // dentro da seção de rede da API (Moodle desligado), depois da negação geral
      writeFileSync(env, 'MAIL_LOCK=1\nMAIL_HOST=\nRH_CEP_URL=https://192.0.2.80/ws\n');
      const rede = bashLib('webapp_rede_da_api "$1" banco_x', env).stdout;
      expect(rede).toMatch(/^IPAddressDeny=any\nIPAddressAllow=localhost$/m);
      expect(rede).toMatch(/^IPAddressAllow=192\.0\.2\.80$/m);
      // a tarefa (a fila-email) não ganha o CEP: só a unit da API
      expect(ler('systemd/unificar-tarefa@.service')).not.toMatch(/CEP/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('RH: o permissoes.sh cria a raiz privada (as seis subpastas) do site, sem grupo do Node, e as públicas são as do código', () => {
    const script = ler('permissoes.sh');
    const publicas = /^RH_PUBLICAS=\(([^)]*)\)$/m.exec(script)![1]!.split(' ');
    const privadas = /^RH_PRIVADAS=\(([^)]*)\)$/m.exec(script)![1]!.split(' ');
    expect(publicas).toEqual([...SUBPASTAS_PUBLICAS_RH]);
    expect(privadas).toEqual([
      'documents',
      'certificates',
      'resumes',
      'announcement_files',
      'vaccines',
      'complaints',
    ]);
    // as gravadas pela API e as da limpeza estão entre as privadas; nenhuma é pública
    for (const s of [
      SUBPASTAS_RH.documentos,
      SUBPASTAS_RH.atestados,
      SUBPASTA_DENUNCIAS,
      ...RH.PASTAS_DE_ORFAOS,
    ])
      expect(privadas).toContain(s);
    for (const s of privadas) expect(publicas).not.toContain(s);
    // criadas como as outras de storage/ (do site, 0770: o pasta_app acerta dono e modo de
    // cada uma), depois da árvore de storage/ e antes de uploads/ (junção com a 7b: a árvore
    // fica nos dois ramos do modo do app novo, o da Manutenção e o sem app)
    const bloco = script.slice(script.indexOf('pasta_app "$RAIZ/storage/uploads/rh" 0770'));
    expect(bloco).toMatch(
      /^pasta_app "\$RAIZ\/storage\/uploads\/rh" 0770\nfor sub in "\$\{RH_PRIVADAS\[@\]\}"; do\n {4}pasta_app "\$RAIZ\/storage\/uploads\/rh\/\$sub" 0770\ndone\n\n# ---- uploads\/ ----/,
    );
    const antes = script.slice(0, script.indexOf('pasta_app "$RAIZ/storage/uploads/rh" 0770'));
    expect(antes).toMatch(
      /\n {4}arvore "\$RAIZ\/storage" 0770 0660 "\$RAIZ\/storage\/uploads\/manutencao"\n/,
    );
    expect(antes).toMatch(/\n {4}arvore "\$RAIZ\/storage" 0770 0660\n/);
    // nada de grupo dividido com o Node na raiz do RH (plano §4.5)
    expect(script).not.toMatch(/storage\/uploads\/rh[^\n]*USUARIO_WEBAPP/);
  });

  it('o APP_KEY é conferido contra a app.key do config.php sem mostrar nenhuma das duas', () => {
    const php = ['/usr/bin/php8.4', '/usr/bin/php8.3', '/usr/bin/php'].find((p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
    if (!php) return;
    const dir = mkdtempSync(join(tmpdir(), 'tarefas-env-'));
    try {
      const env = join(dir, 'webapp.env');
      const cfg = join(dir, 'config.php');
      writeFileSync(cfg, "<?php return ['app' => ['key' => 'chave-ficticia-do-teste']];");
      const conferir = () => bashLib('webapp_conferir_app_key "$1" "$2" "$3"', cfg, env, php);
      writeFileSync(env, 'APP_KEY=chave-ficticia-do-teste\n');
      const igual = conferir();
      expect(igual.status).toBe(0);
      expect(igual.stdout + igual.stderr).not.toContain('chave-ficticia');
      writeFileSync(env, 'APP_KEY="outra-chave"\n');
      expect(conferir().status).toBe(1);
      writeFileSync(env, 'APP_KEY=\n');
      expect(conferir().status).toBe(2);
      // fid1-04: app.key presente e vazia (ou null) não tem APP_KEY equivalente — código próprio
      for (const vazia of ["''", 'null']) {
        writeFileSync(cfg, `<?php return ['app' => ['key' => ${vazia}]];`);
        for (const chave of ['', 'sem-chave', 'chave-ficticia-do-teste']) {
          writeFileSync(env, `APP_KEY=${chave}\n`);
          expect(conferir().status, `${vazia} × '${chave}'`).toBe(4);
        }
      }
      // app.key AUSENTE: o PHP usa 'sem-chave'; APP_KEY=sem-chave equivale, vazio é recusado pela fila em produção
      writeFileSync(cfg, "<?php return ['app' => ['name' => 'Portal fictício']];");
      writeFileSync(env, 'APP_KEY=sem-chave\n');
      expect(conferir().status).toBe(0);
      writeFileSync(env, 'APP_KEY=\n');
      expect(conferir().status).toBe(5);
      writeFileSync(env, 'APP_KEY=chave-ficticia-do-teste\n');
      expect(conferir().status).toBe(1);
      writeFileSync(cfg, '<?php return 42;');
      expect(conferir().status).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.getuid?.() !== 0)(
    'unificar-executor: trocar o executor ou travar o PHP exige --confirmar (nada é tocado sem ele)',
    () => {
      const dir = mkdtempSync(join(tmpdir(), 'executor-'));
      try {
        const env = join(dir, 'unificar.env');
        writeFileSync(env, 'DB_NOME=banco_que_nao_existe\nDB_USUARIO=ninguem\n');
        chmodSync(env, 0o600);
        for (const acao of ['node', 'php', 'travar-php', 'destravar-php']) {
          const r = spawnSync('bash', [fileURLToPath(new URL('executor.sh', VPS)), acao], {
            encoding: 'utf8',
            env: {
              ...process.env,
              UNIFICAR_ENV: env,
              UNIFICAR_LIB: fileURLToPath(new URL('lib/comum.sh', VPS)),
            },
          });
          expect(r.status, acao).toBe(1);
          expect(r.stderr, acao).toContain('--confirmar');
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it('o provisionar.sh só liga os timers das tarefas com TAREFAS_NODE=1 e desliga o do cron.php com cron.executor = node', () => {
    const prov = ler('provisionar.sh');
    expect(prov).toMatch(/TAREFAS_NODE=\$\{TAREFAS_NODE:-0\}/);
    const ligar = prov.indexOf('systemctl enable --now "$t"');
    expect(ligar).toBeGreaterThan(prov.indexOf('if [[ $TAREFAS_NODE == 1 ]]; then'));
    expect(prov.indexOf('systemctl enable --now "$t"', ligar + 1)).toBe(-1);
    // o timer do cron.php e o TAREFAS_NODE=0 passam pelas funções de lib/comum.sh,
    // exercitadas de verdade em test/integracao/executor-unico.test.ts
    expect(prov).toMatch(/^\s+executor_ajustar_cron_do_php "\$DB_NOME" "\$RAIZ" "\$CONFIG_DIR"$/m);
    expect(prov).toMatch(
      /executor_desligar_tarefas_do_node "\$DB_NOME" "TAREFAS_NODE=0" \$\(timers_das_tarefas\)/,
    );
    expect(prov).not.toMatch(/LOWER\(TRIM\(setting_value\)\)/);
    expect(ler('lib/comum.sh')).toMatch(
      /if \[\[ \$executor == node \]\]; then[\s\S]{0,200}systemctl disable --now unificar-cron\.timer/,
    );
  });
});

describe('carga2-03: o unificar-permissoes não mexe nos temporários que o Node ainda escreve', () => {
  // O bloco de uploads/documentos do permissoes.sh, rodado de verdade numa
  // pasta temporária: chown e chmod trocados por registradores no PATH (o
  // find -exec chama o executável, não uma função do shell), sem_link e
  // como_app neutros. O dono "nobody"/"nogroup" existe em qualquer máquina.
  it('o envio em andamento fica com o dono e o modo dele; o temporário esquecido há mais de 2 h é apagado', () => {
    const script = ler('permissoes.sh');
    const inicio = script.indexOf('if [[ $documentos_webapp -eq 1 ]]; then\n    d=$RAIZ/uploads/documentos');
    const fim = script.indexOf('elif [[ -d $RAIZ/uploads/documentos ]]', inicio);
    expect(inicio).toBeGreaterThan(-1);
    expect(fim).toBeGreaterThan(inicio);
    const bloco = script.slice(inicio, fim) + 'fi\n';
    const tmp = mkdtempSync(join(tmpdir(), 'perm-docs-'));
    try {
      const bin = join(tmp, 'bin');
      const docs = join(tmp, 'raiz', 'uploads', 'documentos', 'hospital_1');
      mkdirSync(bin, { recursive: true });
      mkdirSync(docs, { recursive: true });
      for (const cmd of ['chown', 'chmod']) {
        writeFileSync(
          join(bin, cmd),
          `#!/bin/sh\nfor a in "$@"; do echo "${cmd} $a"; done >> "${tmp}/registro"\n`,
        );
        chmodSync(join(bin, cmd), 0o755);
      }
      writeFileSync(join(docs, 'doc_1.pdf'), 'x');
      chmodSync(join(docs, 'doc_1.pdf'), 0o600);
      writeFileSync(join(docs, '.envio-aaaaaaaaaaaaaaaa.part'), 'em andamento');
      chmodSync(join(docs, '.envio-aaaaaaaaaaaaaaaa.part'), 0o600);
      writeFileSync(join(docs, '.envio-bbbbbbbbbbbbbbbb.part'), 'sobra de envio que caiu');
      const r = spawnSync(
        'bash',
        [
          '-c',
          [
            'set -euo pipefail',
            'sem_link() { :; }',
            'recusar() { echo "$*" >&2; exit 1; }',
            'como_app() { "$@"; }',
            'documentos_webapp=1',
            `RAIZ='${join(tmp, 'raiz')}'`,
            'USUARIO_APP=nobody',
            'GRUPO_DOCUMENTOS=nogroup',
            // o temporário esquecido: sem escrita há 3 horas
            `touch -d '-3 hours' '${join(docs, '.envio-bbbbbbbbbbbbbbbb.part')}'`,
            bloco,
          ].join('\n'),
        ],
        { env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }, encoding: 'utf8' },
      );
      expect(r.status, r.stderr).toBe(0);
      const registro = readFileSync(join(tmp, 'registro'), 'utf8');
      // o arquivo do documento recebe dono e modo
      expect(registro).toContain(join(docs, 'doc_1.pdf'));
      // o envio em andamento, não
      expect(registro).not.toContain('.envio-aaaaaaaaaaaaaaaa.part');
      expect(readFileSync(join(docs, '.envio-aaaaaaaaaaaaaaaa.part'), 'utf8')).toBe('em andamento');
      // e a sobra de 3 horas sumiu
      expect(() => readFileSync(join(docs, '.envio-bbbbbbbbbbbbbbbb.part'))).toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

/**
 * O bloco de uploads/documentos do permissoes.sh, de verdade, numa pasta
 * temporária (como no carga2-03): chown e chmod de mentira no PATH, que se
 * comportam como os de verdade com arquivo que não existe ("cannot access",
 * saída 1) e registram o resto. `sumir` (opcional) é apagado na primeira
 * chamada do chown — o arquivo que o Node remove depois de o find listar e
 * antes de o comando agir. `negado` (opcional) dá "Operation not permitted".
 */
function rodarBlocoDosDocumentos(
  preparar: (docs: string) => void,
  opcoes: { sumir?: string; negado?: string; antes?: string } = {},
) {
  const script = ler('permissoes.sh');
  const inicio = script.indexOf('if [[ $documentos_webapp -eq 1 ]]; then\n    d=$RAIZ/uploads/documentos');
  const fim = script.indexOf('elif [[ -d $RAIZ/uploads/documentos ]]', inicio);
  expect(inicio).toBeGreaterThan(-1);
  expect(fim).toBeGreaterThan(inicio);
  const bloco = script.slice(inicio, fim) + 'fi\n';
  const tmp = mkdtempSync(join(tmpdir(), 'perm-docs-'));
  try {
    const bin = join(tmp, 'bin');
    const docs = join(tmp, 'raiz', 'uploads', 'documentos', 'hospital_1');
    mkdirSync(bin, { recursive: true });
    mkdirSync(docs, { recursive: true });
    preparar(docs);
    if (opcoes.sumir) writeFileSync(join(tmp, 'sumir'), join(docs, opcoes.sumir));
    for (const cmd of ['chown', 'chmod']) {
      writeFileSync(
        join(bin, cmd),
        [
          '#!/bin/sh',
          cmd === 'chown'
            ? `if [ -e '${tmp}/sumir' ]; then rm -f -- "$(cat '${tmp}/sumir')"; rm -f '${tmp}/sumir'; fi`
            : ':',
          'rc=0; alvo=',
          'for a do',
          '  case $a in -h|--) continue ;; esac',
          '  if [ -z "$alvo" ]; then alvo=$a; continue; fi',
          `  if [ ! -e "$a" ] && [ ! -L "$a" ]; then echo "${cmd}: cannot access '$a': No such file or directory" >&2; rc=1`,
          `  elif [ "\${a##*/}" = '${opcoes.negado ?? '-'}' ]; then echo "${cmd}: changing '$a': Operation not permitted" >&2; rc=1`,
          `  else echo "${cmd} $alvo $a" >> '${tmp}/registro'; fi`,
          'done',
          'exit $rc',
          '',
        ].join('\n'),
      );
      chmodSync(join(bin, cmd), 0o755);
    }
    const r = spawnSync(
      'bash',
      [
        '-c',
        [
          'set -euo pipefail',
          'sem_link() { :; }',
          'recusar() { echo "$*" >&2; exit 1; }',
          'como_app() { "$@"; }',
          'documentos_webapp=1',
          `RAIZ='${join(tmp, 'raiz')}'`,
          'USUARIO_APP=nobody',
          'GRUPO_DOCUMENTOS=nogroup',
          opcoes.antes ?? ':',
          bloco,
          'echo "bloco inteiro"',
        ].join('\n'),
      ],
      {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    let registro = '';
    try {
      registro = readFileSync(join(tmp, 'registro'), 'utf8');
    } catch {
      // nada registrado
    }
    return { codigo: r.status, saida: r.stdout, erro: r.stderr, registro, docs };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

describe('v3-trava_deploy-06: o unificar-permissoes não para quando um arquivo some durante a varredura', () => {
  it('o arquivo apagado depois de o find listar e antes do chown: o script segue e acerta os outros', () => {
    const r = rodarBlocoDosDocumentos(
      (docs) => {
        for (const n of ['doc_1.pdf', 'doc_some.pdf', 'doc_3.pdf']) writeFileSync(join(docs, n), 'x');
      },
      { sumir: 'doc_some.pdf' },
    );
    // antes: "chown: cannot access '.../doc_some.pdf'" e o set -e parava o script ali
    expect(r.codigo, r.erro).toBe(0);
    expect(r.saida).toContain('bloco inteiro');
    expect(r.registro).toContain(`chown nobody:nogroup ${join(r.docs, 'doc_1.pdf')}`);
    expect(r.registro).toContain(`chown nobody:nogroup ${join(r.docs, 'doc_3.pdf')}`);
    expect(r.registro).toContain(`chmod 0640 ${join(r.docs, 'doc_3.pdf')}`);
    expect(r.erro).not.toContain('cannot access');
  });

  it('o erro de verdade (o arquivo existe e o chown falha) continua parando o script', () => {
    const r = rodarBlocoDosDocumentos(
      (docs) => {
        for (const n of ['doc_1.pdf', 'doc_negado.pdf']) writeFileSync(join(docs, n), 'x');
      },
      { negado: 'doc_negado.pdf' },
    );
    expect(r.codigo).not.toBe(0);
    expect(r.saida).not.toContain('bloco inteiro');
    expect(r.erro).toContain('Operation not permitted');
  });

  it('temporários apagados ENQUANTO o find varre (corrida de verdade): o script vai até o fim', () => {
    // 20 000 temporários esquecidos (para o -mmin +120 -delete) e um processo
    // apagando-os ao mesmo tempo, como os envios que terminam durante a
    // publicação; antes, o find do -mmin saía com "No such file or directory"
    // (o -mmin precisa olhar o arquivo, que já não estava lá). O documento
    // que some antes do chown é o caso acima, sem depender de corrida.
    const r = rodarBlocoDosDocumentos(() => undefined, {
      antes: [
        'cd "$RAIZ/uploads/documentos/hospital_1"',
        "seq -f '%016g' 1 20000 | sed 's/^/.envio-/; s/$/.part/' | xargs touch -d '-3 hours'",
        'ls -A | xargs -n 40 rm -f &',
        'cd - >/dev/null',
      ].join('\n'),
    });
    expect(r.codigo, r.erro.slice(0, 400)).toBe(0);
    expect(r.saida).toContain('bloco inteiro');
  }, 60_000);
});

describe('v3-trava_deploy-07: pasta com nome de temporário não escapa do dono e do modo', () => {
  it('a pasta .envio-*.part (e o que há nela) recebe dono e modo, com aviso; o temporário de verdade continua de fora', () => {
    const pasta = '.envio-0000000000000000.part';
    const r = rodarBlocoDosDocumentos((docs) => {
      mkdirSync(join(docs, pasta));
      writeFileSync(join(docs, pasta, 'guardado.pdf'), 'x');
      writeFileSync(join(docs, '.envio-aaaaaaaaaaaaaaaa.part'), 'em andamento');
    });
    expect(r.codigo, r.erro).toBe(0);
    // antes: a pasta era podada pelo nome — nem ela nem o arquivo dela recebiam
    // o dono, e o chmod do site dava EPERM nelas em toda publicação
    expect(r.registro).toContain(`chown nobody:nogroup ${join(r.docs, pasta)}\n`);
    expect(r.registro).toContain(`chown nobody:nogroup ${join(r.docs, pasta, 'guardado.pdf')}`);
    expect(r.registro).toContain(`chmod 3770 ${join(r.docs, pasta)}\n`);
    expect(r.registro).toContain(`chmod 0640 ${join(r.docs, pasta, 'guardado.pdf')}`);
    expect(r.erro).toContain(`AVISO: pasta com nome de temporário do Node em uploads/documentos`);
    expect(r.erro).toContain(join(r.docs, pasta));
    expect(r.registro).not.toContain('.envio-aaaaaaaaaaaaaaaa.part');
  });

  it('o publicar.sh diz qual passo falhou quando o unificar-permissoes para', () => {
    expect(ler('publicar.sh')).toMatch(
      /sudo \/usr\/local\/sbin\/unificar-permissoes \\\n\s+\|\| erro "o acerto das pastas de dados \(unificar-permissoes, passo 5\) falhou\./,
    );
  });
});

/**
 * O bloco de storage/ do permissoes.sh (raiz privada da Manutenção, DM4 e
 * DM105), de verdade, numa pasta temporária: as funções do próprio script
 * (sem_link, pasta_app, arvore, pasta_travessia), chown e chmod trocados por
 * registradores no PATH (o find -exec chama o executável), como_app e
 * como_webapp neutros. "daemon" faz o papel do usuário do site e "bin" o do
 * Node (existem em qualquer Debian/Ubuntu; o find recusa nome inexistente).
 */
function rodarBlocoDoStorage(manutencaoWebapp: 0 | 1, preparar: (raiz: string) => void) {
  const script = ler('permissoes.sh');
  const fIni = script.indexOf('# sem_link CAMINHO');
  const fFim = script.indexOf('# ---- o app novo está ligado?');
  const bIni = script.indexOf('if [[ $manutencao_webapp -eq 1 ]]; then\n    pasta_travessia "$RAIZ/storage"');
  const bFim = script.indexOf('# ---- uploads/ ----', bIni);
  const subpastas = /^MANUTENCAO_SUBPASTAS=\(.*\)$/m.exec(script)?.[0];
  const privadasRh = /^RH_PRIVADAS=\(.*\)$/m.exec(script)?.[0];
  expect(fIni).toBeGreaterThan(-1);
  expect(fFim).toBeGreaterThan(fIni);
  expect(bIni).toBeGreaterThan(fFim);
  expect(bFim).toBeGreaterThan(bIni);
  expect(subpastas).toBeDefined();
  expect(privadasRh).toBeDefined();
  const tmp = mkdtempSync(join(tmpdir(), 'perm-storage-'));
  try {
    const bin = join(tmp, 'bin');
    const raiz = join(tmp, 'raiz');
    mkdirSync(bin, { recursive: true });
    mkdirSync(raiz, { recursive: true });
    preparar(raiz);
    for (const cmd of ['chown', 'chmod']) {
      writeFileSync(
        join(bin, cmd),
        [
          '#!/bin/sh',
          'alvo=',
          'for a do',
          '  case $a in -h|--) continue ;; esac',
          '  if [ -z "$alvo" ]; then alvo=$a; continue; fi',
          `  echo "${cmd} $alvo $a" >> '${tmp}/registro'`,
          'done',
          '',
        ].join('\n'),
      );
      chmodSync(join(bin, cmd), 0o755);
    }
    const r = spawnSync(
      'bash',
      [
        '-c',
        [
          'set -euo pipefail',
          'recusar() { echo "$*" >&2; exit 1; }',
          `RAIZ='${raiz}'`,
          `BASE='${tmp}'`,
          `SESSOES_DIR='${tmp}/sessoes/php'`,
          'USUARIO_APP=daemon',
          'USUARIO_WEBAPP=bin',
          subpastas ?? '',
          privadasRh ?? '',
          script.slice(fIni, fFim),
          // depois das funções do script: o usuário trocado vira chamada direta
          'como_app() { "$@"; }',
          'como_webapp() { "$@"; }',
          `manutencao_webapp=${manutencaoWebapp}`,
          `touch -d '-3 hours' '${join(raiz, 'storage/uploads/manutencao/os_photos/.envio-velho.part')}'`,
          script.slice(bIni, bFim),
          'echo "bloco inteiro"',
        ].join('\n'),
      ],
      {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` },
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    let registro = '';
    try {
      registro = readFileSync(join(tmp, 'registro'), 'utf8');
    } catch {
      // nada registrado
    }
    const m = join(raiz, 'storage/uploads/manutencao');
    const existe = (p: string) => {
      try {
        statSync(join(m, p));
        return true;
      } catch {
        return false;
      }
    };
    return {
      codigo: r.status,
      saida: r.stdout,
      erro: r.stderr,
      registro,
      raiz,
      m,
      existe: [
        'os_photos',
        'calibrations',
        'cleaning',
        'inspections',
        'os_photos/.envio-recente.part',
        'os_photos/.envio-velho.part',
      ].filter(existe),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function prepararStorage(raiz: string) {
  const m = join(raiz, 'storage/uploads/manutencao/os_photos');
  mkdirSync(m, { recursive: true });
  mkdirSync(join(raiz, 'storage/uploads/rh_privado'), { recursive: true });
  writeFileSync(join(m, 'foto_1.jpg'), 'x');
  chmodSync(join(m, 'foto_1.jpg'), 0o644);
  writeFileSync(join(m, '.envio-recente.part'), 'em andamento');
  writeFileSync(join(m, '.envio-velho.part'), 'sobra de envio que caiu');
  writeFileSync(join(raiz, 'storage/uploads/rh_privado/atestado.pdf'), 'x');
}

describe('raiz privada da Manutenção no unificar-permissoes (parte b, DM105)', () => {
  it('com o app novo: storage/ e storage/uploads 0710 com o grupo do Node, a raiz privada e as quatro subpastas só do Node', () => {
    const r = rodarBlocoDoStorage(1, prepararStorage);
    expect(r.codigo, r.erro).toBe(0);
    expect(r.saida).toContain('bloco inteiro');
    const linhas = r.registro.split('\n');
    for (const d of ['storage', 'storage/uploads']) {
      const p = join(r.raiz, d);
      // a travessia: dono o site, depois 0700, só então o grupo do Node e 0710
      const i0700 = linhas.indexOf(`chmod 0700 ${p}`);
      const iGrupo = linhas.indexOf(`chown :bin ${p}`);
      const i0710 = linhas.indexOf(`chmod 0710 ${p}`);
      expect(linhas, d).toContain(`chown daemon ${p}`);
      expect(i0700, d).toBeGreaterThan(-1);
      expect(iGrupo, d).toBeGreaterThan(i0700);
      expect(i0710, d).toBeGreaterThan(iGrupo);
      // o arvore do site não reescreve as duas (fixas): nem dono nem 0770
      expect(linhas, d).not.toContain(`chown daemon:daemon ${p}`);
      expect(linhas, d).not.toContain(`chmod 0770 ${p}`);
    }
    // as outras pastas de storage/ seguem do site
    expect(linhas).toContain(
      `chown daemon:daemon ${join(r.raiz, 'storage/uploads/rh_privado/atestado.pdf')}`,
    );
    expect(linhas).toContain(`chmod 0660 ${join(r.raiz, 'storage/uploads/rh_privado/atestado.pdf')}`);
    // a raiz privada: do Node, 0750; nada dela passa pelo arvore do site
    expect(linhas).toContain(`chown bin:bin ${r.m}`);
    expect(linhas).toContain(`chmod 0750 ${r.m}`);
    expect(r.registro).not.toMatch(/^chown daemon(:daemon)? .*\/manutencao/m);
    expect(r.registro).not.toMatch(/^chmod 0(770|660|700|710) .*\/manutencao/m);
    expect(linhas).toContain(`chown bin:bin ${join(r.m, 'os_photos/foto_1.jpg')}`);
    expect(linhas).toContain(`chmod 0640 ${join(r.m, 'os_photos/foto_1.jpg')}`);
    // as subpastas que faltavam foram criadas
    expect(r.existe).toEqual(
      expect.arrayContaining(['os_photos', 'calibrations', 'cleaning', 'inspections']),
    );
    // o envio em andamento fica com o modo dele; a sobra de 3 horas sumiu
    expect(r.registro).not.toMatch(/^chmod \S+ .*\.envio-recente\.part$/m);
    expect(r.existe).toContain('os_photos/.envio-recente.part');
    expect(r.existe).not.toContain('os_photos/.envio-velho.part');
  });

  it('sem o app novo: storage/ inteira volta ao site (0770/0660), raiz privada incluída', () => {
    const r = rodarBlocoDoStorage(0, prepararStorage);
    expect(r.codigo, r.erro).toBe(0);
    const linhas = r.registro.split('\n');
    expect(linhas).toContain(`chown daemon:daemon ${join(r.raiz, 'storage')}`);
    expect(linhas).toContain(`chmod 0770 ${join(r.raiz, 'storage/uploads')}`);
    expect(linhas).toContain(`chown daemon:daemon ${join(r.m, 'os_photos/foto_1.jpg')}`);
    expect(linhas).toContain(`chmod 0660 ${join(r.m, 'os_photos/foto_1.jpg')}`);
    expect(r.registro).not.toMatch(/^chown bin/m);
    expect(r.registro).not.toMatch(/^chmod 0710 /m);
  });
});

describe('achados da 1ª verificação do piloto no deploy', () => {
  it('pdf-01: dentro do cgroup, o OOM escolhe o renderizador, não o Node; e a morte de um renderizador não para a unit', () => {
    const unit = ler('systemd/unificar-webapp.service');
    const adj = Number(/^OOMScoreAdjust=(-?\d+)$/m.exec(unit)?.[1]);
    // o Chromium sobe os renderizadores para 300 ou mais
    expect(adj).toBeLessThan(300);
    expect(adj).toBeGreaterThan(0); // e, numa falta da máquina, ainda antes do MariaDB e do PHP (0)
    expect(unit).toMatch(/^OOMPolicy=continue$/m);
  });

  it('pdf-07: o publicar confere o gerador de PDF e o Nginx não expõe a conferência', () => {
    expect(ler('publicar.sh')).toContain(
      'webapp_conferir_pdf "http://127.0.0.1:$WEBAPP_PORTA/app/api/healthz/pdf"',
    );
    expect(ler('lib/webapp.sh')).toMatch(/^webapp_conferir_pdf\(\) \{/m);
    expect(ler('nginx/unificar-app.conf')).toMatch(/location = \/app\/api\/healthz\/pdf \{\s*return 404;/);
    expect(ler('smoke-test.sh')).toContain('--app-porta');
  });

  it('pdf-08: mapas de código gerados "hidden", fora da versão publicada e negados no Nginx', () => {
    const vite = readFileSync(new URL('../../../web/vite.config.ts', import.meta.url), 'utf8');
    expect(vite).toMatch(/sourcemap: 'hidden'/);
    expect(ler('lib/webapp.sh')).toContain('find "$trab/web" -type f -name \'*.map\' -delete');
    // seg-12: com ou sem barra depois, sem caixa
    expect(ler('nginx/unificar-app.conf')).toMatch(/location ~\* \\\.map\(\/\|\$\) \{\s*return 404;/);
  });
});

describe('achados da 2ª verificação do piloto no deploy', () => {
  /** Servidor local que responde, a cada pedido, o próximo corpo da lista. */
  async function servidorDeRespostas(corpos: string[]) {
    const pedidos: string[] = [];
    const srv = createServer((req, res) => {
      pedidos.push(req.url ?? '');
      const corpo = corpos[Math.min(pedidos.length - 1, corpos.length - 1)]!;
      res.writeHead(corpo.includes('"ok":true') ? 200 : 503, { 'content-type': 'application/json' });
      res.end(corpo);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    return {
      url: `http://127.0.0.1:${(srv.address() as AddressInfo).port}/app/api/healthz/pdf`,
      pedidos,
      srv,
    };
  }

  const conferir = (url: string) =>
    new Promise<number>((resolver) => {
      const p = spawn(
        'bash',
        [
          '-c',
          `source "$1"; webapp_conferir_pdf "$2" 3`,
          'bash',
          fileURLToPath(new URL('lib/webapp.sh', VPS)),
          url,
        ],
        {
          stdio: 'ignore',
        },
      );
      p.on('exit', (c) => resolver(c ?? 1));
    });

  it('seg-08: uma queda provocada não deixa a unit em "failed" (sem teto de partidas, espera crescente)', () => {
    const unit = ler('systemd/unificar-webapp.service');
    expect(unit).toMatch(/^StartLimitIntervalSec=0$/m);
    expect(unit).not.toMatch(/^StartLimitBurst=/m);
    expect(unit).toMatch(/^Restart=on-failure$/m);
    expect(unit).toMatch(/^RestartMaxDelaySec=\d+$/m);
  });

  it('pdf2-04: em produção, credenciais e vínculo pela visão que não enxerga administradores', () => {
    expect(lerAmbiente(ler('webapp/webapp.env.modelo')).DB_CONTAS_PELA_VISAO).toBe('1');
    expect(ler('mariadb/webapp-visoes.sql')).toMatch(
      /VIEW `unificar_webapp_contas`[\s\S]*WHERE is_admin = 0[\s\S]*CHECK OPTION/,
    );
    expect(ler('mariadb/webapp-privilegios.txt')).toMatch(/^users\s+\S*UPDATE\(last_login_at\)\s+drizzle$/m);
  });

  it('carga_deploy2-02: o pedido de redefinição só pela visão que não aceita administrador nem validade longa', () => {
    expect(ler('mariadb/webapp-visoes.sql')).toMatch(
      /VIEW `unificar_webapp_redefinicoes`[\s\S]*FROM password_resets[\s\S]*user_id IN \(SELECT id FROM users WHERE is_admin = 0\)[\s\S]*expires_at <= created_at \+ INTERVAL 30 MINUTE[\s\S]*CHECK OPTION/,
    );
    const lista = ler('mariadb/webapp-privilegios.txt');
    expect(lista).toMatch(/^password_resets\s+SELECT\([a-z_,]+\),UPDATE\(used_at\),DELETE\s+drizzle$/m);
    expect(lista).toMatch(
      /^unificar_webapp_redefinicoes\s+INSERT\(user_id,token_hash,expires_at\)\s+visao$/m,
    );
  });

  it('pdf2-01: o modelo do webapp.env leva o teto de elementos do PDF', () => {
    const env = lerAmbiente(ler('webapp/webapp.env.modelo'));
    expect(Number(env.PDF_ELEMENTOS_MAX)).toBeGreaterThan(0);
    expect(ler('webapp/webapp.env.modelo')).not.toMatch(/≈ 600 páginas\)/);
  });

  it('pdf2-05: "pdf_ocupado" na conferência do gerador é tentar de novo, não versão quebrada', async () => {
    const s = await servidorDeRespostas([
      '{"ok":false,"erro":"pdf_ocupado"}',
      '{"ok":true,"paginas":1,"ms":9}',
    ]);
    try {
      expect(await conferir(s.url)).toBe(0);
      expect(s.pedidos).toHaveLength(2);
    } finally {
      s.srv.close();
    }
    // gerador quebrado de verdade: reprova na primeira resposta, sem esperar
    const q = await servidorDeRespostas(['{"ok":false,"erro":"pdf_indisponivel"}']);
    try {
      expect(await conferir(q.url)).toBe(1);
      expect(q.pedidos).toHaveLength(1);
    } finally {
      q.srv.close();
    }
  }, 30_000);
});

describe('carga-05: o ensaio confere a leitura do deploy antes de mexer em qualquer coisa', () => {
  /** Corpo da função NOME() do ensaio-local.sh (até a chave que fecha na coluna 0). */
  const corpoDe = (nome: string) => {
    const ensaio = ler('ensaio/ensaio-local.sh');
    const inicio = ensaio.indexOf(`\n${nome}() {\n`);
    expect(inicio, nome).toBeGreaterThan(0);
    return ensaio.slice(inicio, ensaio.indexOf('\n}\n', inicio));
  };

  it('webapp() e publicar() chamam conferir_leitura antes do primeiro passo que cria ou instala', () => {
    const webapp = corpoDe('webapp');
    const conferir = webapp.indexOf(
      'conferir_leitura "$USUARIO_DEPLOY" "$VPS/lib/comum.sh" "$VPS/lib/webapp.sh"',
    );
    expect(conferir).toBeGreaterThan(0);
    for (const passo of [
      'useradd',
      'instalar_node',
      'mariadb <<SQL',
      'renderizar',
      'webapp_grupo_documentos',
      'webapp_construir',
    ]) {
      expect(webapp.indexOf(passo), passo).toBeGreaterThan(conferir);
    }
    const publicar = corpoDe('publicar');
    const conferirPublicar = publicar.indexOf(
      'conferir_leitura "$USUARIO_DEPLOY" "$VPS/publicar.sh" "$VPS/lib/webapp.sh" "$VPS/publicar.filtro"',
    );
    expect(conferirPublicar).toBeGreaterThan(0);
    expect(publicar.indexOf('rm -rf')).toBeGreaterThan(conferirPublicar);
  });

  // runuser só roda como root (é como o ensaio roda).
  it.skipIf(process.getuid?.() !== 0)(
    'conferir_leitura recusa, dizendo a pasta, o arquivo que o usuário não alcança',
    () => {
      // A pasta-mãe tem de ser atravessável por "nobody": com TMPDIR dentro de
      // uma pasta 0700 (o rascunho do contêiner), a recusa citaria essa pasta
      // e não a do repositório — e o caso "aberta" nunca passaria. Nesse caso,
      // o /tmp do sistema (1777).
      const atravessavel = (pasta: string): boolean => {
        for (let p = pasta; ; p = dirname(p)) {
          if ((statSync(p).mode & 0o001) === 0) return false;
          if (dirname(p) === p) return true;
        }
      };
      const mae = atravessavel(tmpdir()) ? tmpdir() : '/tmp';
      const base = mkdtempSync(join(mae, 'unificar-leitura-'));
      try {
        chmodSync(base, 0o755);
        const lib = join(base, 'repo', 'deploy', 'vps', 'lib');
        mkdirSync(lib, { recursive: true });
        writeFileSync(join(lib, 'comum.sh'), '# vazio\n');
        chmodSync(join(lib, 'comum.sh'), 0o644);
        const conferir = (...arquivos: string[]) =>
          spawnSync(
            'bash',
            [
              '-c',
              'source "$1"; shift; conferir_leitura nobody "$@"',
              'bash',
              fileURLToPath(new URL('lib/comum.sh', VPS)),
              ...arquivos,
            ],
            { encoding: 'utf8' },
          );
        // A pasta do repositório fechada (como um clone em ~pessoa com 0750, ou uma pasta temporária 0700).
        chmodSync(join(base, 'repo'), 0o700);
        const fechada = conferir(join(lib, 'comum.sh'));
        expect(fechada.status).toBe(1);
        expect(fechada.stderr).toContain(`não atravessa ${join(base, 'repo')} (root:root 700)`);
        // Aberta: passa, e um arquivo que não existe é recusado pelo nome.
        chmodSync(join(base, 'repo'), 0o755);
        expect(conferir(join(lib, 'comum.sh')).status).toBe(0);
        const faltando = conferir(join(lib, 'comum.sh'), join(lib, 'webapp.sh'));
        expect(faltando.status).toBe(1);
        expect(faltando.stderr).toContain(`não lê ${join(lib, 'webapp.sh')} (não existe)`);
      } finally {
        rmSync(base, { recursive: true, force: true });
      }
    },
  );
});

describe('Conta e Administração no servidor (etapa 3, porte-administracao.md "Estado na publicação")', () => {
  const modelo = ler('webapp/webapp.env.modelo');
  const env = lerAmbiente(modelo);
  const libs = [fileURLToPath(new URL('lib/comum.sh', VPS)), fileURLToPath(new URL('lib/webapp.sh', VPS))];
  /** Uma função do lib/webapp.sh (ou do comum.sh) com argumentos, como os scripts a chamam. */
  const lib = (codigo: string, args: string[] = [], ambiente: Record<string, string> = {}) =>
    spawnSync('bash', ['-c', `source "$1"; source "$2"; shift 2; ${codigo}`, 'bash', ...libs, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...ambiente },
    });
  /** O printf de um script, com valores de exemplo no lugar de cada %s/%d. */
  const preencher = (formato: string, valores: string[]) => {
    let i = 0;
    return formato.replace(/%[sd]/g, () => valores[i++]!);
  };

  it('o modelo mapeia o config.php do PHP (o cron_secret sai) e leva o que a etapa lê', () => {
    for (const chave of [
      'app.name',
      'app.key',
      'db.host',
      'moodle.',
      'mail.',
      'security.session_lifetime',
      'paths.storage',
    ])
      expect(modelo, chave).toContain(chave);
    expect(modelo).toMatch(/cron_secret\s+SAI:/);
    expect(Object.keys(env).filter((k) => k.includes('CRON'))).toEqual([]);
    expect(env.MIGRACOES_DIR).toBe('@@WEBAPP_ATUAL@@/sql/migrations');
    expect(env.BACKUP_ESTADO).toBe('@@BACKUP_ESTADO@@');
    expect(env.SMOKE_ESTADO).toBe('@@SMOKE_ESTADO@@');
    expect(ler('provisionar.sh')).toContain('BACKUP_ESTADO="$BACKUP_ESTADO" SMOKE_ESTADO="$SMOKE_ESTADO"');
    // o ensaio preenche os mesmos marcadores (um marcador sem valor derruba o renderizar)
    const ensaio = ler('ensaio/ensaio-local.sh');
    for (const m of [
      'BACKUP_ESTADO="$EB/backup-comprovante/estado.json"',
      'SMOKE_ESTADO="$EB/smoke/ultimo.json"',
      'APP_KEY=""',
    ])
      expect(ensaio, m).toContain(m);
  });

  it('escrever_estado_backup: as três partes passam no contrato da tela (EstadoBackup), sem apagar as outras; troca de nome, 0644', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'adm3-estado-'));
    try {
      const arq = join(pasta, 'estado.json');
      const escrever = (parte: string, json: string) =>
        lib('escrever_estado_backup "$1" "$2" "$3"', [arq, parte, json]);
      // os printf de verdade do backup.sh, do --conferir e do restaurar-ensaio.sh
      const backup = /escrever_estado_backup "\$ESTADO" backup "\$\(printf '([^']+)'/.exec(ler('backup.sh'));
      const ensaio = /escrever_estado_backup "\$ESTADO" ensaio "\$\(printf '([^']+)'/.exec(
        ler('restaurar-ensaio.sh'),
      );
      const conferencia = ler('backup.sh').includes(
        `escrever_estado_backup "$ESTADO" conferencia "{\\"fim\\":\\"$(TZ=America/Sao_Paulo date '+%F %T')\\",\\"ok\\":true}"`,
      );
      expect(backup && ensaio && conferencia, 'os três printf').toBeTruthy();
      expect(
        escrever('backup', preencher(backup![1]!, ['2026-12-22 02:58:01', 'a1b2c3d4', '123', '4', '5']))
          .status,
      ).toBe(0);
      expect(escrever('conferencia', '{"fim":"2026-12-22 03:10:00","ok":true}').status).toBe(0);
      expect(escrever('ensaio', preencher(ensaio![1]!, ['2026-12-22 04:00:00', 'true', '42'])).status).toBe(
        0,
      );
      const estado = Administracao.EstadoBackup.parse(JSON.parse(readFileSync(arq, 'utf8')));
      expect(estado).toEqual({
        backup: {
          fim: '2026-12-22 02:58:01',
          snapshot: 'a1b2c3d4',
          bytesBanco: 123,
          arquivos: 4,
          bytesAdicionados: 5,
        },
        conferencia: { fim: '2026-12-22 03:10:00', ok: true },
        ensaio: { fim: '2026-12-22 04:00:00', ok: true, segundos: 42 },
      });
      expect(statSync(arq).mode & 0o777).toBe(0o644);
      // a parte gravada de novo troca só ela
      escrever('conferencia', '{"fim":"2026-12-23 03:10:00","ok":false}');
      const depois = JSON.parse(readFileSync(arq, 'utf8')) as Record<string, unknown>;
      expect(depois.conferencia).toEqual({ fim: '2026-12-23 03:10:00', ok: false });
      expect(depois.backup).toEqual(estado.backup);
      // parte desconhecida ou JSON ruim: só o aviso; nada muda, quem chamou segue (saída 0)
      const antes = readFileSync(arq, 'utf8');
      expect(escrever('outra', '{}').status).toBe(0);
      expect(escrever('ensaio', 'não é json').status).toBe(0);
      expect(readFileSync(arq, 'utf8')).toBe(antes);
      expect(readdirSync(pasta)).toEqual(['estado.json']);
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it('o resultado do smoke-test --raiz é o que o checkup lê ("fim" e "ok"), e só com --raiz como root', () => {
    const smoke = ler('smoke-test.sh');
    const formato = /printf '(\{"fim":"%s","ok":%s,[^']*\})\\n'/.exec(smoke);
    expect(formato).not.toBeNull();
    const exemplo = JSON.parse(preencher(formato![1]!, ['2026-12-22 05:00:00', 'true', '0', '57'])) as Record<
      string,
      unknown
    >;
    expect(exemplo).toMatchObject({ fim: '2026-12-22 05:00:00', ok: true });
    expect(smoke).toMatch(/\[\[ -n \$RAIZ && \$\(id -u\) -eq 0 \]\] \|\| return 0/);
    expect(smoke).toContain('destino=${destino:-/var/lib/unificar/smoke/ultimo.json}');
    expect(ler('provisionar.sh')).toContain(
      'SMOKE_ESTADO=${SMOKE_ESTADO:-/var/lib/unificar/smoke/ultimo.json}',
    );
  });

  it('nenhuma unit nova do Node grava fora dos uploads; só a conferência do backup ganha a pasta do estado', () => {
    expect(ler('systemd/unificar-webapp.service')).toMatch(/^@@WEBAPP_ESCRITA@@$/m);
    expect(ler('lib/webapp.sh')).toMatch(/printf 'ReadWritePaths=%s -%s\/uploads\\n' "\$up" "\$\{st%\/\}"/);
    expect(ler('systemd/unificar-restic-check.service')).toMatch(
      /^ReadWritePaths=.*-@@BACKUP_COMPROVANTE_DIR@@/m,
    );
  });

  it('a visão de configurações segue a trava MAIL_LOCK (webapp_visoes_sql): com ela, sem as chaves do SMTP', () => {
    const visoes = fileURLToPath(new URL('mariadb/webapp-visoes.sql', VPS));
    const com = lib('webapp_visoes_sql "$1" 1', [visoes]);
    const sem = lib('webapp_visoes_sql "$1" 0', [visoes]);
    expect([com.status, sem.status]).toEqual([0, 0]);
    expect(com.stdout).not.toContain("'mail.host'");
    expect(com.stdout).toContain("'mail.layout.%'");
    expect(sem.stdout).toContain("'mail.host'");
    expect(lib('webapp_visoes_sql "$1" 2', [visoes]).status).not.toBe(0);
  });

  it('os comandos do operador recusam versão sem o comando e arquivo de senha aberto, antes de rodar qualquer coisa', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'adm3-operador-'));
    try {
      const atual = join(pasta, 'atual');
      mkdirSync(join(atual, 'api', 'dist'), { recursive: true });
      const webappEnv = join(pasta, 'webapp.env');
      const contasEnv = join(pasta, 'contas.env');
      writeFileSync(webappEnv, 'DB_NAME=unificar_x\n');
      writeFileSync(contasEnv, 'CONTAS_DB_USER=x\n');
      const ambiente = { NODE_DIR: pasta, WEBAPP_ATUAL: atual, WEBAPP_ENV: webappEnv, USUARIO_CLI: 'nobody' };
      const rodar = () => lib('webapp_comando_operador contas "$1" -- listar-admins', [contasEnv], ambiente);
      const semJs = rodar();
      expect(semJs.status).not.toBe(0);
      expect(semJs.stderr).toContain('não tem dist/contas.js');
      writeFileSync(join(atual, 'api', 'dist', 'contas.js'), '');
      chmodSync(webappEnv, 0o644);
      const aberto = rodar();
      expect(aberto.status).not.toBe(0);
      expect(aberto.stderr).toContain('precisa ser do root com modo 600');
      expect(lib('webapp_comando_operador outro "$1"', [contasEnv], ambiente).stderr).toContain(
        'comando do operador desconhecido',
      );
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
    // os dois atalhos instalados chamam o comando certo com o arquivo certo
    expect(ler('migrar.sh')).toMatch(
      /webapp_comando_operador migracoes "\$\{MIGRACOES_ENV:-\/etc\/unificar\/migracoes\.env\}" -- "\$@"$/m,
    );
    expect(ler('contas.sh')).toMatch(
      /webapp_comando_operador contas "\$\{CONTAS_ENV:-\/etc\/unificar\/contas\.env\}" -- "\$@"$/m,
    );
  });

  it.skipIf(process.getuid?.() !== 0)(
    'os comandos do operador rodam o Node sem privilégio, com o ambiente limpo e as senhas só no ambiente',
    () => {
      const pasta = mkdtempSync(join(tmpdir(), 'adm3-operador-'));
      try {
        chmodSync(pasta, 0o755);
        const atual = join(pasta, 'atual');
        mkdirSync(join(atual, 'api', 'dist'), { recursive: true });
        mkdirSync(join(pasta, 'bin'));
        // O "node" de mentira: quem roda, onde, os argumentos e o ambiente recebido.
        writeFileSync(
          join(pasta, 'bin', 'node'),
          '#!/bin/sh\necho "uid=$(id -u)"\necho "pwd=$(pwd)"\nfor a in "$@"; do echo "arg=$a"; done\nenv\n',
          { mode: 0o755 },
        );
        const js = join(atual, 'api', 'dist', 'contas.js');
        writeFileSync(js, '');
        const webappEnv = join(pasta, 'webapp.env');
        const contasEnv = join(pasta, 'contas.env');
        writeFileSync(
          webappEnv,
          'DB_NAME=unificar_x\nREDIS_URL="redis://:senha-redis@127.0.0.1:6379"\nSESSION_SECRET=fica-de-fora\n',
          { mode: 0o600 },
        );
        writeFileSync(contasEnv, 'CONTAS_DB_USER=unificar_contas\nCONTAS_DB_PASSWORD=senha-contas\n', {
          mode: 0o600,
        });
        // Um usuário de sistema com grupo do mesmo nome, como o unificar-cli
        // (useradd --user-group) — o setpriv pede os dois.
        const usuario = 'daemon';
        const uid = spawnSync('id', ['-u', usuario], { encoding: 'utf8' }).stdout.trim();
        const r = lib('webapp_comando_operador contas "$1" -- senha admin', [contasEnv], {
          NODE_DIR: pasta,
          WEBAPP_ATUAL: atual,
          WEBAPP_ENV: webappEnv,
          USUARIO_CLI: usuario,
          SEGREDO_DO_ROOT: 'nao-passa',
        });
        expect(r.stderr).toBe('');
        expect(r.status).toBe(0);
        const linhas = r.stdout.trim().split('\n');
        expect(linhas.slice(0, 5)).toEqual([`uid=${uid}`, 'pwd=/', `arg=${js}`, 'arg=senha', 'arg=admin']);
        expect(linhas).toEqual(
          expect.arrayContaining([
            'DB_NAME=unificar_x',
            'REDIS_URL=redis://:senha-redis@127.0.0.1:6379',
            'CONTAS_DB_USER=unificar_contas',
            'CONTAS_DB_PASSWORD=senha-contas',
            'PATH=/usr/bin:/bin',
            'HOME=/nonexistent',
          ]),
        );
        // Nada do ambiente do root nem do resto do webapp.env.
        expect(r.stdout).not.toMatch(/SEGREDO_DO_ROOT|SESSION_SECRET|NODE_DIR|WEBAPP_ENV|USUARIO_CLI/);
      } finally {
        rmSync(pasta, { recursive: true, force: true });
      }
      // As senhas chegam por "export" (embutido do bash), nunca como argumento
      // do setpriv/env, que o ps de qualquer usuário mostraria.
      const funcao = /webapp_comando_operador\(\) \{[\s\S]*?\n\}/.exec(ler('lib/webapp.sh'))![0];
      expect(funcao).toContain('export "${vars[@]}"');
      expect(funcao).not.toMatch(/env -i/);
      const chamada = /exec setpriv[^\n]*\\\n[^\n]*/.exec(funcao)![0];
      expect(chamada).not.toContain('vars');
    },
  );

  it('o instalador só roda com --instalar, num banco vazio, e marca as migrações como o --marcar-todas', () => {
    const prov = ler('provisionar.sh');
    expect(prov).toMatch(/etapa_instalar\(\) \{\n\s+\[\[ \$INSTALAR -eq 1 \]\] \|\| return 0/);
    const inst = /instalar_banco_novo\(\) \{[\s\S]*?\n\}/.exec(ler('lib/webapp.sh'))![0];
    expect(inst).toContain('a instalação nova só roda em banco vazio');
    expect(inst).toContain(`'instalação'`);
    expect(inst).toContain('ON DUPLICATE KEY UPDATE applied_at = applied_at');
    expect(inst).toContain("UPDATE users SET password_hash = '', force_password_change = 1");
    // a mesma nota que o comando de migrações grava no --marcar-todas
    expect(Administracao.NOTA_INSTALACAO).toBe('instalação');
  });
});

// parte (c) do RH: início (docs/porte-rh-parte-c.md §3.8 e §16)
describe('Nginx × parte (c) do RH: canal sem log, tetos de corpo com o 413 do Node, service worker', () => {
  const conf = ler('nginx/unificar-app.conf');
  const bloco = (inicio: string) => {
    const i = conf.indexOf(inicio);
    expect(i, inicio).toBeGreaterThan(-1);
    let nivel = 0;
    for (let j = conf.indexOf('{', i); j < conf.length; j++) {
      if (conf[j] === '{') nivel++;
      else if (conf[j] === '}' && --nivel === 0) return conf.slice(i, j + 1);
    }
    throw new Error(`bloco sem fim: ${inicio}`);
  };
  const megas = (b: string) => Number(/client_max_body_size (\d+)m;/.exec(b)?.[1]) * 1024 * 1024;

  it('abertura sem rastro: 6 MB (TETO_PEDIDO_ABERTURA), 413 em JSON sem access log nem error log', async () => {
    const { TETO_PEDIDO_ABERTURA, MENSAGEM_ABERTURA_GRANDE, CABECALHO_ORIGEM_CANAL } =
      await import('../../src/modulos/rh/rotasCanalSemRastro');
    const ab = bloco('location = /app/api/sem-rastro/rh/denuncias {');
    expect(megas(ab)).toBe(TETO_PEDIDO_ABERTURA);
    expect(ab).toMatch(/error_page 413 = @unificar_canal_grande;/);
    expect(ab).not.toMatch(/proxy_set_header/); // herda os cabeçalhos limpos do bloco
    // revisão 1 (seg1-07): teto de aberturas por endereço, zona só em memória
    // (no unificar.conf, nível http), recusa 429 em JSON sem log
    expect(ab).toMatch(/limit_req zone=unificar_canal_abertura burst=\d+ nodelay;/);
    expect(ab).toMatch(/limit_req_status 429;/);
    expect(ab).toMatch(/error_page 429 = @unificar_canal_muitos;/);
    expect(ler('nginx/unificar.conf')).toMatch(
      /^limit_req_zone \$binary_remote_addr zone=unificar_canal_abertura:\d+m rate=\d+r\/m;$/m,
    );
    const muitos = bloco('location @unificar_canal_muitos {');
    expect(muitos).toMatch(/access_log off;/);
    expect(muitos).toMatch(/error_log \/dev\/null;/);
    expect(JSON.parse(/return 429 '([^']+)'/.exec(muitos)![1]!).erro).toBe('muitos');
    const grande = bloco('location @unificar_canal_grande {');
    expect(grande).toMatch(/access_log off;/);
    expect(grande).toMatch(/error_log \/dev\/null;/);
    expect(JSON.parse(/return 413 '([^']+)'/.exec(grande)![1]!)).toEqual({
      erro: 'grande',
      mensagem: MENSAGEM_ABERTURA_GRANDE,
    });
    for (const r of ['consulta', 'resposta']) {
      const b = bloco(`location = /app/api/sem-rastro/rh/denuncias/${r} {`);
      expect(b.toLowerCase()).toContain(`proxy_set_header ${CABECALHO_ORIGEM_CANAL} $remote_addr;`);
      for (const h of ['X-Forwarded-For', 'Cookie', 'Referer', 'User-Agent', 'X-Real-IP', 'Forwarded'])
        expect(b, `${r} limpa ${h}`).toContain(`proxy_set_header ${h} "";`);
    }
  });

  it('bilhete e telas do canal: fora do access log e do error log, telas sem cookie, Referer, navegador ou endereço', () => {
    const bi = bloco('location = /app/api/rh/denuncias/bilhete {');
    expect(bi).toMatch(/access_log off;/);
    expect(bi).toMatch(/error_log \/dev\/null;/);
    expect(bi).not.toMatch(/error_page/);
    const telas = bloco('location ^~ /app/canal/ {');
    expect(telas).toMatch(/access_log off;/);
    expect(telas).toMatch(/error_log \/dev\/null;/);
    for (const h of ['Cookie', 'Referer', 'User-Agent', 'X-Forwarded-For'])
      expect(telas).toContain(`proxy_set_header ${h} "";`);
    expect(telas).not.toMatch(/\$remote_addr/);
    // os dois ficam fora do "^~ /app/" (que tem access log): no nível do servidor
    const app = bloco('location ^~ /app/ {');
    expect(app).not.toContain('/app/canal/');
    expect(app).not.toContain('denuncias/bilhete');
  });

  it('comunicado (14 MB) e candidatura pública (10 MB): os tetos e o 413 em JSON do Node', async () => {
    const { TETO_PEDIDO_COMUNICADO } = await import('../../src/modulos/rh/rotasComunicados');
    const { TETO_PEDIDO_RH } = await import('../../src/modulos/rh/arquivos');
    const com = bloco('location ~ ^/app/api/rh/comunicados(/[0-9]+)?$ {');
    expect(megas(com)).toBe(TETO_PEDIDO_COMUNICADO);
    const cand = bloco('location = /app/api/publico/rh/candidaturas {');
    expect(megas(cand)).toBe(TETO_PEDIDO_RH); // PERFIL_RH.tetos.pedido
    expect(megas(bloco('location /app/api/publico/rh/ {'))).toBe(1024 * 1024);
    const msg = 'O envio passou do tamanho máximo. Escolha arquivos menores.';
    for (const n of ['@unificar_rh_comunicado_grande', '@unificar_rh_candidatura_grande'])
      expect(JSON.parse(/return 413 '([^']+)'/.exec(bloco(`location ${n} {`))![1]!)).toEqual({
        erro: 'validacao',
        mensagem: msg,
        erros: [msg],
      });
    // o teto por IP da candidatura usa o X-Forwarded-For do bloco /app/ (herdado)
    expect(bloco('location /app/api/publico/rh/ {')).not.toMatch(/proxy_set_header/);
  });

  it('nenhum CDN nem host novo: a CSP continua só no Node', () => {
    expect(conf).not.toMatch(/Content-Security-Policy/i);
    expect(conf).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/);
  });

  it('service worker: a API inteira (com o sem rastro) é só rede, e o shell de reserva não cobre a API', () => {
    const vite = readFileSync(new URL('../../../web/vite.config.ts', import.meta.url), 'utf8');
    expect(vite).toContain('urlPattern: new RegExp(`^https?://[^/]+${escapar(basePath)}/api/`)');
    expect(vite).toMatch(/handler:\s*'NetworkOnly'/);
    expect(vite).not.toMatch(/CacheFirst|StaleWhileRevalidate|NetworkFirst/);
    expect(vite).toMatch(/navigateFallbackDenylist/);
    const sw = new URL('../../../web/dist/sw.js', import.meta.url);
    if (existsSync(sw)) {
      const conteudo = readFileSync(sw, 'utf8');
      // o precache só tem os arquivos do build; nenhuma resposta da API nem do canal
      expect(conteudo).not.toMatch(/sem-rastro|denuncias\/consulta|\/canal\//);
    }
  });

  it('o backup deixa de fora a área de espera dos anexos do canal (revisão 1, seg1-04)', () => {
    const canal = readFileSync(new URL('../../src/modulos/rh/canal.ts', import.meta.url), 'utf8');
    expect(canal).toContain("export const PASTA_ESPERA_DO_CANAL = '.espera';");
    expect(ler('backup.sh')).toContain(`--exclude "$RAIZ/storage/uploads/rh/${SUBPASTA_DENUNCIAS}/.espera"`);
  });

  it('o unificar-restaurar não precisa apagar bilhete do canal: o bilhete não mora no Redis (revisão 1, seg1-01)', () => {
    const canal = readFileSync(new URL('../../src/modulos/rh/canal.ts', import.meta.url), 'utf8');
    expect(canal).toContain("const PREFIXO = 'rh:canal:';");
    // o bilhete é assinado com uma chave da memória do processo: a restauração
    // reinicia o Node (chave nova) e nenhum bilhete de antes vale depois
    expect(canal).toContain('const CHAVE_DOS_BILHETES = randomBytes(32);');
    expect(canal).not.toMatch(/PREFIXO\}bilhete:/);
    const parar = /^parar\(\) \{[\s\S]*?^\}/m.exec(ler('restaurar.sh'))?.[0] ?? '';
    expect(parar).toContain('unificar-webapp.service');
    expect(parar).toContain('systemctl stop "$u"');
    const lista = /^REDIS_RESTAURACAO=\((.*)\)$/m.exec(ler('restaurar.sh'))?.[1] ?? '';
    // a única chave do canal (as falhas) expira sozinha e não abre nada
    expect(lista).not.toMatch(/rh:canal:/);
  });
});

describe('parte (c) do RH, revisão 2: Redis sem OBJECT/MONITOR, comissão fora do log, mensagens com id sorteado', () => {
  const conf = ler('nginx/unificar-app.conf');
  const bloco = (inicio: string) => {
    const i = conf.indexOf(inicio);
    expect(i, inicio).toBeGreaterThan(-1);
    let nivel = 0;
    for (let j = conf.indexOf('{', i); j < conf.length; j++) {
      if (conf[j] === '{') nivel++;
      else if (conf[j] === '}' && --nivel === 0) return conf.slice(i, j + 1);
    }
    throw new Error(`bloco sem fim: ${inicio}`);
  };

  it('seg2-01: o Redis do app não tem OBJECT nem MONITOR (o IDLETIME de uma chave não data um envio)', () => {
    const redis = ler('redis/unificar.conf');
    expect(redis).toMatch(/^rename-command OBJECT ""$/m);
    expect(redis).toMatch(/^rename-command MONITOR ""$/m);
    // e o ensaio confere que os dois respondem "unknown command"
    const ensaio = ler('ensaio/ensaio-local.sh');
    expect(ensaio).toContain('object idletime x');
    expect(ensaio).toContain('monitor');
    // o canal não grava nada no Redis no envio: só o contador de falhas mora lá
    const canal = readFileSync(new URL('../../src/modulos/rh/canal.ts', import.meta.url), 'utf8');
    expect(canal).not.toMatch(/PREFIXO\}(gastos|sal):/);
    expect(canal).toMatch(/PREFIXO\}falhas:/);
  });

  it('seg2-02: a API da comissão (/app/api/rh/denuncias*) fica fora do access log e do error log, e o 502/504 também', () => {
    const rh = bloco('location /app/api/rh/ {');
    const comissao = bloco('location /app/api/rh/denuncias {');
    expect(rh).toContain(comissao);
    expect(comissao).toMatch(/access_log off;/);
    expect(comissao).toMatch(/error_log \/dev\/null;/);
    expect(comissao).toMatch(/error_page 502 504 = @unificar_comissao_fora;/);
    const fora = bloco('location @unificar_comissao_fora {');
    expect(fora).toMatch(/access_log off;/);
    expect(fora).toMatch(/error_log \/dev\/null;/);
    // o bilhete tem o próprio location exato, também sem log
    expect(bloco('location = /app/api/rh/denuncias/bilhete {')).toMatch(/access_log off;/);
  });

  it('seg2-02: o usuário do banco grava o id sorteado da mensagem (e só as colunas do INSERT)', () => {
    const priv = ler('mariadb/webapp-privilegios.txt');
    const linha = priv.split('\n').find((l) => /^rh_complaint_messages\s/.test(l)) ?? '';
    expect(linha).toContain('INSERT(id,complaint_id,author,user_id,body,created_at)');
  });
});
// parte (c) do RH: fim

describe('etapa 11, banco e dados no servidor (webapp/docs/virada.md V1, V6, V9 e V12)', () => {
  const libs = [fileURLToPath(new URL('lib/comum.sh', VPS)), fileURLToPath(new URL('lib/webapp.sh', VPS))];
  const lib = (codigo: string, args: string[] = [], ambiente: Record<string, string> = {}) =>
    spawnSync('bash', ['-c', `source "$1"; source "$2"; shift 2; ${codigo}`, 'bash', ...libs, ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '/usr/bin:/bin', ...ambiente },
    });

  /**
   * Uma pasta com uma lista de privilégios, as visões e um "mariadb" de
   * mentira que responde as duas consultas ao information_schema do
   * webapp_sql_privilegios (as tabelas e as colunas do banco).
   */
  function cenario(linhas: string[], colunas: string[]) {
    const pasta = mkdtempSync(join(tmpdir(), 'v6-priv-'));
    mkdirSync(join(pasta, 'bin'));
    writeFileSync(join(pasta, 'webapp-privilegios.txt'), `${linhas.join('\n')}\n`);
    writeFileSync(join(pasta, 'webapp-visoes.sql'), '-- nenhuma visão neste cenário\n');
    const tabelas = [...new Set(colunas.map((c) => c.split('.')[0]))];
    writeFileSync(
      join(pasta, 'bin', 'mariadb'),
      `#!/bin/sh\ncase "$*" in\n  *CONCAT*) printf '%s\\n' ${colunas.map((c) => `'${c}'`).join(' ')} ;;\n  *) printf '%s\\n' ${tabelas.map((t) => `'${t}'`).join(' ')} ;;\nesac\n`,
      { mode: 0o755 },
    );
    const rodar = (doD = 'auto') =>
      lib(
        'webapp_sql_privilegios "$1" banco_v6 usuario_v6 1 "$2"',
        [join(pasta, 'webapp-privilegios.txt'), doD],
        {
          PATH: `${join(pasta, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
        },
      );
    return { pasta, rodar };
  }
  const LISTA = [
    'rh_schedules              SELECT(id,title),INSERT(title),DELETE drizzle',
    'rh_schedules              SELECT(vacation_id),INSERT(vacation_id) migracao-do-d',
  ];

  it('V6: a origem "migracao-do-d" é pulada com aviso antes das migrações do D e dada depois', () => {
    const antes = cenario(LISTA, ['rh_schedules.id', 'rh_schedules.title']);
    const depois = cenario(LISTA, ['rh_schedules.id', 'rh_schedules.title', 'rh_schedules.vacation_id']);
    try {
      const a = antes.rodar();
      expect(a.status, a.stderr).toBe(0);
      expect(a.stdout).toContain(
        'GRANT SELECT (`id`, `title`), INSERT (`title`), DELETE ON `banco_v6`.`rh_schedules`',
      );
      expect(a.stdout).not.toContain('vacation_id');
      expect(a.stderr).toContain(
        'falta a coluna rh_schedules.vacation_id em banco_v6 (antes das migrações do D)',
      );
      // o passo pós-migração exige: antes delas, é erro
      const exigir = antes.rodar('exigir');
      expect(exigir.status).not.toBe(0);
      expect(exigir.stderr).toContain('a migração do D que a cria não foi aplicada');
      for (const modo of ['auto', 'exigir']) {
        const d = depois.rodar(modo);
        expect(d.status, d.stderr).toBe(0);
        expect(d.stdout).toContain(
          'GRANT SELECT (`vacation_id`), INSERT (`vacation_id`) ON `banco_v6`.`rh_schedules`',
        );
      }
      expect(depois.rodar('outro').stderr).toContain('modo das migrações do D inválido');
    } finally {
      rmSync(antes.pasta, { recursive: true, force: true });
      rmSync(depois.pasta, { recursive: true, force: true });
    }
  });

  it('V6: origem desconhecida continua recusada, e a lista do repositório só usa as origens conhecidas', () => {
    const c = cenario(['rh_schedules SELECT(id) inventada'], ['rh_schedules.id']);
    try {
      const r = c.rodar();
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain('origem inválida para rh_schedules: inventada');
    } finally {
      rmSync(c.pasta, { recursive: true, force: true });
    }
    const origens = new Set(
      ler('mariadb/webapp-privilegios.txt')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l !== '' && !l.startsWith('#'))
        .map((l) => l.split(/\s+/)[2]),
    );
    for (const o of origens) expect(['drizzle', 'migracao-do-d', 'sql-opcional', 'visao']).toContain(o);
    expect(origens).toContain('migracao-do-d');
  });

  it('V6: o provisionar tem o passo pós-migração (--somente privilegios), que exige as linhas do D', () => {
    const p = ler('provisionar.sh');
    expect(p).toMatch(
      /^etapa_privilegios\(\) \{\n {4}\[\[ ",\$SOMENTE," == \*",privilegios,"\* \]\] \|\| return 0$/m,
    );
    expect(p).toMatch(/^ {4}webapp_banco exigir$/m);
    expect(p).toMatch(/webapp privilegios nginx/);
    expect(p).toContain(
      'webapp_sql_privilegios "$AQUI/mariadb/webapp-privilegios.txt" "$DB_NOME" "$DB_USUARIO_WEBAPP" "$trava" "$do_d"',
    );
  });

  it('V1: a restauração conta as migrações do D (node/) contra schema_migrations', () => {
    const pasta = mkdtempSync(join(tmpdir(), 'v1-restaura-'));
    try {
      mkdirSync(join(pasta, 'migracoes', 'node'), { recursive: true });
      mkdirSync(join(pasta, 'bin'));
      writeFileSync(join(pasta, 'migracoes', '001_a.sql'), '');
      writeFileSync(join(pasta, 'migracoes', 'node', '001_d.sql'), '');
      writeFileSync(join(pasta, 'bin', 'mariadb'), "#!/bin/sh\nprintf '%s\\n' '001_a.sql'\n", {
        mode: 0o755,
      });
      const r = lib('comparar_migracoes banco_v1 "$1"', [join(pasta, 'migracoes')], {
        PATH: `${join(pasta, 'bin')}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      });
      expect(r.status).toBe(0);
      expect(r.stderr).toContain('faltam 1 migração(ões) da versão publicada');
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it('V9/V12: os comandos da virada são do operador, só leitura, e os atalhos chamam o comando certo', () => {
    expect(ler('lib/webapp.sh')).toMatch(
      /case \$comando in migracoes \| contas \| schema-confere \| arquivos-conferir\) ;;/,
    );
    expect(ler('lib/webapp.sh')).toMatch(/for chave in DB_SOCKET .* UPLOADS_DIR STORAGE_DIR; do/);
    expect(ler('schema-confere.sh')).toMatch(/webapp_comando_operador schema-confere "\$MIGRACOES_ENV" --$/m);
    expect(ler('arquivos-conferir.sh')).toMatch(
      /webapp_comando_operador arquivos-conferir "\$MIGRACOES_ENV" --$/m,
    );
    // a conferência de arquivos roda como o dono de uploads/, nunca como root
    expect(ler('arquivos-conferir.sh')).toMatch(/^USUARIO_CLI=\$dono$/m);
    const p = ler('provisionar.sh');
    expect(p).toContain('install -m 0755 "$AQUI/schema-confere.sh" /usr/local/sbin/unificar-schema-confere');
    expect(p).toContain(
      'install -m 0755 "$AQUI/arquivos-conferir.sh" /usr/local/sbin/unificar-arquivos-conferir',
    );
    const build = readFileSync(new URL('../../scripts/build.mjs', import.meta.url), 'utf8');
    expect(build).toContain("['src/schemaConfere.ts', 'dist/schema-confere.js']");
    expect(build).toContain("['src/arquivosConferir.ts', 'dist/arquivos-conferir.js']");
  });

  it.skipIf(process.getuid?.() !== 0)(
    'V9: --estrutura recusa um dump com USE/CREATE DATABASE ou com dados, antes de criar qualquer coisa',
    () => {
      const pasta = mkdtempSync(join(tmpdir(), 'v9-estrutura-'));
      try {
        const rodar = (conteudo: string) => {
          writeFileSync(join(pasta, 'dump.sql'), conteudo);
          return spawnSync(
            'bash',
            [fileURLToPath(new URL('schema-confere.sh', VPS)), '--estrutura', join(pasta, 'dump.sql')],
            {
              encoding: 'utf8',
              env: { PATH: process.env.PATH ?? '/usr/bin:/bin', UNIFICAR_LIB: libs[0]! },
            },
          );
        };
        const comUse = rodar('CREATE TABLE t (id INT);\nUSE `producao`;\n');
        expect(comUse.status).not.toBe(0);
        expect(comUse.stderr).toContain('USE ou CREATE/DROP DATABASE');
        const comDados = rodar('CREATE TABLE t (id INT);\nINSERT INTO t VALUES (1);\n');
        expect(comDados.status).not.toBe(0);
        expect(comDados.stderr).toContain('gere o dump com --no-data');
        expect(
          spawnSync('bash', [fileURLToPath(new URL('schema-confere.sh', VPS)), '--outra'], {
            encoding: 'utf8',
            env: { PATH: process.env.PATH ?? '/usr/bin:/bin', UNIFICAR_LIB: libs[0]! },
          }).stderr,
        ).toContain('uso: unificar-schema-confere');
      } finally {
        rmSync(pasta, { recursive: true, force: true });
      }
    },
  );
});
