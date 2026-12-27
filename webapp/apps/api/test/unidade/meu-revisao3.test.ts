/**
 * Unidade da revisão 3 do Meu espaço, correção das correções
 * (docs/porte-meu-espaco.md §18):
 *
 *  - verif-seg-01: o cliente IMAP diz se o servidor RECUSOU a credencial (NO
 *    ou BAD na etiqueta do LOGIN: `CredencialRecusada`, a única falha que
 *    conta no teto de tentativas) ou se a conversa caiu antes da resposta
 *    (`ErroImap` comum, que não conta); o texto mostrado é o do PHP nos dois;
 *  - os documentos dizem o que o código e o porte dizem: as contagens de
 *    divergências e defeitos do PHP nos documentos-mãe (fid1-04), o PDMS16
 *    na migracao-total.md (fid2-05), a migração do D do Meu espaço nas listas
 *    da virada e o PDMS certo no cabeçalho dela (carga2-03); cada PDMS
 *    citado por uma divergência da §5, com a exceção do PDMS30 (a migração
 *    do dia D) dita no §6 e na migracao-total.md (junção da etapa 8, R8-03).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server, type TLSSocket } from 'node:tls';
import { afterEach, describe, expect, it } from 'vitest';
import { ClienteImap, CredencialRecusada, ErroImap } from '../../src/modulos/meu/email/imap';
import { apagarCertificado, gerarCertificado, type Certificado } from '../apoio/smtpFalso';

const DOCS = new URL('../../../../docs/', import.meta.url);
const MIGRACOES_DO_D = new URL('../../../../packages/db/migracoes-do-d/', import.meta.url);
const doc = (nome: string) => readFileSync(new URL(nome, DOCS), 'utf8');

describe('verif-seg-01: a credencial recusada é distinta da conversa que caiu', () => {
  let cert: Certificado | null = null;
  let servidor: Server | null = null;
  afterEach(async () => {
    if (servidor) await new Promise((ok) => servidor!.close(ok));
    servidor = null;
    apagarCertificado(cert);
    cert = null;
  });

  /** IMAP mínimo em TLS: saudação; no LOGIN, responde NO ou derruba a conexão. */
  async function subir(noLogin: 'no' | 'bad' | 'cai'): Promise<number> {
    cert = gerarCertificado('DNS:imap.ficticio.example');
    servidor = createServer({ cert: cert.cert, key: cert.key }, (s: TLSSocket) => {
      s.on('error', () => {});
      s.write('* OK pronto\r\n');
      s.on('data', (d: Buffer) => {
        const [tag] = d.toString('latin1').split(' ');
        if (noLogin === 'cai') s.destroy();
        else s.write(`${tag} ${noLogin === 'no' ? 'NO [AUTHENTICATIONFAILED]' : 'BAD'} recusado\r\n`);
      });
    });
    await new Promise<void>((ok) => servidor!.listen(0, '127.0.0.1', ok));
    return (servidor.address() as { port: number }).port;
  }

  async function erroDoLogin(noLogin: 'no' | 'bad' | 'cai'): Promise<Error> {
    const porta = await subir(noLogin);
    const cli = new ClienteImap({
      host: 'imap.ficticio.example',
      endereco: '127.0.0.1',
      porta,
      seguranca: 'ssl',
      tempoLimite: 5,
      ca: cert!.ca,
    });
    await cli.conectar();
    try {
      await cli.autenticar('pessoa@example.com', 'senha-ficticia');
      throw new Error('o LOGIN não devia passar');
    } catch (e) {
      return e as Error;
    } finally {
      cli.fechar();
    }
  }

  it('NO e BAD ao LOGIN → CredencialRecusada (conta no teto)', async () => {
    for (const modo of ['no', 'bad'] as const) {
      const e = await erroDoLogin(modo);
      expect(e, modo).toBeInstanceOf(CredencialRecusada);
      expect(e.message).toMatch(/^Usuário ou senha recusados pelo servidor\./);
      expect(e.message).not.toContain('senha-ficticia');
    }
  });

  it('a conexão que cai no meio do LOGIN → ErroImap, não CredencialRecusada (não conta)', async () => {
    const e = await erroDoLogin('cai');
    expect(e).toBeInstanceOf(ErroImap);
    expect(e).not.toBeInstanceOf(CredencialRecusada);
    // o texto continua o do PHP (ImapCliente.php:97 embrulha qualquer falha do LOGIN)
    expect(e.message).toMatch(/^Usuário ou senha recusados pelo servidor\./);
  });
});

describe('documentos da etapa 8 conferem com o porte', () => {
  const porte = doc('porte-meu-espaco.md');
  const maior = (prefixo: string) =>
    Math.max(...[...porte.matchAll(new RegExp(`^\\| ${prefixo}(\\d+) +\\|`, 'gm'))].map((m) => Number(m[1])));

  it('fid1-04: arquitetura.md e migracao-total.md citam até a última divergência e o último defeito do porte', () => {
    const xms = maior('XMS');
    const pdms = maior('PDMS');
    expect(xms).toBeGreaterThanOrEqual(41);
    expect(pdms).toBeGreaterThanOrEqual(30);
    const arq = doc('arquitetura.md');
    expect(/divergências XMS1–XMS(\d+)/.exec(arq)?.[1]).toBe(String(xms));
    expect(/defeitos do PHP PDMS1–PDMS(\d+)/.exec(arq)?.[1]).toBe(String(pdms));
    expect(/PDMS1 a PDMS(\d+)/.exec(doc('migracao-total.md'))?.[1]).toBe(String(pdms));
  });

  it('fid2-05: a migracao-total.md diz que a porta SMTP vazia (PDMS16) é recusada ao salvar', () => {
    const mae = doc('migracao-total.md').replace(/\s+/g, ' ');
    const trecho = /PDMS1 a PDMS\d+[^]*?\)\./.exec(mae)?.[0] ?? '';
    expect(trecho).toContain('PDMS16');
    expect(trecho).not.toMatch(/grava igual/);
    expect(trecho).toMatch(/recusa ao salvar/);
    // e o porte diz o mesmo
    expect(porte.replace(/\s+/g, ' ')).toMatch(/O \*\*PDMS16\*\* não reaparece no dado[^]*?\*\*recusada\*\*/);
  });

  it('carga2-03: a migração do D do Meu espaço está nas listas da virada, com o PDMS do índice no cabeçalho', () => {
    const doMeu = readdirSync(MIGRACOES_DO_D).filter((f) => /_meu_/.test(f));
    expect(doMeu).toEqual(['003_meu_solicitacoes_indice_do_formulario.sql']);
    const mae = doc('migracao-total.md');
    const s81 = /### 8\.1 [^\n]*\n([^]*?)\n### /.exec(mae)![1]!;
    const bloco = /\*\*Etapa 11: Meu espaço e Assistente[^]*?(?=\n\*\*Etapa 11:)/.exec(mae)?.[0] ?? '';
    const s124 = /### 12\.4 [^\n]*\n([^]*?)\n## /.exec(porte)![1]!;
    for (const f of doMeu) {
      expect(s81, '§8.1 da migracao-total.md').toContain(f);
      expect(bloco, 'bloco "Etapa 11: Meu espaço e Assistente"').toContain(f);
      expect(s124, '§12.4 do porte-meu-espaco.md').toContain(f);
      // o PDMS citado no cabeçalho é o do índice de formulario_id, não outro
      const cab = readFileSync(new URL(f, MIGRACOES_DO_D), 'utf8');
      const citados = [...cab.matchAll(/PDMS(\d+)/g)].map((m) => m[1]);
      expect(citados.length).toBeGreaterThan(0);
      for (const n of citados) {
        const linha = new RegExp(`^\\| PDMS${n} +\\|.*$`, 'm').exec(porte)?.[0] ?? '';
        expect(linha, `PDMS${n}`).toMatch(/formulario_id/);
      }
    }
  });

  it('R8-03 (junção): cada PDMS da §6 é citado por uma divergência da §5; o PDMS30 é a exceção do dia D, dita no §6 e na migracao-total.md', () => {
    const s5 = /^## 5\. [^\n]*\n([^]*?)\n## 6\. /m.exec(porte)![1]!;
    const xms = s5
      .split('\n')
      .filter((l) => /^\| XMS\d+ +\|/.test(l))
      .join('\n');
    const semXms: string[] = [];
    for (let n = 1; n <= maior('PDMS'); n++)
      if (!new RegExp(`\\bPDMS${n}\\b`).test(xms)) semXms.push(`PDMS${n}`);
    expect(semXms).toEqual([]);
    // a XMS do PDMS30 diz que ele só some com a migração do D
    const x30 = xms.split('\n').find((l) => /\bPDMS30\b/.test(l)) ?? '';
    expect(x30).toContain('003_meu_solicitacoes_indice_do_formulario.sql');
    const s6 = /^## 6\. [^\n]*\n([^]*?)\n\| Id /m.exec(porte)![1]!.replace(/\s+/g, ' ');
    expect(s6).toMatch(/\*\*PDMS30\*\* é a exceção[^]*?003_meu_solicitacoes_indice_do_formulario\.sql/);
    const mae = doc('migracao-total.md').replace(/\s+/g, ' ');
    expect(mae).toMatch(/A exceção é o \*\*PDMS30\*\*[^]*?003_meu_solicitacoes_indice_do_formulario\.sql/);
  });
});
