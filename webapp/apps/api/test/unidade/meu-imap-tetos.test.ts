/**
 * Tetos do cliente IMAP da caixa pessoal (docs/porte-meu-espaco.md,
 * "Revisão, rodada 1": seg1-01, carga1-02, carga1-03, carga1-04; MS109).
 *
 * No PHP o memory_limit derrubava só o pedido; no Node um processo atende
 * todos. O cliente roda num processo FILHO com heap pequeno
 * (--max-old-space-size=256) contra um servidor hostil em 127.0.0.1: com os
 * defeitos, o filho morria ("Reached heap limit") ou crescia centenas de MB;
 * corrigido, o comando é recusado pelo orçamento de bytes, cedo, e a memória
 * mal se mexe. O aperto de mão do STARTTLS calado tem prazo (antes: pendurado
 * para sempre).
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { Meu } from '@unificar/shared';
import { ClienteImap } from '../../src/modulos/meu/email/imap';
import { comVagaNaCaixa } from '../../src/modulos/meu/email/servico';
import { ImapHostil, type OpcoesHostil } from '../apoio/imapHostil';
import { apagarCertificado, gerarCertificado, type Certificado } from '../apoio/smtpFalso';

const FILHO = fileURLToPath(new URL('../apoio/imap-filho.ts', import.meta.url));
const DEMAIS = Meu.NOVAS_MENSAGENS_MEU.imapDadosDemais;
const MIB = 1_048_576;

let servidor: ImapHostil | null = null;
let cert: Certificado | null = null;
afterEach(async () => {
  await servidor?.encerrar();
  servidor = null;
  apagarCertificado(cert);
  cert = null;
});

interface Saida {
  resultados: string[];
  ms: number;
  rssMb: number;
  heapMb: number;
}

/** O cliente no filho; resolve com o código de saída, o stderr e o JSON que ele escreveu. */
function clienteNoFilho(
  args: string[],
): Promise<{ codigo: number | null; stderr: string; saida: Saida | null }> {
  return new Promise((ok) => {
    const p = spawn(process.execPath, ['--max-old-space-size=256', '--import', 'tsx', FILHO, ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    p.stdout.on('data', (d: Buffer) => (out += d.toString()));
    p.stderr.on('data', (d: Buffer) => (err += d.toString()));
    const t = setTimeout(() => p.kill('SIGKILL'), 90_000);
    p.on('close', (codigo) => {
      clearTimeout(t);
      let saida: Saida | null;
      try {
        saida = JSON.parse(out.trim().split('\n').pop() ?? '') as Saida;
      } catch {
        saida = null;
      }
      ok({ codigo, stderr: err, saida });
    });
  });
}

async function subir(op: OpcoesHostil): Promise<ImapHostil> {
  servidor = await ImapHostil.iniciar(op);
  return servidor;
}

describe('cliente IMAP: orçamento de bytes por resposta (processo filho com heap de 256 MB)', () => {
  it('seg1-01/carga1-02: 700 literais de 1 MiB na resposta ao STARTTLS → recusado pelo orçamento, processo vivo', async () => {
    const s = await subir({ modo: 'literais', quantos: 700, tamanho: MIB });
    const r = await clienteNoFilho([String(s.porta), 'conectar', '1']);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.codigo).toBe(0);
    expect(r.saida!.resultados).toEqual([DEMAIS]);
    // Cortado no orçamento (1 MiB por comando): nem perto dos 700 MiB.
    expect(r.saida!.rssMb).toBeLessThan(64);
    expect(r.saida!.ms).toBeLessThan(10_000);
    expect(s.enviados).toBeLessThan(32 * MIB);
  }, 120_000);

  it('carga1-03: 20 000 linhas de 16 000 bytes, DUAS conexões ao mesmo tempo → as duas recusadas, processo vivo', async () => {
    const s = await subir({ modo: 'linhas', quantos: 20_000, tamanho: 16_000 });
    const r = await clienteNoFilho([String(s.porta), 'conectar', '2']);
    expect(r.stderr).not.toMatch(/heap/i);
    expect(r.codigo).toBe(0);
    expect(r.saida!.resultados).toEqual([DEMAIS, DEMAIS]);
    expect(r.saida!.heapMb).toBeLessThan(64);
    expect(r.saida!.rssMb).toBeLessThan(96);
  }, 120_000);

  it('lista: 30 blocos de 512 KiB nos cabeçalhos (acima dos 4 MiB da lista) → recusada; controle com blocos pequenos passa', async () => {
    cert = gerarCertificado('DNS:imap.hostil.example');
    const s = await subir({ modo: 'lista', quantos: 30, tamanho: 512 * 1024, cert });
    const r = await clienteNoFilho([String(s.porta), 'listar', '1', cert.caminhoCa]);
    expect(r.codigo).toBe(0);
    expect(r.saida!.resultados).toEqual([DEMAIS]);
    expect(r.saida!.rssMb).toBeLessThan(64);
    await servidor!.encerrar();
    const pequeno = await subir({ modo: 'lista', quantos: 25, tamanho: 2_000, cert });
    const c = await clienteNoFilho([String(pequeno.porta), 'listar', '1', cert.caminhoCa]);
    expect(c.saida!.resultados).toEqual(['ok 25']);
  }, 120_000);
});

describe('cliente IMAP: prazos', () => {
  it('carga1-04: servidor que aceita o STARTTLS e se cala → recusa no prazo e a conexão é fechada', async () => {
    const s = await subir({ modo: 'calado', quantos: 0, tamanho: 0 });
    const cli = new ClienteImap({
      host: 'imap.hostil.example',
      endereco: '127.0.0.1',
      porta: s.porta,
      seguranca: 'starttls',
      tempoLimite: 1,
    });
    const inicio = Date.now();
    await expect(cli.conectar()).rejects.toThrow(/Tempo esgotado/);
    cli.fechar();
    expect(Date.now() - inicio).toBeLessThan(5_000);
    await expect.poll(() => s.fechadas, { timeout: 3_000 }).toBe(1);
  }, 20_000);

  it('prazo total da conversa: nenhum comando passa do prazo total, mesmo com o prazo por operação maior', async () => {
    const s = await subir({ modo: 'calado', quantos: 0, tamanho: 0 });
    const cli = new ClienteImap({
      host: 'imap.hostil.example',
      endereco: '127.0.0.1',
      porta: s.porta,
      seguranca: 'starttls',
      tempoLimite: 30,
      prazoTotal: 1,
    });
    const inicio = Date.now();
    await expect(cli.conectar()).rejects.toThrow(/Tempo esgotado/);
    cli.fechar();
    expect(Date.now() - inicio).toBeLessThan(5_000);
  }, 20_000);
});

describe('carga1-03: conversas IMAP simultâneas têm teto (por pessoa e no processo)', () => {
  it('a terceira da mesma pessoa é recusada com 429 sem esperar; outra pessoa passa; ao terminar, a vaga volta', async () => {
    const soltar: (() => void)[] = [];
    const presa = () => new Promise<void>((ok) => soltar.push(ok));
    const a = comVagaNaCaixa(9001, presa);
    const b = comVagaNaCaixa(9001, presa);
    await expect(comVagaNaCaixa(9001, async () => 'nao')).rejects.toMatchObject({
      status: 429,
      message: Meu.NOVAS_MENSAGENS_MEU.caixaOcupada,
    });
    await expect(comVagaNaCaixa(9002, async () => 'outra')).resolves.toBe('outra');
    soltar.forEach((f) => f());
    await Promise.all([a, b]);
    await expect(comVagaNaCaixa(9001, async () => 'de novo')).resolves.toBe('de novo');
  });

  it('no processo: acima de LIMITES_EMAIL.conexoesImapNoProcesso, recusa para qualquer pessoa', async () => {
    const soltar: (() => void)[] = [];
    const presas = Array.from({ length: Meu.LIMITES_EMAIL.conexoesImapNoProcesso }, (_, i) =>
      comVagaNaCaixa(9100 + i, () => new Promise<void>((ok) => soltar.push(ok))),
    );
    await expect(comVagaNaCaixa(9999, async () => 'nao')).rejects.toMatchObject({ status: 429 });
    soltar.forEach((f) => f());
    await Promise.all(presas);
  });
});
