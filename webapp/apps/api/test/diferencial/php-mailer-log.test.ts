/**
 * O PHP com o envio de e-mail desligado não grava no log o destinatário nem o
 * assunto — F2 da conferência final (docs/porte-documentos.md, §21.5).
 *
 * Com mail.enabled desligado, o Mailer::sendDetailed escrevia no
 * php_errors.log "Mailer desabilitado — e-mail para <endereço> não enviado
 * (<assunto>)". Toda mensagem passa por ali (o cron de Documentos avisa os
 * gestores do vencimento, com o título do documento no assunto), então numa
 * instalação com o envio desligado o log guardava o e-mail de cada
 * funcionário e o título de cada documento. A linha fica, sem os dois.
 *
 * Os outros dois registros com o destinatário, do mesmo critério: o
 * sendMail da Manutenção quando o mail() falha ("sendMail failed to
 * <endereço>") e o Mailer do RH com destinatário inválido ("destinatário
 * inválido — <o que foi digitado>", em geral um e-mail quase certo).
 *
 * E o PDN6 do porte do núcleo (docs/porte-nucleo.md): a falha SMTP ia para o
 * log como "SMTP falhou [<código>]: <mensagem>", e a mensagem traz a resposta
 * do servidor, que costuma repetir o endereço recusado ("550 5.1.1
 * <pessoa@...>: Recipient address rejected"). O log fica só com o código; a
 * mensagem completa continua no resultado (tela de teste e mail_queue).
 */
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { RAIZ } from '../apoio/servidorPhp';
import { SmtpFalso } from '../apoio/smtpFalso';

const pasta = mkdtempSync(join(tmpdir(), 'unificar-mailer-f2-'));
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

const DESTINO = 'pessoa.ficticia.f2@example.com';
const ASSUNTO = '[Gestão Documental] Documento vence em 5 dias: POP Fictício F2';

describe('Mailer com o envio desligado (F2 da conferência final)', () => {
  it('registra que não enviou, sem o endereço e sem o assunto', () => {
    const log = join(pasta, 'php_errors.log');
    const codigo = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         ini_set('log_errors', '1');
         ini_set('error_log', $argv[1]);
         $r = Core\\Mailer::sendDetailed($argv[2], $argv[3], '<p>Corpo fictício.</p>',
             ['raw' => true, 'config' => ['enabled' => '0', 'from' => 'nao-responda@example.com']]);
         echo $r['code'];`,
        '--',
        log,
        DESTINO,
        ASSUNTO,
      ],
      {
        cwd: RAIZ,
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
      },
    );
    expect(codigo).toBe('DESABILITADO');
    const linhas = readFileSync(log, 'utf8');
    expect(linhas).toContain('Mailer desabilitado');
    expect(linhas).not.toContain(DESTINO);
    expect(linhas).not.toContain('pessoa.ficticia');
    expect(linhas).not.toContain('POP Fictício F2');
    expect(linhas).not.toContain('Gestão Documental');
    expect(linhas).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });

  it('Manutenção: o mail() que falha não leva o destinatário ao log', () => {
    const log = join(pasta, 'php_errors-manutencao.log');
    const destino = 'pessoa.ficticia.manut@example.com';
    const saida = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        // O mail() chama este "sendmail", que sai com erro: o mail() devolve false.
        '-d',
        'sendmail_path=/bin/false',
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         require ${JSON.stringify(join(RAIZ, 'modules/manutencao/config.php'))};
         ini_set('log_errors', '1');
         ini_set('error_log', $argv[1]);
         echo sendMail($argv[2], 'OS fictícia', '<p>Corpo fictício.</p>') ? 'enviou' : 'falhou';`,
        '--',
        log,
        destino,
      ],
      {
        cwd: RAIZ,
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
      },
    );
    expect(saida).toBe('falhou');
    const linhas = readFileSync(log, 'utf8');
    expect(linhas).not.toContain('pessoa.ficticia');
    expect(linhas).toContain('sendMail: mail() falhou');
    expect(linhas).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  });

  it('RH: o destinatário inválido não vai para o log', () => {
    const log = join(pasta, 'php_errors-rh.log');
    // Inválido só pelo ponto duplo: o que se digita errado costuma ser o e-mail de alguém.
    const digitado = 'pessoa.ficticia.rh@example..com';
    const saida = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [
        '-r',
        `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
         require ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Mailer.php'))};
         ini_set('log_errors', '1');
         ini_set('error_log', $argv[1]);
         echo Mailer::send($argv[2], 'Alerta fictício', '<p>Corpo fictício.</p>') ? 'enviou' : 'recusou';`,
        '--',
        log,
        digitado,
      ],
      {
        cwd: RAIZ,
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
      },
    );
    expect(saida).toBe('recusou');
    const linhas = readFileSync(log, 'utf8');
    expect(linhas).not.toContain('pessoa.ficticia');
    expect(linhas).toContain('Mailer: destinatário inválido');
    expect(linhas).not.toContain('example');
  });

  it('SMTP que recusa o destinatário: o log leva só o código, nunca a resposta com o endereço (PDN6)', async () => {
    const log = join(pasta, 'php_errors-smtp.log');
    const destino = 'pessoa.ficticia.rcpt@example.com';
    const smtp = await SmtpFalso.iniciar({
      auth: '',
      porDestinatario: (e) => `550 5.1.1 <${e}>: Recipient address rejected`,
    });
    try {
      // Assíncrono: o servidor SMTP falso roda neste mesmo processo e precisa do laço livre.
      const { stdout } = await promisify(execFile)(
        process.env.PHP_BIN ?? 'php',
        [
          '-r',
          `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
           ini_set('log_errors', '1');
           ini_set('error_log', $argv[1]);
           $r = Core\\Mailer::sendDetailed($argv[2], 'Aviso fictício', '<p>Corpo fictício.</p>', [
               'raw' => true, 'fallback' => false,
               'config' => ['enabled' => '1', 'host' => '127.0.0.1', 'port' => $argv[3],
                   'encryption' => '', 'user' => '', 'from' => 'nao-responda@example.com', 'timeout' => '5'],
           ]);
           echo $r['code'], '|', $r['error'];`,
          '--',
          log,
          destino,
          String(smtp.porta),
        ],
        {
          cwd: RAIZ,
          encoding: 'utf8',
          env: { ...process.env, UNIFICAR_DB_NAME: process.env.DB_NAME ?? 'unificar_webapp_test' },
        },
      );
      const [codigo, erro] = stdout.split('|');
      expect(codigo).toBe('DESTINATARIO_RECUSADO');
      // A mensagem completa continua no resultado (quem testa o envio precisa dela).
      expect(erro).toContain(destino);
      const linhas = readFileSync(log, 'utf8');
      expect(linhas).not.toContain('pessoa.ficticia');
      expect(linhas).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      expect(linhas).toContain('SMTP falhou [DESTINATARIO_RECUSADO]');
    } finally {
      await smtp.parar();
    }
  });
});
