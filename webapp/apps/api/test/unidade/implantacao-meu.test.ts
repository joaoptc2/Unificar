/**
 * Meu espaço e Assistente (etapa 8, webapp/docs/porte-meu-espaco.md §15): o
 * que o deploy/vps promete sobre as rotas novas bate com o código?
 *
 *  - a saída de rede da unit da API: fechada com os interruptores desligados
 *    (o "IPAddressDeny=any" de sempre); a caixa de e-mail pessoal só abre com
 *    MEU_EMAIL_SAIDA=1 E meu.email.ativo diferente de '0' (banco fora do ar =
 *    fechada), e então nega as redes internas e carrega a regra nftables que
 *    prende a saída às portas IMAP/SMTP; o Assistente só libera o host da API
 *    de IA com ia.ativo = '1' (IA_REDES fixas primeiro); com o Moodle ligado,
 *    a saída já é aberta e a regra não entra;
 *  - o host liberado é o do endpoint fixo do cliente da IA;
 *  - a regra nftables preenchida tem o UID, as portas e os endereços já
 *    liberados um a um, sem marcador sobrando; o provisionar a grava e
 *    carrega antes da unit nova, e a apaga só depois do reinício;
 *  - o modelo do webapp.env não leva segredo nem chave nova que a API
 *    ignoraria (as duas do deploy ficam comentadas);
 *  - Nginx: 1 MB de corpo em tudo do Meu espaço, 75 s de resposta no envio
 *    do Assistente e no teste da administração (a IA espera até 60 s), a
 *    busca de pessoas fora do error_log; o access_log grava só o caminho;
 *  - o service worker não guarda nada da API e as telas não usam
 *    armazenamento do navegador;
 *  - o smoke-test pede as rotas que existem.
 *
 * As funções do lib/webapp.sh rodam de verdade pelo bash, com um "mariadb" e
 * um "nft" de mentira no PATH (nenhum banco nem regra do sistema é tocado).
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Meu } from '@unificar/shared';
import { ENDPOINT_DA_API } from '../../src/nucleo/assistente/cliente';

const VPS = new URL('../../../../../deploy/vps/', import.meta.url);
const WEB = new URL('../../../web/', import.meta.url);
const ler = (rel: string) => readFileSync(new URL(rel, VPS), 'utf8');
const MODELO_NFT = fileURLToPath(new URL('nftables/unificar-saida-webapp.nft', VPS));
const LINHA_NFT = (arq: string) => `ExecStartPre=+/usr/sbin/nft -f ${arq}`;

let dir = '';
let stub = '';

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'meu-deploy-'));
  stub = join(dir, 'bin');
  spawnSync('mkdir', ['-p', stub]);
  // "mariadb" de mentira: responde as chaves de settings que o arquivo
  // settings.txt traz (chave<TAB>valor); FORA_DO_AR=1 simula o banco caído.
  writeFileSync(
    join(stub, 'mariadb'),
    `#!/usr/bin/env bash
[[ -f "${dir}/fora-do-ar" ]] && exit 1
q="$*"
chave=$(sed -n "s/.*setting_key = '\\([^']*\\)'.*/\\1/p" <<<"$q")
[[ -n $chave && -f "${dir}/settings.txt" ]] && awk -F'\\t' -v k="$chave" '$1==k {print $2}' "${dir}/settings.txt"
exit 0
`,
  );
  // "nft" de mentira: registra os argumentos; "list table" diz que não existe.
  writeFileSync(
    join(stub, 'nft'),
    `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"${dir}/nft.log"
[[ $1 == list ]] && exit 1
exit 0
`,
  );
  chmodSync(join(stub, 'mariadb'), 0o755);
  chmodSync(join(stub, 'nft'), 0o755);
});

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Uma função do lib/webapp.sh, rodada de verdade pelo bash, com os falsos no PATH. */
function bashLib(script: string, ...args: string[]) {
  return spawnSync(
    'bash',
    ['-c', `source "$1"; source "$2"; shift 2; ${script}`, 'bash', fileURLToPath(new URL('lib/comum.sh', VPS)),
      fileURLToPath(new URL('lib/webapp.sh', VPS)), ...args], // prettier-ignore
    {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${stub}:${process.env.PATH}`, WEBAPP_NFT_SAIDA: join(dir, 'saida.nft') },
    },
  );
}

function cenario(env: string, settings: Record<string, string>, foraDoAr = false) {
  writeFileSync(join(dir, 'webapp.env'), env);
  writeFileSync(
    join(dir, 'settings.txt'),
    Object.entries(settings)
      .map(([k, v]) => `${k}\t${v}\n`)
      .join(''),
  );
  if (foraDoAr) writeFileSync(join(dir, 'fora-do-ar'), '');
  else rmSync(join(dir, 'fora-do-ar'), { force: true });
  return join(dir, 'webapp.env');
}

const rede = (env: string) => bashLib('webapp_rede_da_api "$1" banco_x', env);
const NFT = () => join(dir, 'saida.nft');

describe('saída de rede da unit da API (Meu espaço e Assistente)', () => {
  it('o host liberado para o Assistente é o do endpoint fixo do cliente da IA', () => {
    const host = /^WEBAPP_IA_HOST=(\S+)$/m.exec(ler('lib/webapp.sh'))?.[1];
    expect(host).toBe(new URL(ENDPOINT_DA_API).host);
  });

  it('interruptores desligados: a negação geral de sempre, sem regra nftables e sem a API de IA', () => {
    const env = cenario('MAIL_LOCK=1\nMAIL_HOST=\n', {});
    const r = rede(env);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^IPAddressDeny=any\nIPAddressAllow=localhost$/m);
    expect(r.stdout).not.toContain('ExecStartPre');
    expect(r.stdout).toMatch(/^# Assistente desligado/m);
    expect(r.stdout.match(/^IPAddressAllow=/gm)).toEqual(['IPAddressAllow=']);
  });

  it('caixa pessoal: só com MEU_EMAIL_SAIDA=1 E meu.email.ativo diferente de 0 (banco fora do ar = fechada)', () => {
    const fechada = (env: string) => {
      const r = rede(env);
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/^IPAddressDeny=any$/m);
      expect(r.stdout).not.toContain('ExecStartPre');
    };
    // o interruptor da tela sozinho não abre: a decisão é da TI, no webapp.env
    fechada(cenario('MAIL_LOCK=1\n', { 'meu.email.ativo': '1' }));
    fechada(cenario('MAIL_LOCK=1\nMEU_EMAIL_SAIDA=0\n', {}));
    fechada(cenario('MAIL_LOCK=1\nMEU_EMAIL_SAIDA=1\n', { 'meu.email.ativo': '0' }));
    fechada(cenario('MAIL_LOCK=1\nMEU_EMAIL_SAIDA=1\n', {}, true));
    // a linha comentada do modelo não abre
    fechada(cenario('MAIL_LOCK=1\n# MEU_EMAIL_SAIDA=1\n', {}));

    // aberta: sem a linha (ligado, como no PHP) e com '1'
    for (const s of [{}, { 'meu.email.ativo': '1' }] as Record<string, string>[]) {
      const r = rede(cenario('MAIL_LOCK=1\nMEU_EMAIL_SAIDA=1\n', s));
      expect(r.status).toBe(0);
      expect(r.stdout).not.toMatch(/^IPAddressDeny=any$/m);
      const nega = /^IPAddressDeny=(.+)$/m.exec(r.stdout)![1]!.split(' ');
      for (const interna of [
        '10.0.0.0/8',
        '172.16.0.0/12',
        '192.168.0.0/16',
        '169.254.0.0/16',
        '100.64.0.0/10',
        'fc00::/7',
        'fe80::/10',
        '::ffff:0:0/96',
      ])
        // prettier-ignore
        expect(nega, interna).toContain(interna);
      expect(r.stdout).toContain(`\n${LINHA_NFT(NFT())}\n`);
      expect(r.stdout).toMatch(/^IPAddressAllow=localhost$/m);
    }
  });

  it('Assistente: só com ia.ativo = 1; IA_REDES fixas primeiro (recusa o que não é rede); senão o host resolvido', () => {
    let r = rede(cenario('MAIL_LOCK=1\nIA_REDES="192.0.2.0/24 2001:db8::/32"\n', { 'ia.ativo': '0' }));
    expect(r.stdout).not.toMatch(/^IPAddressAllow=192\.0\.2\.0/m);
    r = rede(cenario('MAIL_LOCK=1\nIA_REDES="192.0.2.0/24 2001:db8::/32"\n', { 'ia.ativo': '1' }));
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^IPAddressAllow=192\.0\.2\.0\/24 2001:db8::\/32$/m);
    // a caixa pessoal continua fechada: o Assistente não muda a negação geral
    expect(r.stdout).toMatch(/^IPAddressDeny=any$/m);
    expect(rede(cenario('MAIL_LOCK=1\nIA_REDES="evil;rm"\n', { 'ia.ativo': '1' })).status).not.toBe(0);
    // sem IA_REDES: o host do endpoint, resolvido no provisionamento (aqui um nome local)
    cenario('MAIL_LOCK=1\n', { 'ia.ativo': '1' });
    r = bashLib('WEBAPP_IA_HOST=localhost; webapp_ia_rede "$1" banco_x', join(dir, 'webapp.env'));
    expect(r.stdout).toMatch(/^IPAddressAllow=.*127\.0\.0\.1/m);
    r = bashLib('WEBAPP_IA_HOST=nao-resolve.invalid; webapp_ia_rede "$1" banco_x', join(dir, 'webapp.env'));
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/^IPAddress/m);
    // banco fora do ar: desligado
    r = bashLib('webapp_ia_rede "$1" banco_x', cenario('IA_REDES=192.0.2.0/24\n', { 'ia.ativo': '1' }, true));
    expect(r.stdout).not.toMatch(/^IPAddress/m);
  });

  it('Moodle ligado: a saída já fica aberta (sem negação) e a regra nftables não entra', () => {
    const r = rede(cenario('MOODLE_ENABLED=1\nMEU_EMAIL_SAIDA=1\n', { 'ia.ativo': '1' }));
    expect(r.stdout).not.toMatch(/^IPAddressDeny/m);
    expect(r.stdout).not.toContain('ExecStartPre');
  });

  it('as portas da caixa pessoal: as da API por padrão, uma vez cada; porta inválida recusada', () => {
    expect(bashLib('webapp_portas_email_pessoal "$1"', cenario('', {})).stdout).toBe('993, 143, 465, 587');
    expect(
      bashLib(
        'webapp_portas_email_pessoal "$1"',
        cenario('MEU_EMAIL_PORTAS_IMAP=993\nMEU_EMAIL_PORTAS_SMTP="465, 993"\n', {}),
      ).stdout,
    ).toBe('993, 465');
    for (const ruim of [
      'MEU_EMAIL_PORTAS_IMAP=99999',
      'MEU_EMAIL_PORTAS_SMTP=25;x',
      'MEU_EMAIL_PORTAS_IMAP=0',
    ])
      expect(bashLib('webapp_portas_email_pessoal "$1"', cenario(`${ruim}\n`, {})).status, ruim).not.toBe(0);
    // os padrões do deploy são os da API (config.ts)
    const config = readFileSync(new URL('../../src/config.ts', import.meta.url), 'utf8');
    expect(config).toMatch(/MEU_EMAIL_PORTAS_IMAP: z\s*\.string\(\)\s*\.default\('993,143'\)/);
    expect(config).toMatch(/MEU_EMAIL_PORTAS_SMTP: z\s*\.string\(\)\s*\.default\('465,587'\)/);
  });
});

describe('regra nftables da caixa de e-mail pessoal', () => {
  const modelo = readFileSync(MODELO_NFT, 'utf8');

  it('o modelo: tabela própria, recriada a cada carga, só o usuário do app, nega o resto no fim', () => {
    expect(modelo).toMatch(/^table inet unificar_saida_webapp\b/m);
    expect(modelo).toMatch(/^delete table inet unificar_saida_webapp$/m);
    expect(modelo).toMatch(/type filter hook output priority filter; policy accept;/);
    expect(modelo).toMatch(/meta skuid != @@UID@@ accept/);
    expect(modelo).toMatch(/oifname "lo" accept/);
    expect(modelo).toMatch(/tcp dport \{ @@PORTAS@@ \} accept/);
    const regras = modelo.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')); // prettier-ignore
    expect(regras.filter((l) => /accept$|drop$/.test(l)).at(-1)).toBe('counter drop');
  });

  it('preenchida: UID, portas e os endereços já liberados (IPv4 e IPv6, sem localhost); sem nada liberado, o loopback', () => {
    const saida = join(dir, 'preenchida.nft');
    const env = cenario('', {});
    const r = bashLib(
      'webapp_nft_saida "$1" "$2" 1234 "$3" "$4"',
      MODELO_NFT,
      saida,
      env,
      'IPAddressDeny=10.0.0.0/8\nIPAddressAllow=localhost\nIPAddressAllow=192.0.2.25\nIPAddressAllow=198.51.100.0/24 2001:db8::/32\n',
    );
    expect(r.status, r.stderr).toBe(0);
    const t = readFileSync(saida, 'utf8');
    expect(t).not.toMatch(/@@[A-Z0-9_]+@@/);
    expect(t).toMatch(/meta skuid != 1234 accept/);
    expect(t).toMatch(/tcp dport \{ 993, 143, 465, 587 \} accept/);
    expect(t).toMatch(/elements = \{ 192\.0\.2\.25, 198\.51\.100\.0\/24 \}/);
    expect(t).toMatch(/elements = \{ 2001:db8::\/32 \}/);
    expect(
      bashLib(
        'webapp_nft_saida "$1" "$2" 1234 "$3" "$4"',
        MODELO_NFT,
        saida,
        env,
        'IPAddressAllow=localhost\n',
      ).status,
    ).toBe(0);
    const vazia = readFileSync(saida, 'utf8');
    expect(vazia).toMatch(/elements = \{ 127\.0\.0\.1 \}/);
    expect(vazia).toMatch(/elements = \{ ::1 \}/);
    // recusas: UID que não é número, endereço estranho na seção de rede
    expect(bashLib('webapp_nft_saida "$1" "$2" x "$3" ""', MODELO_NFT, saida, env).status).not.toBe(0);
    expect(
      bashLib('webapp_nft_saida "$1" "$2" 1 "$3" "IPAddressAllow=a;b"', MODELO_NFT, saida, env).status,
    ).not.toBe(0);
  });

  it('o "nft -c" de verdade aceita a regra preenchida (quando há nft e root nesta máquina)', () => {
    const nft = ['/usr/sbin/nft', '/sbin/nft'].find((c) => existsSync(c));
    if (!nft || process.getuid?.() !== 0) return;
    const saida = join(dir, 'conferir.nft');
    bashLib(
      'webapp_nft_saida "$1" "$2" 4242 "$3" "IPAddressAllow=192.0.2.25"',
      MODELO_NFT,
      saida,
      cenario('', {}),
    );
    const r = spawnSync(nft, ['-c', '-f', saida], { encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
  });

  it('aplicar: grava root 0600, confere com "nft -c" e carrega; desligada: apaga o arquivo', () => {
    const env = cenario('MEU_EMAIL_SAIDA=1\n', {});
    rmSync(join(dir, 'nft.log'), { force: true });
    const secao = `IPAddressDeny=10.0.0.0/8\n${LINHA_NFT(NFT())}\nIPAddressAllow=localhost\n`;
    let r = bashLib('webapp_saida_meu "$1" "$2" "$3" "$4"', secao, env, userInfo().username, MODELO_NFT);
    expect(r.status, r.stderr).toBe(0);
    expect((statSync(NFT()).mode & 0o777).toString(8)).toBe('600');
    expect(readFileSync(NFT(), 'utf8')).toMatch(new RegExp(`meta skuid != ${userInfo().uid} accept`));
    const log = readFileSync(join(dir, 'nft.log'), 'utf8').trim().split('\n');
    expect(log[0]).toMatch(/^-c -f .*saida\.nft\.\w+$/);
    expect(log[1]).toBe(`-f ${NFT()}`);
    expect(readdirSync(dir).filter((f) => /^saida\.nft\./.test(f))).toEqual([]);
    // desligada: o arquivo sai (a tabela não existe no "nft" de mentira)
    r = bashLib(
      'webapp_saida_meu "$1" "$2" "$3" "$4"',
      'IPAddressDeny=any\n',
      env,
      userInfo().username,
      MODELO_NFT,
    );
    expect(r.status).toBe(0);
    expect(existsSync(NFT())).toBe(false);
  });

  it('o provisionar grava e carrega a regra ANTES da unit nova e a apaga só DEPOIS do reinício', () => {
    const p = ler('provisionar.sh');
    const unit = /^webapp_unit\(\) \{\n([\s\S]*?)\n\}/m.exec(p)![1]!;
    const aplica = unit.indexOf('apt_instalar nftables');
    const render = unit.indexOf('renderizar "$AQUI/systemd/unificar-webapp.service"');
    const reinicia = unit.indexOf('systemctl restart unificar-webapp.service');
    const apaga = unit.lastIndexOf('webapp_saida_meu');
    expect(aplica).toBeGreaterThan(0);
    expect(unit.indexOf('webapp_saida_meu')).toBeLessThan(render);
    expect(apaga).toBeGreaterThan(reinicia);
    expect(
      unit.match(
        /webapp_saida_meu "\$rede" "\$WEBAPP_ENV" "\$USUARIO_WEBAPP" "\$AQUI\/nftables\/unificar-saida-webapp\.nft"/g,
      ),
    ).toHaveLength(2);
  });
});

describe('webapp.env.modelo do Meu espaço e do Assistente', () => {
  const texto = ler('webapp/webapp.env.modelo');

  it('sem segredo e sem chave de provedor: a chave da IA mora em settings (cifrada), a lista de modelos vazia', () => {
    expect(texto).not.toMatch(/^[A-Z_]*(ANTHROPIC|OPENAI|IA_CHAVE|API_KEY)[A-Z_]*=/m);
    expect(texto).toMatch(/^IA_MODELOS=$/m);
    expect(texto).toMatch(/^MEU_EMAIL_PORTAS_IMAP=993,143$/m);
    expect(texto).toMatch(/^MEU_EMAIL_PORTAS_SMTP=465,587$/m);
  });

  it('as duas chaves só do provisionar (MEU_EMAIL_SAIDA, IA_REDES) ficam comentadas: a API não as conhece', () => {
    expect(texto).toMatch(/^# MEU_EMAIL_SAIDA=0$/m);
    expect(texto).toMatch(/^# IA_REDES=$/m);
    expect(texto).not.toMatch(/^(MEU_EMAIL_SAIDA|IA_REDES)=/m);
  });
});

describe('carga2-06: o interruptor meu.email.ativo não tem tela', () => {
  it('o README documenta o comando de desligar (INSERT como root + provisionar) e não cita tela que não existe', () => {
    const readme = ler('README.md');
    expect(readme).toContain(
      "INSERT INTO settings (setting_key, setting_value) VALUES ('meu.email.ativo','0') ON DUPLICATE KEY UPDATE setting_value='0'",
    );
    expect(readme).not.toMatch(/é da tela do\s+PHP até a virada/);
    const doc = readFileSync(new URL('../../../../docs/porte-meu-espaco.md', import.meta.url), 'utf8');
    expect(doc).not.toContain("`meu.email.ativo = '0'` (pela tela)");
    // e, de fato, nenhuma rota do app grava a chave (só a leem)
    const fontes = readdirSync(new URL('../../src/', import.meta.url), { recursive: true })
      .filter((f) => String(f).endsWith('.ts'))
      .map((f) => readFileSync(new URL(`../../src/${String(f)}`, import.meta.url), 'utf8'));
    for (const f of fontes) expect(f).not.toMatch(/INSERT[^;]*meu\.email\.ativo/);
  });
});

describe('Nginx do Meu espaço e do Assistente', () => {
  const conf = ler('nginx/unificar-app.conf');
  const bloco = /\n {4}location \/app\/api\/meu\/ \{\n([\s\S]*?)\n {4}\}\n/.exec(conf)?.[1] ?? '';

  it('1 MB de corpo em tudo (o bodyLimit padrão; nenhuma rota do módulo o aumenta)', () => {
    expect(bloco).toMatch(/^ {8}client_max_body_size 1m;$/m);
    expect(bloco.match(/client_max_body_size (\S+);/g)?.every((l) => l.endsWith(' 1m;'))).toBe(true);
    const fontes = [
      ...readdirSync(new URL('../../src/modulos/meu/', import.meta.url), { recursive: true })
        .filter((f) => String(f).endsWith('.ts'))
        .map((f) => readFileSync(new URL(`../../src/modulos/meu/${String(f)}`, import.meta.url), 'utf8')),
      readFileSync(new URL('../../src/rotas/admin/assistente.ts', import.meta.url), 'utf8'),
    ];
    for (const f of fontes) expect(f).not.toMatch(/bodyLimit/);
  });

  it('o envio ao Assistente e o teste da administração esperam mais que a chamada à IA (60 s)', () => {
    const envio = /location = \/app\/api\/meu\/assistente\/envio \{([\s\S]*?)\}/.exec(bloco)?.[1] ?? '';
    const teste = /location = \/app\/api\/admin\/assistente\/teste \{([\s\S]*?)\}/.exec(conf)?.[1] ?? '';
    for (const l of [envio, teste]) {
      const s = Number(/proxy_read_timeout (\d+)s;/.exec(l)?.[1]);
      expect(s * 1000).toBeGreaterThan(Meu.TEMPO_LIMITE_MS);
      expect(l).toMatch(/proxy_pass http:\/\/127\.0\.0\.1:@@WEBAPP_PORTA@@;/);
      expect(l).toMatch(/client_max_body_size 1m;/);
    }
  });

  it('carga2-05: a caixa de e-mail pessoal espera mais que os prazos do IMAP (60 s) e do envio (3 × 20 s)', () => {
    const email = /location \/app\/api\/meu\/email\/ \{([\s\S]*?)\}/.exec(bloco)?.[1] ?? '';
    const s = Number(/proxy_read_timeout (\d+)s;/.exec(email)?.[1]);
    const LE = Meu.LIMITES_EMAIL;
    // Antes: herdava os 60 s do bloco /app/, e a resposta do Node chegava logo depois do corte (503 "fora do ar").
    expect(s).toBeGreaterThanOrEqual(LE.segundosTotaisImap + 10);
    expect(s).toBeGreaterThanOrEqual(3 * LE.segundosImap + 10);
    expect(email).toMatch(/proxy_pass http:\/\/127\.0\.0\.1:@@WEBAPP_PORTA@@;/);
    expect(email).toMatch(/client_max_body_size 1m;/);
  });

  it('conferência final: nenhum prefixo com "/" no fim responde 301 a uma rota do módulo (a /app/api/meu/email tem location exata)', () => {
    // Um prefixo terminado em "/" com proxy_pass faz o Nginx responder 301 ao caminho sem a
    // barra. O carga2-05 pôs "location /app/api/meu/email/" e o GET /app/api/meu/email (a
    // configuração da caixa, que a tela lê ao abrir) passou a dar 301 no ensaio.
    const rotas = [
      ...readdirSync(new URL('../../src/modulos/meu/', import.meta.url), { recursive: true })
        .filter((f) => String(f).endsWith('.ts'))
        .flatMap((f) => [
          ...readFileSync(new URL(`../../src/modulos/meu/${String(f)}`, import.meta.url), 'utf8').matchAll(
            /app\.(?:get|post|put|delete)\(\s*'([^']+)'/g,
          ),
        ])
        .map((m) => `/app/api/meu${m[1]}`),
    ];
    expect(rotas).toContain('/app/api/meu/email');
    const prefixos = [...bloco.matchAll(/location (\/app\/api\/meu\/\S+)\/ \{([\s\S]*?)\}/g)];
    expect(prefixos.length).toBeGreaterThan(0);
    for (const [, caminho, corpo] of prefixos) {
      expect(corpo).toMatch(/proxy_pass/);
      if (!rotas.includes(caminho!)) continue;
      const exata = new RegExp(`location = ${caminho!.replace(/\//g, '\\/')} \\{([\\s\\S]*?)\\}`).exec(
        bloco,
      )?.[1];
      expect(exata, `location = ${caminho}`).toBeDefined();
      // o mesmo destino, corpo e prazo do prefixo
      expect(exata).toMatch(/proxy_pass http:\/\/127\.0\.0\.1:@@WEBAPP_PORTA@@;/);
      expect(exata).toMatch(/client_max_body_size 1m;/);
      expect(/proxy_read_timeout (\d+)s;/.exec(exata!)?.[1]).toBe(
        /proxy_read_timeout (\d+)s;/.exec(corpo!)?.[1],
      );
    }
  });

  it('a configuração do Assistente na Administração (GET/PUT) também fica em 1 MB, sem esperar mais que o padrão', () => {
    const admin = /location = \/app\/api\/admin\/assistente \{([\s\S]*?)\}/.exec(conf)?.[1] ?? '';
    expect(admin).toMatch(/proxy_pass http:\/\/127\.0\.0\.1:@@WEBAPP_PORTA@@;/);
    expect(admin).toMatch(/client_max_body_size 1m;/);
    expect(admin).not.toMatch(/proxy_read_timeout/);
  });

  it('a busca de pessoas (?q=) fica fora do error_log; o access_log grava só o caminho', () => {
    const pessoas = /location = \/app\/api\/meu\/pessoas \{([\s\S]*?)\}/.exec(bloco)?.[1] ?? '';
    expect(pessoas).toMatch(/error_log \/dev\/null;/);
    const formato = /log_format unificar_sem_args ([\s\S]*?);\n/.exec(ler('nginx/unificar.conf'))![1]!;
    expect(formato).toContain('$uri');
    expect(formato).not.toMatch(/\$request_uri|\$request\b|\$args|\$query_string|\$arg_q\b|\$http_referer/);
  });
});

describe('service worker e armazenamento do navegador', () => {
  it('nada da API vai para o cache do service worker (NetworkOnly) nem cai no fallback de navegação', () => {
    const vite = readFileSync(new URL('vite.config.ts', WEB), 'utf8');
    expect(vite).toMatch(
      /urlPattern: new RegExp\(`\^https\?:\/\/\[\^\/\]\+\$\{escapar\(basePath\)\}\/api\/`\),\s*handler: 'NetworkOnly'/,
    );
    expect(vite).toMatch(/navigateFallbackDenylist: \[\s*new RegExp\(`\^\$\{escapar\(basePath\)\}\/api\/`\)/);
    expect(vite).toMatch(/globPatterns: \['\*\*\/\*\.\{js,css,html,png,svg,ico,woff2\}'\]/);
  });

  it('as telas do Meu espaço e do Assistente não gravam no armazenamento do navegador', () => {
    const pastas = ['src/paginas/meu/', 'src/paginas/admin/assistente/'];
    for (const p of pastas) {
      for (const f of readdirSync(new URL(p, WEB), { recursive: true })) {
        if (!/\.(ts|tsx)$/.test(String(f))) continue;
        const codigo = readFileSync(new URL(`${p}${String(f)}`, WEB), 'utf8')
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/^\s*\/\/.*$/gm, '');
        expect(codigo, `${p}${String(f)}`).not.toMatch(
          /localStorage|sessionStorage|indexedDB|caches\.open|document\.cookie/,
        );
      }
    }
  });
});

describe('smoke-test do Meu espaço e do Assistente', () => {
  const smoke = ler('smoke-test.sh');
  const bloco =
    /# ---- Meu espaço e Assistente \(etapa 8\): início[\s\S]*?# Meu espaço e Assistente: fim/.exec(
      smoke,
    )![0];
  const fontes = ['rotasOrganizacao.ts', 'rotasEmail.ts', 'rotasAssistente.ts']
    .map((f) => readFileSync(new URL(`../../src/modulos/meu/${f}`, import.meta.url), 'utf8'))
    .join('\n');
  // método → padrões dos caminhos que o módulo registra com ele
  const rotas = [...fontes.matchAll(/app\.(get|post|put|delete)\(\s*['`]([^'`]+)['`]/g)].map((m) => ({
    metodo: m[1]!.toUpperCase(),
    re: new RegExp(`^/app/api/meu${m[2]!.replace(/:[a-zA-Z]+/g, '[^/]+').replace(/\$\{[^}]+\}/g, '[^/]+')}$`),
  }));
  const existe = (metodo: string, caminho: string) =>
    rotas.some((r) => r.metodo === metodo && r.re.test(caminho));

  it('as sondas sem sessão (GET) só pedem caminhos que o módulo responde com GET — senão o 404 viria antes do 401', () => {
    const lista = /for caminho in (\/app\/api\/meu\/[\s\S]*?); do/.exec(bloco)![1]!;
    const pedidas = lista.split(/[\s\\]+/).filter(Boolean);
    expect(pedidas.length).toBeGreaterThan(10);
    for (const c of pedidas.filter((x) => x.startsWith('/app/api/meu/')))
      expect(existe('GET', c), c).toBe(true);
    // a configuração do Assistente na Administração: GET e PUT em "/", o teste em POST "/teste"
    expect(pedidas).toContain('/app/api/admin/assistente');
    const admin = readFileSync(new URL('../../src/rotas/admin/assistente.ts', import.meta.url), 'utf8');
    expect(admin).toMatch(/app\.get\(\s*'\/'/);
    expect(admin).toMatch(/app\.put\(\s*'\/'/);
    expect(admin).toMatch(/app\.post\(\s*'\/teste'/);
  });

  it('os corpos de 2 MB vão a rotas que existem com aquele método, e cada uma tem o limite de 1 MB no Nginx', () => {
    const alvos = [...bloco.matchAll(/"(POST|PUT) (\/app\/api\/[A-Za-z0-9/_-]+)"/g)].map(
      (m) => [m[1]!, m[2]!] as const,
    );
    expect(alvos.length).toBeGreaterThanOrEqual(5);
    const conf = ler('nginx/unificar-app.conf');
    for (const [metodo, caminho] of alvos) {
      if (caminho.startsWith('/app/api/meu/'))
        expect(existe(metodo, caminho), `${metodo} ${caminho}`).toBe(true);
      else {
        // fora do /app/api/meu/: precisa de um location exato com 1 MB (o bloco de fora aceita 72 MB)
        const loc =
          new RegExp(`location = ${caminho.replace(/\//g, '\\/')} \\{([\\s\\S]*?)\\}`).exec(conf)?.[1] ?? '';
        expect(loc, caminho).toMatch(/client_max_body_size 1m;/);
      }
    }
  });

  it('e o prazo da tarefa no --tarefas: 15 min, como a fila (roda a cada 5 min)', () => {
    expect(smoke).toMatch(/fila-email \| meu-lembretes\) printf '15'/);
  });
});
