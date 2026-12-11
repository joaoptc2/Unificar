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
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { RAIZ } from '../apoio/servidorPhp';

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
});
