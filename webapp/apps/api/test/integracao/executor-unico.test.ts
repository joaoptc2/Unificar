/**
 * Executor único (webapp/docs/migracao-total.md §8.5) no deploy: a MESMA
 * leitura do cron.executor no Node e no deploy, e o que o provisionar.sh, o
 * unificar-executor e o smoke-test fazem com ela. Achados da revisão do
 * núcleo, rodada 1:
 *
 *  - seg1-08: o Node aparava com o trim() do JS e rodava com "node<tab>";
 *    o deploy lia com TRIM do MariaDB e `mariadb -B` (que escapa o tab) e
 *    via "node\t". Agora os três normalizam igual (Nucleo.executorNormalizado
 *    e executor_normalizado/ler_executor em deploy/vps/lib/comum.sh), e o
 *    valor é lido cru (--raw).
 *  - carga1-07: com a consulta falhando (banco fora), o provisionar religava
 *    o unificar-cron.timer do PHP. Agora não toca nele.
 *  - carga1-05: TAREFAS_NODE=0 depois da virada desligava os timers do Node
 *    (ninguém rodava as rotinas); o `unificar-executor estado` saía com 0
 *    sem timer nenhum; o smoke --tarefas aprovava registro de dias atrás.
 *
 * Os scripts rodam de verdade pelo bash, com o mariadb de verdade (um banco
 * descartável `<banco de teste>_exe` só com a tabela settings) e um
 * systemctl falso no PATH que só registra as chamadas.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Nucleo } from '@unificar/shared';
import { BANCO_TESTE } from '../apoio/nucleo';

const VPS = new URL('../../../../../deploy/vps/', import.meta.url);
const COMUM = fileURLToPath(new URL('lib/comum.sh', VPS));
const BANCO = `${BANCO_TESTE}_exe`;
const AUSENTE = `${BANCO_TESTE}_exe_nao_existe`;
const raiz = process.getuid?.() === 0;

function sqlRoot(comando: string): string {
  const r = spawnSync('mariadb', ['-N', '-B', '--raw', '-e', comando], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`mariadb: ${r.stderr}`);
  return r.stdout;
}

/** Grava (ou apaga, com null/undefined) o cron.executor do banco descartável. */
function gravar(valor: string | null | undefined): void {
  sqlRoot(`DELETE FROM \`${BANCO}\`.settings WHERE setting_key = 'cron.executor'`);
  if (valor === undefined) return;
  const v = valor === null ? 'NULL' : `FROM_BASE64('${Buffer.from(valor, 'utf8').toString('base64')}')`;
  sqlRoot(`INSERT INTO \`${BANCO}\`.settings (setting_key, setting_value) VALUES ('cron.executor', ${v})`);
}

let dir: string;
let stub: string;
let log: string;

/** Roda um trecho com lib/comum.sh carregado, o systemctl falso e um lembrar() que imprime. */
function bashComum(script: string, env: Record<string, string> = {}, ...args: string[]) {
  return spawnSync(
    'bash',
    [
      '-c',
      `source "$1"; shift; lembrar() { printf 'LEMBRAR %s\\n' "$*"; }; ${script}`,
      'bash',
      COMUM,
      ...args,
    ],
    { encoding: 'utf8', env: { ...process.env, PATH: `${stub}:${process.env.PATH}`, STUB_LOG: log, ...env } },
  );
}

function chamadas(): string[] {
  try {
    return readFileSync(log, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}

describe.skipIf(Boolean(process.env.DB_HOST) || !raiz)(
  'executor único: Node e deploy leem o cron.executor igual',
  () => {
    beforeAll(() => {
      sqlRoot(`DROP DATABASE IF EXISTS \`${BANCO}\``);
      sqlRoot(`CREATE DATABASE \`${BANCO}\``);
      sqlRoot(`CREATE TABLE \`${BANCO}\`.settings LIKE \`${BANCO_TESTE}\`.settings`);
      sqlRoot(`CREATE TABLE \`${BANCO}\`.mail_queue LIKE \`${BANCO_TESTE}\`.mail_queue`);
      dir = mkdtempSync(join(tmpdir(), 'executor-unico-'));
      stub = join(dir, 'bin');
      log = join(dir, 'systemctl.log');
      mkdirSync(stub);
      // systemctl falso: registra a chamada; is-enabled/is-active respondem
      // pelo STUB_CRON (o timer do PHP) e STUB_TAREFAS (os do Node): 0 = ligado.
      writeFileSync(
        join(stub, 'systemctl'),
        `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$STUB_LOG"
case "$1" in
  is-enabled|is-active)
    case "$*" in
      *unificar-cron*) exit "\${STUB_CRON:-1}" ;;
      *unificar-tarefa*) exit "\${STUB_TAREFAS:-1}" ;;
    esac
    exit 1 ;;
  show) echo '?' ;;
esac
exit 0
`,
      );
      chmodSync(join(stub, 'systemctl'), 0o755);
    });

    afterAll(() => {
      sqlRoot(`DROP DATABASE IF EXISTS \`${BANCO}\``);
      rmSync(dir, { recursive: true, force: true });
    });

    it('seg1-08: para cada valor, o deploy (ler_executor) e o Node (executorNormalizado) dizem o mesmo', () => {
      const valores: (string | null | undefined)[] = [
      'node', 'node\t', 'node\n', '\tNODE\r\n', ' No De ', 'node\u00a0', 'php', 'nodejs', '', null, undefined,
    ]; // prettier-ignore
      for (const v of valores) {
        gravar(v);
        const r = bashComum('ler_executor "$1"', {}, BANCO);
        expect(r.status, JSON.stringify(v)).toBe(0);
        // o que o executor do Node faz: lerConfiguracao (NULL = ausente) + a regra única
        const doNode = Nucleo.executorNormalizado(v ?? undefined);
        expect(r.stdout === 'node', JSON.stringify(v)).toBe(doNode === Nucleo.EXECUTOR_NODE);
        if (v !== null) expect(r.stdout, JSON.stringify(v)).toBe(doNode);
      }
      // a consulta que falha não vira "não é node": sai com 1
      expect(bashComum('ler_executor "$1"', {}, AUSENTE).status).toBe(1);
    });

    it('carga1-07/seg1-08: o provisionar não religa o cron.php com "node<tab>" nem com o banco fora do ar', () => {
      const site = join(dir, 'site');
      const cfg = join(dir, 'cfg');
      mkdirSync(site, { recursive: true });
      mkdirSync(cfg, { recursive: true });
      writeFileSync(join(site, 'cron.php'), '<?php\n');
      writeFileSync(join(cfg, 'config.php'), '<?php return [];\n');
      const ajustar = (banco: string, cron: string) => {
        rmSync(log, { force: true });
        const r = bashComum(
          'executor_ajustar_cron_do_php "$1" "$2" "$3"',
          { STUB_CRON: cron },
          banco,
          site,
          cfg,
        );
        expect(r.status).toBe(0);
        return { saida: r.stdout + r.stderr, chamadas: chamadas() };
      };
      gravar('node\t');
      const comTab = ajustar(BANCO, '0');
      expect(comTab.chamadas).toContain('disable --now unificar-cron.timer');
      expect(comTab.chamadas.some((c) => c.startsWith('enable'))).toBe(false);
      const foraDoAr = ajustar(AUSENTE, '1');
      expect(foraDoAr.chamadas.some((c) => /^(enable|disable)/.test(c))).toBe(false);
      expect(foraDoAr.saida).toContain('NÃO foi tocado');
      gravar('php');
      expect(ajustar(BANCO, '1').chamadas).toContain('enable --now unificar-cron.timer');
    });

    it('carga1-05: TAREFAS_NODE=0 com cron.executor = node não desliga os timers do Node (PERIGO)', () => {
      const timers = ['unificar-tarefa@fila-email.timer', 'unificar-tarefa@limpeza.timer'];
      const desligar = (banco: string) => {
        rmSync(log, { force: true });
        const r = bashComum(
          'b=$1; shift; executor_desligar_tarefas_do_node "$b" TAREFAS_NODE=0 "$@"',
          { STUB_TAREFAS: '0' },
          banco,
          ...timers,
        );
        expect(r.status).toBe(0);
        return { saida: r.stdout + r.stderr, desligados: chamadas().filter((c) => c.startsWith('disable')) };
      };
      gravar(' Node\n');
      const node = desligar(BANCO);
      expect(node.desligados).toEqual([]);
      expect(node.saida).toContain('PERIGO: TAREFAS_NODE=0, mas cron.executor = node');
      expect(desligar(AUSENTE).desligados).toEqual([]);
      gravar('php');
      expect(desligar(BANCO).desligados).toEqual(timers.map((t) => `disable --now ${t}`));
    });

    it('carga1-05/seg1-08: "unificar-executor estado" sai com 1 com o executor node e nenhum timer do Node ligado', () => {
      const units = join(dir, 'units');
      const runSystemd = join(dir, 'run-systemd');
      mkdirSync(units, { recursive: true });
      mkdirSync(runSystemd, { recursive: true });
      for (const t of ['unificar-tarefa@fila-email.timer', 'unificar-tarefa@limpeza.timer'])
        writeFileSync(join(units, t), '');
      const env = join(dir, 'unificar.env');
      writeFileSync(env, `DB_NOME=${BANCO}\nDB_USUARIO=ninguem_exe\nCONFIG_DIR=${dir}/sem-config\n`);
      chmodSync(env, 0o600);
      const estado = (tarefas: string) =>
        spawnSync('bash', [fileURLToPath(new URL('executor.sh', VPS)), 'estado'], {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${stub}:${process.env.PATH}`,
            STUB_LOG: log,
            STUB_CRON: '1',
            STUB_TAREFAS: tarefas,
            UNIFICAR_ENV: env,
            UNIFICAR_LIB: COMUM,
            UNIFICAR_RUN_SYSTEMD: runSystemd,
            UNIFICAR_SYSTEMD_DIR: units,
          },
        });
      gravar('node\t');
      const ninguem = estado('1');
      expect(ninguem.stdout).toMatch(/cron\.executor \(settings\): +node$/m);
      expect(ninguem.stderr).toContain(
        'PERIGO: cron.executor = node e nenhum timer de tarefa do Node ligado',
      );
      expect(ninguem.status).toBe(1);
      const ligados = estado('0');
      expect(ligados.stdout).toContain('executor único: o Node');
      expect(ligados.status).toBe(0);
    });

    it('vc-carga-03: "unificar-executor php" fecha como INTERROMPIDO a mensagem que caiu na 3ª tentativa no Node (o PHP só pega attempts < 3)', () => {
      const units = join(dir, 'units-php');
      mkdirSync(units, { recursive: true });
      writeFileSync(join(units, 'unificar-tarefa@fila-email.timer'), '');
      const env = join(dir, 'unificar-php.env');
      writeFileSync(env, `DB_NOME=${BANCO}\nDB_USUARIO=ninguem_exe\nCONFIG_DIR=${dir}/sem-config\n`);
      chmodSync(env, 0o600);
      const fila = (
        para: string,
        attempts: number,
        reserva: string | null,
        status = 'pending',
        bilhete = true,
      ) =>
        sqlRoot(
          `INSERT INTO \`${BANCO}\`.mail_queue (to_email, subject, body_html, module, status, attempts, reserved_by, reserved_at)
           VALUES ('${para}@example.com', 'Fictício', '<p>Fictício</p>', 'core', '${status}', ${attempts},
                   ${reserva === null || !bilhete ? 'NULL' : "'bilhete-ficticio'"}, ${reserva ?? 'NULL'})`,
        );
      const estadoDaFila = (): Record<string, string> =>
        Object.fromEntries(
          sqlRoot(
            `SELECT SUBSTRING_INDEX(to_email, '@', 1), status, attempts, COALESCE(error_code, '-'),
                    reserved_at IS NOT NULL, last_error <=> FROM_BASE64('${Buffer.from(Nucleo.FILA_EMAIL.erroInterrompido, 'utf8').toString('base64')}')
               FROM \`${BANCO}\`.mail_queue ORDER BY id`,
          )
            .trim()
            .split('\n')
            .map((l) => l.split('\t'))
            .map(([quem, ...resto]): [string, string] => [quem ?? '', resto.join(' ')]),
        );
      const voltar = (comSystemd: boolean) =>
        spawnSync('bash', [fileURLToPath(new URL('executor.sh', VPS)), 'php', '--confirmar'], {
          encoding: 'utf8',
          env: {
            ...process.env,
            PATH: `${stub}:${process.env.PATH}`,
            STUB_LOG: log,
            STUB_TAREFAS: '1',
            UNIFICAR_ENV: env,
            UNIFICAR_LIB: COMUM,
            UNIFICAR_RUN_SYSTEMD: comSystemd ? join(dir, 'run-systemd') : join(dir, 'sem-systemd'),
            UNIFICAR_SYSTEMD_DIR: units,
          },
        });
      mkdirSync(join(dir, 'run-systemd'), { recursive: true });
      const preparar = () => {
        sqlRoot(`DELETE FROM \`${BANCO}\`.mail_queue`);
        gravar('node');
        fila('caiu3', 3, 'NOW() - INTERVAL 1 DAY'); // a 3ª queda, reserva vencida
        fila('caiu3agora', 3, 'NOW() - INTERVAL 2 MINUTE'); // a 3ª queda há pouco (reserva viva)
        fila('caiu2', 2, 'NOW() - INTERVAL 1 DAY'); // o PHP a pega quando a reserva vence
        // XN31: a marca da espera entre tentativas (reserved_by nulo); o PHP a pega passados 10 min.
        fila('espera', 2, 'NOW() - INTERVAL 5 MINUTE', 'pending', false);
        fila('nova', 0, null);
        fila('enviada', 3, null, 'sent');
      };
      // Com o systemd: as tarefas do Node já pararam, toda reserva que sobrou é de uma rodada morta.
      preparar();
      const r = voltar(true);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain('fila: 2 mensagem(ns) interrompida(s) pelo Node na 3ª tentativa');
      expect(estadoDaFila()).toEqual({
        caiu3: 'failed 3 INTERROMPIDO 0 1',
        caiu3agora: 'failed 3 INTERROMPIDO 0 1',
        caiu2: 'pending 2 - 1 0',
        espera: 'pending 2 - 1 0',
        nova: 'pending 0 - 0 0',
        enviada: 'sent 3 - 0 0',
      });
      expect(
        sqlRoot(`SELECT setting_value FROM \`${BANCO}\`.settings WHERE setting_key = 'cron.executor'`).trim(),
      ).toBe('php');
      // Sem o systemd (o ensaio): só a reserva vencida, a regra do próprio Node.
      preparar();
      const s2 = voltar(false);
      expect(s2.status, s2.stderr).toBe(0);
      expect(estadoDaFila()).toMatchObject({
        caiu3: 'failed 3 INTERROMPIDO 0 1',
        caiu3agora: 'pending 3 - 1 0',
      });
      sqlRoot(`DELETE FROM \`${BANCO}\`.mail_queue`);
    });

    it('carga1-05: smoke-test --tarefas (só as rotinas) reprova o registro "ok" velho e aprova o recente', () => {
      const units = join(dir, 'units-smoke');
      mkdirSync(units, { recursive: true });
      for (const u of [
        'unificar-tarefa@.service',
        'unificar-tarefa@fila-email.timer',
        'unificar-tarefa@limpeza.timer',
        'unificar-tarefa@documentos-vencimentos.timer',
        'unificar-tarefa@chat-retencao.timer',
        'unificar-tarefa@manutencao-rotina.timer',
        'unificar-tarefa@rh-rotina.timer',
        'unificar-tarefa@meu-lembretes.timer', // Meu espaço e Assistente (etapa 8)
      ])
        copyFileSync(fileURLToPath(new URL(`systemd/${u}`, VPS)), join(units, u));
      // O complemento da retenção do chat como o provisionar.sh o escreve (a gravação só nos anexos).
      mkdirSync(join(units, 'unificar-tarefa@chat-retencao.service.d'), { recursive: true });
      writeFileSync(
        join(units, 'unificar-tarefa@chat-retencao.service.d', 'anexos.conf'),
        '[Service]\nReadWritePaths=-/srv/unificar/uploads/chat/attachments\n',
      );
      // O complemento da rh-rotina como o provisionar.sh o escreve (webapp_rh_escrita ... rotina):
      // as três pastas da limpeza de órfãos nas duas raízes do RH e a complaints/ da privada
      // (revisão 1 da parte c, seg1-04), no lugar de @@RH_ESCRITA@@.
      const escritaRh = ['/srv/unificar/storage/uploads/rh', '/srv/unificar/uploads/rh']
        .flatMap((raiz) => ['documents', 'certificates', 'resumes'].map((sub) => `-${raiz}/${sub}`))
        .concat('-/srv/unificar/storage/uploads/rh/complaints')
        .join(' ');
      mkdirSync(join(units, 'unificar-tarefa@rh-rotina.service.d'), { recursive: true });
      writeFileSync(
        join(units, 'unificar-tarefa@rh-rotina.service.d', 'rh.conf'),
        readFileSync(
          fileURLToPath(new URL('systemd/unificar-tarefa@rh-rotina.service.d/rh.conf', VPS)),
          'utf8',
        ).replace('@@RH_ESCRITA@@', `ReadWritePaths=${escritaRh}`),
      );
      const comprovante = join(dir, 'comprovante.json');
      const hora = (minutosAtras: number) =>
      new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'America/Sao_Paulo',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      }).format(new Date(Date.now() - minutosAtras * 60_000)); // prettier-ignore
      writeFileSync(comprovante, `{"fim":"${hora(1)}","snapshot":"abcd1234"}\n`);
      const env = join(dir, 'unificar-smoke.env');
      writeFileSync(env, `DB_NOME=${BANCO}\nBACKUP_COMPROVANTE=${comprovante}\n`);
      const executorFalso = join(stub, 'executor-falso');
      writeFileSync(executorFalso, '#!/usr/bin/env bash\necho "    ok  executor único: o Node"\nexit 0\n');
      chmodSync(executorFalso, 0o755);
      const registro = (nome: string, minutosAtras: number) => {
        const v = JSON.stringify({ tarefa: nome, fim: hora(minutosAtras), situacao: 'ok' });
        sqlRoot(
          `REPLACE INTO \`${BANCO}\`.settings (setting_key, setting_value) VALUES ('tarefas.${nome}.ultima_execucao', FROM_BASE64('${Buffer.from(v).toString('base64')}'))`,
        );
      };
      const smoke = () =>
        spawnSync('bash', [fileURLToPath(new URL('smoke-test.sh', VPS)), '--tarefas'], {
          encoding: 'utf8',
          env: {
            ...process.env,
            UNIFICAR_ENV: env,
            UNIFICAR_EXECUTOR: executorFalso,
            UNIFICAR_SYSTEMD_DIR: units,
          },
        });
      gravar('node');
      registro('fila-email', 40);
      registro('limpeza', 3 * 24 * 60);
      // documentos-vencimentos roda de hora em hora (como a manutencao-rotina):
      // parada há 4 h já reprova — não espera o prazo de 26 h da diária.
      registro('documentos-vencimentos', 4 * 60);
      // chat-retencao é diária (03:40), como a limpeza: o prazo de 26 h.
      registro('chat-retencao', 2 * 24 * 60);
      // manutencao-rotina e rh-rotina também rodam de hora em hora (aos :05): o prazo de 3 h, não o
      // de 26 h da diária (fora do case, uma rotina horária parada passaria 26 h sem alerta).
      registro('manutencao-rotina', 4 * 60);
      registro('rh-rotina', 4 * 60);
      // Meu espaço e Assistente (etapa 8): os lembretes rodam a cada 5 min, como a fila: 15 min.
      registro('meu-lembretes', 40);
      const velho = smoke().stdout;
      expect(velho).toMatch(/FALHA.*tarefa fila-email: última execução ok, mas há 4\d min \(prazo 15 min\)/);
      expect(velho).toMatch(/FALHA.*tarefa limpeza: última execução ok, mas há \d+ min \(prazo 1560 min\)/);
      expect(velho).toMatch(
        /FALHA.*tarefa documentos-vencimentos: última execução ok, mas há 24\d min \(prazo 180 min\)/,
      );
      expect(velho).toMatch(
        /FALHA.*tarefa chat-retencao: última execução ok, mas há \d+ min \(prazo 1560 min\)/,
      );
      expect(velho).toMatch(
        /FALHA.*tarefa manutencao-rotina: última execução ok, mas há 24\d min \(prazo 180 min\)/,
      );
      expect(velho).toMatch(/FALHA.*tarefa rh-rotina: última execução ok, mas há 24\d min \(prazo 180 min\)/);
      expect(velho).toMatch(
        /FALHA.*tarefa meu-lembretes: última execução ok, mas há 4\d min \(prazo 15 min\)/,
      );
      expect(velho).toContain('esta máquina (só --tarefas)');
      registro('fila-email', 2);
      registro('limpeza', 3 * 60);
      registro('documentos-vencimentos', 70);
      registro('chat-retencao', 20 * 60);
      registro('manutencao-rotina', 70);
      registro('rh-rotina', 70);
      registro('meu-lembretes', 2);
      const recente = smoke().stdout;
      expect(recente).toMatch(/ok.*tarefa fila-email: última execução ok, há [23] min \(prazo 15\)/);
      expect(recente).toMatch(/ok.*tarefa limpeza: última execução ok, há 18\d min \(prazo 1560\)/);
      expect(recente).toMatch(
        /ok.*tarefa documentos-vencimentos: última execução ok, há 7\d min \(prazo 180\)/,
      );
      expect(recente).toMatch(/ok.*tarefa documentos-vencimentos tem timer instalado/);
      expect(recente).toMatch(/ok.*tarefa chat-retencao: última execução ok, há 120\d min \(prazo 1560\)/);
      expect(recente).toMatch(/ok.*tarefa chat-retencao tem timer instalado \(\*-\*-\* 03:40\)/);
      expect(recente).toMatch(/ok.*chat-retencao grava só em -\/srv\/unificar\/uploads\/chat\/attachments/);
      expect(recente).toMatch(/ok.*tarefa manutencao-rotina: última execução ok, há 7\d min \(prazo 180\)/);
      expect(recente).toMatch(/ok.*tarefa manutencao-rotina tem timer instalado \(\*-\*-\* \*:05:00\)/);
      expect(recente).toMatch(/ok.*tarefa rh-rotina: última execução ok, há 7\d min \(prazo 180\)/);
      expect(recente).toMatch(/ok.*tarefa rh-rotina tem timer instalado \(\*-\*-\* \*:05:00\)/);
      expect(recente).toMatch(/ok.*tarefa meu-lembretes: última execução ok, há [23] min \(prazo 15\)/);
      expect(recente).toMatch(/ok.*tarefa meu-lembretes tem timer instalado \(\*:0\/5\)/);
      expect(recente).not.toMatch(
        /FALHA.*tarefa (fila-email|limpeza|documentos-vencimentos|chat-retencao|manutencao-rotina|rh-rotina|meu-lembretes)/,
      );
      // carga2-02: a fila que parou na configuração do e-mail registra "retida", e o smoke reprova
      const v = JSON.stringify({
        tarefa: 'fila-email',
        fim: hora(1),
        situacao: 'retida',
        motivo: 'configuracao_do_email',
      });
      sqlRoot(
        `REPLACE INTO \`${BANCO}\`.settings (setting_key, setting_value) VALUES ('tarefas.fila-email.ultima_execucao', FROM_BASE64('${Buffer.from(v).toString('base64')}'))`,
      );
      const retida = smoke();
      expect(retida.stdout).toMatch(
        /FALHA.*tarefa fila-email: última execução RETIDA: a fila espera o conserto da configuração do e-mail \(Administração > E-mail\)/,
      );
      expect(retida.status).toBe(1);
    });
  },
);
