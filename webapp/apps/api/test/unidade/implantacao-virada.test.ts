/**
 * O deploy da virada (etapa 11, webapp/docs/virada.md V13–V23): os modos
 * "instalado sem publicar" e "sem PHP" do deploy/vps, conferidos pelo texto
 * dos modelos e pelas funções do lib/*.sh rodadas de verdade. O ensaio local
 * (deploy/vps/ensaio/ensaio-local.sh virada) prova o conjunto no Nginx, no
 * permissoes.sh e nas units; aqui fica o que reprova cedo, no vitest.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RouteOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { construirApp } from '../../src/servidor';
import { criarDependencias, encerrarDependencias } from '../../src/dependencias';
import { configDeTeste } from '../apoio/ambiente';

const VPS = new URL('../../../../../deploy/vps/', import.meta.url);
const ler = (rel: string) => readFileSync(new URL(rel, VPS), 'utf8');
const libs = [fileURLToPath(new URL('lib/comum.sh', VPS)), fileURLToPath(new URL('lib/webapp.sh', VPS))];
const lib = (codigo: string, args: string[] = []) =>
  spawnSync('bash', ['-c', `source "$1"; source "$2"; shift 2; ${codigo}`, 'bash', ...libs, ...args], {
    encoding: 'utf8',
  });

/** Todas as rotas da API (núcleo e módulos), como o VPS as registra. */
async function rotasDaApi(): Promise<RouteOptions[]> {
  const rotas: RouteOptions[] = [];
  const deps = criarDependencias(configDeTeste());
  // O onRoute do próprio servidor pega o núcleo; os módulos entram por ele também.
  const mods = MODULOS.map((m): (typeof MODULOS)[number] =>
    m.rotas
      ? {
          ...m,
          rotas: async (a, o) => {
            a.addHook('onRoute', (r) => {
              rotas.push(r);
            });
            await m.rotas!(a, o);
          },
        }
      : m,
  );
  const app = await construirApp(deps, { modulos: mods, logger: false });
  try {
    await app.ready();
    // As rotas do núcleo (fora dos módulos): o printRoutes completo.
    for (const linha of app.printRoutes({ commonPrefix: false }).split('\n')) {
      const m = /── (\/app\/api\/[^\s(]+)/.exec(linha);
      if (m) rotas.push({ url: m[1]!, method: 'GET' } as RouteOptions);
    }
  } finally {
    await app.close();
    await encerrarDependencias(deps);
  }
  return rotas;
}

describe('Nginx: cada prefixo da API com o seu client_max_body_size (etapa 11, V18)', () => {
  const conf = ler('nginx/unificar-app.conf');
  /** Os blocos location do Nginx que cuidam de /app/api/<prefixo>..., com o limite de cada um. */
  // O corpo de cada bloco vai até o próximo "location" ou "}" (o limite
  // declarado logo no começo do bloco; os aninhados têm o deles).
  const blocos = [...conf.matchAll(/location (?:= |\^~ |~ \^?)?(\/app\/api\/[^\s{]*) \{/g)].map((m) => {
    const resto = conf.slice(m.index + m[0].length);
    const fim = resto.search(/\n\s*(location |\})/);
    return { caminho: m[1]!.replace(/\\/g, ''), corpo: resto.slice(0, fim < 0 ? undefined : fim) };
  });
  const limite = (t: string) => {
    const m = /client_max_body_size (\d+)([km]);/.exec(t);
    return m ? Number(m[1]) * (m[2] === 'm' ? 1024 * 1024 : 1024) : null;
  };

  it('nenhum prefixo de rota da API herda o corpo de /app/: todos têm bloco próprio com limite', async () => {
    const rotas = await rotasDaApi();
    const prefixos = new Set<string>();
    for (const r of rotas) {
      const partes = r.url.split('/'); // ['', 'app', 'api', seg, sub?...]
      const seg = partes[3];
      if (!seg) continue;
      prefixos.add(seg === 'publico' && partes[4] ? `publico/${partes[4]}` : seg);
    }
    expect(prefixos.size).toBeGreaterThan(15);
    const semBloco: string[] = [];
    for (const p of prefixos) {
      const meu = blocos.filter((b) => b.caminho.startsWith(`/app/api/${p}`));
      if (!meu.some((b) => limite(b.corpo) !== null)) semBloco.push(p);
    }
    expect(semBloco, 'prefixos da API sem client_max_body_size próprio no unificar-app.conf').toEqual([]);
  });

  it('o padrão de /app/api/ é 1 MB e o de /app/ (shell e arquivos) também — nada herda os 72 MB', () => {
    const padrao = /\n {4}location \/app\/api\/ \{([\s\S]*?)\n {4}\}/.exec(conf)?.[1] ?? '';
    expect(limite(padrao)).toBe(1024 * 1024);
    const deFora = conf.slice(conf.indexOf('location ^~ /app/ {'), conf.indexOf('    location /app/api/ {'));
    expect(limite(deFora.replace(/\n {4}location[\s\S]*?\n {4}\}/g, ''))).toBe(1024 * 1024);
  });

  it('as rotas com bodyLimit maior que 1 MB têm bloco com o mesmo teto (ou maior) no Nginx', async () => {
    const rotas = (await rotasDaApi()).filter((r) => (r.bodyLimit ?? 0) > 1024 * 1024);
    expect(rotas.length).toBeGreaterThan(0);
    for (const r of rotas) {
      const url = r.url.replace(/:[a-zA-Z]+/g, '123');
      const casa = blocos
        .filter(
          (b) =>
            (b.caminho.startsWith('/app/api/') && url.startsWith(b.caminho)) ||
            new RegExp(`^${b.caminho}`).test(url),
        )
        .map((b) => limite(b.corpo) ?? 0);
      expect(Math.max(0, ...casa), `${String(r.method)} ${r.url}`).toBeGreaterThanOrEqual(r.bodyLimit!);
    }
  });
});

describe('Nginx dos dois modos (V16) e a página de manutenção (V23)', () => {
  const site = ler('nginx/unificar.conf');
  const entradaPhp = ler('nginx/unificar-entrada-php.conf');
  const entradaNode = ler('nginx/unificar-entrada-node.conf');

  it('o site inclui o trecho dos pontos de entrada e não fala direto com o PHP-FPM', () => {
    expect(site).toMatch(/^ {4}include @@NGINX_ENTRADA@@;$/m);
    expect(site).not.toContain('@@NGINX_PHP@@');
    expect(entradaPhp.match(/include @@NGINX_PHP@@;/g)).toHaveLength(2);
    expect(entradaNode).not.toContain('NGINX_PHP');
    expect(entradaNode).not.toMatch(/fastcgi/);
  });

  it('sem o PHP: "/" → 302 /app/, /index.php ao tradutor do Node, o canal antigo pelo código da variável, sem a query e sem log', () => {
    expect(entradaNode).toMatch(/location = \/ \{[\s\S]*?return 302 \/app\/;/);
    expect(entradaNode).toMatch(
      /location = \/index\.php \{\n {4}proxy_pass http:\/\/127\.0\.0\.1:@@WEBAPP_PORTA@@\/app\/api\/publico\/endereco-antigo\$is_args\$args;/,
    );
    const canal = /location = \/__unificar_canal_denuncia__ \{([\s\S]*?)\n\}/.exec(entradaNode)?.[1] ?? '';
    expect(canal).toMatch(/internal;/);
    expect(canal).toMatch(/access_log off;/);
    expect(canal).toMatch(/error_log \/dev\/null;/);
    // O código vem do ENDERECOS_ANTIGOS_PERMANENTE do webapp.env (V27, V29):
    // 302 até a limpeza de D+1, 301 depois; nenhum 301 escrito à mão.
    expect(canal).toMatch(/return @@CODIGO_ENDERECOS_ANTIGOS@@ \/app\/canal\/acompanhar;/);
    expect(canal).toMatch(/return @@CODIGO_ENDERECOS_ANTIGOS@@ \/app\/canal\/denuncia;/);
    expect(canal).not.toMatch(/\$args;|\$is_args|\$request_uri/);
    expect(entradaNode).not.toMatch(/return 301|permanent/);
    // O modo PHP fica como está: o desvio vai ao PHP, sem o marcador.
    expect(entradaPhp).not.toContain('@@CODIGO_ENDERECOS_ANTIGOS@@');
  });

  it('o código dos endereços antigos: 0 ou vazio → 302, 1 → 301, outro valor recusado (V27, V29)', () => {
    expect(lib('codigo_enderecos_antigos ""').stdout).toBe('302');
    expect(lib('codigo_enderecos_antigos 0').stdout).toBe('302');
    expect(lib('codigo_enderecos_antigos 1').stdout).toBe('301');
    for (const v of ['2', 'true', '301']) {
      const r = lib(`codigo_enderecos_antigos ${v}`);
      expect(r.status, v).not.toBe(0);
      expect(r.stderr, v).toContain('ENDERECOS_ANTIGOS_PERMANENTE');
    }
    const prov = ler('provisionar.sh');
    expect(prov).toMatch(
      /codigo_enderecos=\$\(codigo_enderecos_antigos "\$\(webapp_valor ENDERECOS_ANTIGOS_PERMANENTE\)"\)/,
    );
    expect(prov).toMatch(/CODIGO_ENDERECOS_ANTIGOS="\$codigo_enderecos"/);
    const ensaio = ler('ensaio/ensaio-local.sh');
    expect(ensaio).toMatch(/CODIGO_ENDERECOS_ANTIGOS="\$codigo_enderecos"/);
    expect(ler('webapp/webapp.env.modelo')).toMatch(/^ENDERECOS_ANTIGOS_PERMANENTE=0$/m);
    // O modelo preenchido com 301 não deixa marcador e não leva a query.
    const pasta = mkdtempSync(join(tmpdir(), 'entrada-node-'));
    try {
      const saida = join(pasta, 'entrada.conf');
      const r = lib(
        `renderizar "$1" "$2" NGINX_PHP=/x WEBAPP_PORTA=3000 HSTS_SEGUNDOS=300 CODIGO_ENDERECOS_ANTIGOS="$(codigo_enderecos_antigos 1)"`,
        [fileURLToPath(new URL('nginx/unificar-entrada-node.conf', VPS)), saida],
      );
      expect(r.status, r.stderr).toBe(0);
      const conf = readFileSync(saida, 'utf8');
      expect(conf).toContain('return 301 /app/canal/acompanhar;');
      expect(conf).toContain('return 301 /app/canal/denuncia;');
      expect(conf).toContain('return 302 /app/;');
    } finally {
      rmSync(pasta, { recursive: true, force: true });
    }
  });

  it('o smoke sem PHP espera o código da variável (--enderecos-permanentes ou o webapp.env)', () => {
    const smoke = ler('smoke-test.sh');
    expect(smoke).toContain('--enderecos-permanentes) PERMANENTES=1; shift ;;');
    expect(smoke).toMatch(/s\/\^ENDERECOS_ANTIGOS_PERMANENTE=\/\/p/);
    expect(smoke).toContain('CODIGO_ANTIGO=302; OUTRO_CODIGO=301');
    expect(smoke).toContain('/app/endereco-mudou');
    expect(smoke).toContain('/app/portal-atualizado');
  });

  it('sem o PHP: o /index.php leva o HSTS do Nginx, não o do Node (os degraus do HSTS_SEGUNDOS)', () => {
    const tradutor = /location = \/index\.php \{([\s\S]*?)\n\}/.exec(entradaNode)?.[1] ?? '';
    expect(tradutor).toMatch(/^ {4}proxy_hide_header Strict-Transport-Security;$/m);
    expect(tradutor).toMatch(
      /^ {4}add_header Strict-Transport-Security "max-age=@@HSTS_SEGUNDOS@@" always;$/m,
    );
  });

  it('nginx_modo escolhe o trecho, o formato do log e a regra das pastas antigas da Manutenção', () => {
    const php = lib(
      'nginx_modo 1; printf "%s|%s|%s" "$NGINX_MODO_ENTRADA" "$NGINX_MODO_LOG" "$NGINX_MODO_UPLOADS_MANUTENCAO"',
    );
    expect(php.status).toBe(0);
    expect(php.stdout.split('|').slice(0, 2)).toEqual(['unificar-entrada-php.conf', 'unificar_sem_args']);
    expect(php.stdout.split('|')[2]).toMatch(/^#/);
    const sem = lib(
      'nginx_modo 0; printf "%s|%s|%s" "$NGINX_MODO_ENTRADA" "$NGINX_MODO_LOG" "$NGINX_MODO_UPLOADS_MANUTENCAO"',
    );
    expect(sem.stdout).toBe(
      'unificar-entrada-node.conf|unificar_uri|location ^~ /uploads/manutencao/ { deny all; }',
    );
    expect(lib('nginx_modo 2').status).not.toBe(0);
    expect(site).toMatch(
      /log_format unificar_uri '\$remote_addr - \[\$time_local\] "\$request_method \$uri" '\n\s+'\$status/,
    );
    expect(site).toMatch(/^ {8}@@UPLOADS_MANUTENCAO@@$/m);
  });

  it('a página de manutenção: bloco nomeado sem log, servida da pasta própria, depois da pasta de acesso e antes do desvio', () => {
    const bloco = /location @unificar_manutencao \{([\s\S]*?)\n {4}\}/.exec(site)?.[1] ?? '';
    expect(bloco).toMatch(/access_log off;/);
    expect(bloco).toMatch(/error_log \/dev\/null;/);
    expect(bloco).toMatch(/root @@MANUTENCAO_DIR@@;/);
    expect(bloco).toMatch(/Cache-Control "no-store"/);
    expect(site.indexOf('include @@ACESSO_DIR@@/*.conf;')).toBeLessThan(
      site.indexOf('include @@NGINX_ENTRADA@@;'),
    );
    const virada = ler('virada.sh');
    expect(virada).toContain('00-unificar-manutencao.conf');
    expect(virada).toMatch(/printf 'error_page 503 @unificar_manutencao;\\n'/);
    expect(virada).toMatch(/nginx -t/);
    const html = ler('nginx/manutencao.html');
    expect(html).not.toMatch(/<script|https?:\/\/(?!www\.w3)/i);
  });

  it('os arquivos do app e as telas da comissão do canal saem sem access log e sem error log (V17)', () => {
    const app = ler('nginx/unificar-app.conf');
    const estaticos =
      /location ~ \^\/app\/\(\?:\(\?:assets\|fontes\|icones\)[^{]*\{([\s\S]*?)\n {4}\}/.exec(app)?.[1] ?? '';
    for (const nome of [
      'sw\\\\.js',
      'marca-sessao\\\\.css',
      'manifest\\\\.webmanifest',
      'tema-inicial\\\\.js',
    ])
      expect(app).toMatch(new RegExp(nome));
    expect(estaticos).toMatch(/access_log off;/);
    expect(estaticos).toMatch(/error_log \/dev\/null;/);
    expect(estaticos).toMatch(/error_page 502 504 = @unificar_estatico_fora;/);
    const fora = /location @unificar_estatico_fora \{([\s\S]*?)\n\}/.exec(app)?.[1] ?? '';
    expect(fora).toMatch(/access_log off;/);
    expect(fora).toMatch(/error_log \/dev\/null;/);
    const comissao = /location ~ \^\/app\/rh\/denuncias[^{]*\{([\s\S]*?)\n {4}\}/.exec(app)?.[1] ?? '';
    expect(comissao).toMatch(/access_log off;/);
    expect(comissao).toMatch(/error_log \/dev\/null;/);
  });
});

describe('provisionar, sudoers, publicar e smoke nos dois modos (V13, V19, V21)', () => {
  const prov = ler('provisionar.sh');

  it('o provisionar aceita instalado, recusa sem PHP sem o app publicado e recusa as tarefas sem o app publicado', () => {
    expect(prov).toMatch(
      /\$WEBAPP_PUBLICAR == instalado \]\] \\\n\s+\|\| erro "WEBAPP_PUBLICAR precisa ser 0, instalado ou 1/,
    );
    expect(prov).toMatch(
      /\[\[ \$PHP_PUBLICAR == 1 \|\| \$WEBAPP_PUBLICAR == 1 \]\] \\\n\s+\|\| erro "PHP_PUBLICAR=0/,
    );
    expect(prov).toMatch(
      /\[\[ \$TAREFAS_NODE == 0 \|\| \$WEBAPP_PUBLICAR == 1 \]\] \\\n\s+\|\| erro "TAREFAS_NODE=1 só com WEBAPP_PUBLICAR=1/,
    );
    // sem o PHP, a etapa systemd recusa a ordem errada (executor ainda php)
    expect(prov).toMatch(/\[\[ \$exe == node \]\] \|\| erro "PHP_PUBLICAR=0 com cron.executor/);
    // instalado: a unit parada e desativada; /app/ fora do site
    expect(prov).toMatch(
      /WEBAPP_PUBLICAR == instalado && \$WEBAPP_INSTALADO_LOCAL != 1 \]\]; then\n\s+if systemctl is-enabled/,
    );
    expect(prov).toMatch(/systemctl disable --now unificar-webapp\.service/);
    expect(prov).toMatch(/systemctl disable --now "php\$PHP_VERSAO-fpm"/);
    expect(prov).toContain('install -m 0755 "$AQUI/virada.sh" /usr/local/sbin/unificar-virada');
    expect(prov).toMatch(/^PHP=\$PHP_PUBLICAR$/m);
  });

  it('o sudoers sem o PHP: sem o PHP-FPM, sem o PHP como o usuário do site, com o dump e as migrações do Node (visudo -c)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sudoers-modo-'));
    try {
      for (const [php, webapp] of [
        ['1', '0'],
        ['1', 'instalado'],
        ['1', '1'],
        ['0', '1'],
      ] as const) {
        const destino = join(dir, `s-${php}-${webapp}`);
        const r = lib(
          `sudoers_do_modo "${php}" "${webapp}" deploy unificar 8.4 /usr/bin/php8.4; renderizar "$1" "$2" USUARIO_DEPLOY=deploy USUARIO_APP=unificar SUDO_SERVICOS="$SUDOERS_SERVICOS" SUDO_PHP_CLI="$SUDOERS_PHP_CLI" SUDO_WEBAPP="$SUDOERS_WEBAPP"`,
          [fileURLToPath(new URL('sudoers/unificar-deploy', VPS)), destino],
        );
        expect(r.status, r.stderr).toBe(0);
        const texto = readFileSync(destino, 'utf8')
          .split('\n')
          .filter((l) => !l.startsWith('#'))
          .join('\n');
        const visudo = spawnSync('visudo', ['-cqf', destino], { encoding: 'utf8' });
        if (!visudo.error) expect(visudo.status, `${php}/${webapp}: ${visudo.stderr}`).toBe(0);
        if (php === '0') {
          expect(texto).not.toMatch(/fpm|unificar-cron|\(unificar\) NOPASSWD/);
          expect(texto).toMatch(
            /NOPASSWD: \/usr\/bin\/systemctl restart unificar-webapp\.service, \/usr\/local\/sbin\/unificar-migrar --aplicar, \/usr\/local\/sbin\/unificar-backup --dump-publicar/,
          );
        } else {
          expect(texto).toMatch(/systemctl reload php8\.4-fpm/);
          expect(texto).not.toMatch(/unificar-migrar|dump-publicar/);
          expect(/restart unificar-webapp/.test(texto)).toBe(webapp === '1');
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('o publicar sem o PHP não chama o PHP: dump, migrações do Node, sem reload do FPM; instalado só troca o link', () => {
    const pub = ler('publicar.sh');
    expect(pub).toMatch(/if \[\[ \$sem_php -eq 0 \]\]; then\n\s+msg "Conferindo a sintaxe dos \.php/);
    expect(pub).toContain('sudo /usr/local/sbin/unificar-backup --dump-publicar');
    expect(pub).toContain('sudo /usr/local/sbin/unificar-migrar --aplicar');
    expect(pub).toMatch(/if \[\[ \$sem_php -eq 0 \]\]; then\n\s+msg "Recarregando o PHP-FPM/);
    expect(pub).toMatch(/\[\[ \$sem_php -eq 1 \]\] && smoke_app\+=\(--sem-php\)/);
    expect(pub).toMatch(/instalado sem publicar: nada reiniciado/);
    const bk = ler('backup.sh');
    expect(bk).toMatch(/--dump-publicar\) MODO=dump-publicar ;;/);
    expect(bk).toMatch(/^umask 077$/m);
    expect(bk).toMatch(/webapp\.env \(APP_KEY, SESSION_SECRET\) NÃO vai na cópia externa/);
  });

  it('o smoke tem o modo sem PHP (opção e unificar.env) e os timers do Node conferidos nele', () => {
    const smoke = ler('smoke-test.sh');
    expect(smoke).toMatch(/--sem-php\) SEM_PHP=1; shift ;;/);
    expect(smoke).toMatch(/s\/\^PHP_PUBLICAR=\/\/p/);
    expect(smoke).toMatch(/301 \(o navegador guardaria para sempre/);
    expect(smoke).toMatch(/unificar-cron\.timer LIGADO no modo sem PHP/);
    expect(smoke).toMatch(/importação da Enfermagem com 6 MiB \+ 1 → 413 do Nginx/);
  });

  it('o unificar-smoke.timer: diário, smoke --raiz como root, gravando só na raiz e na pasta do SMOKE_ESTADO', () => {
    const svc = ler('systemd/unificar-smoke.service');
    expect(svc).toMatch(/^ExecStart=@@SMOKE_BIN@@ --raiz @@RAIZ@@ --ip 127\.0\.0\.1 /m);
    expect(svc).toMatch(/^ReadWritePaths=@@RAIZ@@ -@@SMOKE_ESTADO_DIR@@$/m);
    expect(svc).toMatch(/^ProtectSystem=strict$/m);
    expect(ler('systemd/unificar-smoke.timer')).toMatch(/^OnCalendar=\*-\*-\* 05:10:00$/m);
  });

  it('permissoes.sh sem PHP: a árvore do Node com pastas podadas não para no meio e apaga o temporário velho (V14)', () => {
    // O -delete liga o -depth; com -prune no mesmo find, o GNU find recusa e
    // sai com 1, e o set -e parava o permissoes.sh antes de uploads/ inteira
    // passar ao Node (achado do ensaio da etapa 11).
    const texto = ler('permissoes.sh');
    const funcao = /^arvore_webapp\(\) \{[\s\S]*?^\}$/m.exec(texto)?.[0];
    const chown = /^CHOWN_TOLERANTE='[\s\S]*?^exit \$r'$/m.exec(texto)?.[0];
    const chmod = /^CHMOD_TOLERANTE='[\s\S]*?^exit \$r'$/m.exec(texto)?.[0];
    expect(funcao && chown && chmod).toBeTruthy();
    const dir = mkdtempSync(join(tmpdir(), 'arvore-webapp-'));
    try {
      const r = spawnSync(
        'bash',
        [
          '-c',
          `set -euo pipefail
           como_webapp() { "$@"; }
           USUARIO_WEBAPP=$(id -un)
           ${chown}
           ${chmod}
           ${funcao}
           d=$1
           mkdir -m 0700 "$d/pub" "$d/priv"
           printf x >"$d/pub/a.jpg"; chmod 0600 "$d/pub/a.jpg"
           printf x >"$d/priv/b.bin"; chmod 0600 "$d/priv/b.bin"
           printf x >"$d/pub/.envio-velho.part"; touch -d '-3 hours' "$d/pub/.envio-velho.part"
           printf x >"$d/pub/.envio-novo.part"
           arvore_webapp "$d" 0755 0644 "$d/priv"
           echo fim
           stat -c '%n %a' "$d/pub" "$d/pub/a.jpg" "$d/priv" "$d/priv/b.bin" | sed "s#^$d/##"
           ls -A "$d/pub"`,
          'bash',
          dir,
        ],
        { encoding: 'utf8' },
      );
      expect(r.stderr).not.toMatch(/-prune does nothing/);
      expect(r.status).toBe(0);
      expect(r.stdout).toContain('fim');
      expect(r.stdout).toMatch(/^pub 755$/m);
      expect(r.stdout).toMatch(/^pub\/a\.jpg 644$/m);
      // A podada fica como estava (o permissoes.sh a trata à parte, 0750/0640).
      expect(r.stdout).toMatch(/^priv 700$/m);
      expect(r.stdout).toMatch(/^priv\/b\.bin 600$/m);
      expect(r.stdout).not.toContain('.envio-velho.part');
      expect(r.stdout).toContain('.envio-novo.part');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('modo_sem_php lê o PHP_PUBLICAR do arquivo sem executá-lo e recusa valor estranho', () => {
    const dir = mkdtempSync(join(tmpdir(), 'modo-php-'));
    try {
      const env = join(dir, 'u.env');
      const modo = () => lib('modo_sem_php "$1" && echo sem || echo com', [env]);
      writeFileSync(env, 'DB_NOME=x\n');
      expect(modo().stdout.trim()).toBe('com');
      writeFileSync(env, 'PHP_PUBLICAR=0\n');
      expect(modo().stdout.trim()).toBe('sem');
      writeFileSync(env, 'PHP_PUBLICAR="1"\n');
      expect(modo().stdout.trim()).toBe('com');
      writeFileSync(env, 'PHP_PUBLICAR=$(touch /tmp/nao)\n');
      expect(lib('modo_sem_php "$1"', [env]).status).not.toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
