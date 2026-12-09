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
 *  - o corpo máximo do Nginx em /app/ é o maior corpo que a API aceita.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { carregarConfig } from '../../src/config';
import { LIMITE_CORPO_GRAVACAO } from '../../src/modulos/intranet/rotas';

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
      PW_BROWSERS: '/opt/unificar/pw-browsers',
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

  it('nenhuma chave do modelo é desconhecida da API (o Zod a descartaria calado)', () => {
    const c = carregarConfig(env) as unknown as Record<string, unknown>;
    // PLAYWRIGHT_BROWSERS_PATH é lida pelo playwright-core, não pela API.
    const desconhecidas = Object.keys(env).filter((k) => !(k in c) && k !== 'PLAYWRIGHT_BROWSERS_PATH');
    expect(desconhecidas).toEqual([]);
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

  it('o corpo máximo em /app/ é o maior que a API aceita (salvar documento)', () => {
    const blocoApp = conf.slice(
      conf.indexOf('location ^~ /app/ {'),
      conf.indexOf('location @unificar_app_fora'),
    );
    expect(/client_max_body_size (\d+)m;/.exec(blocoApp)?.[1]).toBe(
      String(LIMITE_CORPO_GRAVACAO / 1024 / 1024),
    );
  });

  it('o canal sem rastro: sem a barra final, sem access log, error_log em /dev/null, sem X-Forwarded-For', () => {
    const bloco = conf.slice(conf.indexOf('location ^~ /app/api/sem-rastro {'));
    expect(bloco).toMatch(/access_log off;/);
    expect(bloco).toMatch(/error_log \/dev\/null;/);
    expect(bloco).toMatch(/proxy_set_header X-Forwarded-For "";/);
    expect(bloco).not.toMatch(/\$remote_addr/);
    // o limite padrão do Fastify (bodyLimit 1 MiB), que o contexto não muda
    expect(bloco).toMatch(/client_max_body_size 1m;/);
  });

  it('nenhuma CSP no Nginx: a de /app/ é a do Node', () => {
    expect(conf).not.toMatch(/Content-Security-Policy/i);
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
    expect(ler('nginx/unificar-app.conf')).toMatch(/location ~ \\\.map\$ \{\s*return 404;/);
  });
});
