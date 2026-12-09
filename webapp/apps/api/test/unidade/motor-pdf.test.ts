/**
 * O motor do PDF só carrega o playwright-core quando o primeiro navegador
 * abre: carregado na partida, ele somava ~95 MB ao processo da API mesmo sem
 * nenhum PDF pedido (medição da etapa Integrar, docs/piloto-intranet.md).
 * Aqui o playwright-core é trocado por um falso que conta a carga.
 */
import { describe, expect, it, vi } from 'vitest';

const carga = vi.hoisted(() => ({ vezes: 0 }));
vi.mock('playwright-core', () => {
  carga.vezes++;
  return { chromium: { launch: () => Promise.reject(new Error('sem navegador neste teste')) } };
});

const { MotorPdf } = await import('../../src/nucleo/documentos/pdf/motor');
const { ErroPdf } = await import('../../src/nucleo/documentos/pdf/erros');

describe('motor do PDF', () => {
  it('não carrega o playwright-core na partida, só no primeiro PDF (e uma vez)', async () => {
    const motor = new MotorPdf({
      executavel: '',
      concorrencia: 1,
      gerandoPorPessoa: 1,
      filaMax: 0,
      esperaMaxMs: 1000,
      tempoMaxMs: 5000,
      tamanhoMaxBytes: 1024 * 1024,
      paginasMax: 10,
      renderizacoesPorNavegador: 100,
      ociosoMs: 60_000,
      semSandbox: true,
    });
    expect(carga.vezes).toBe(0);
    const pedido = { html: '<p>x</p>', promover: '', titulo: 't', criador: 'c' };
    // O navegador falso não abre: o pedido falha fechado, como num Chromium ausente.
    await expect(motor.gerar(pedido)).rejects.toBeInstanceOf(ErroPdf);
    expect(carga.vezes).toBe(1);
    await expect(motor.gerar(pedido)).rejects.toMatchObject({ motivo: 'indisponivel' });
    expect(carga.vezes).toBe(1);
    await motor.encerrar();
  });

  it('o pedido na fila só monta o papel quando ganha a vaga (pdf-03); erro da montagem sai como veio', async () => {
    const motor = new MotorPdf({
      executavel: '',
      concorrencia: 1,
      gerandoPorPessoa: 1,
      filaMax: 2,
      esperaMaxMs: 5000,
      tempoMaxMs: 5000,
      tamanhoMaxBytes: 1024 * 1024,
      paginasMax: 10,
      renderizacoesPorNavegador: 100,
      ociosoMs: 60_000,
      semSandbox: true,
    });
    const pedido = { html: '<p>x</p>', promover: '', titulo: 't', criador: 'c' };
    let soltarPrimeiro!: () => void;
    const montados: string[] = [];
    const primeiro = motor.gerar(async () => {
      montados.push('primeiro');
      await new Promise<void>((r) => (soltarPrimeiro = r));
      return pedido;
    });
    const segundo = motor.gerar(async () => {
      montados.push('segundo');
      return pedido;
    });
    const terceiro = motor.gerar(async () => {
      montados.push('terceiro');
      throw new Error('documento não encontrado');
    });
    await new Promise((r) => setTimeout(r, 50));
    // o primeiro tem a vaga e está montando; os da fila ainda não leram nada
    expect(montados).toEqual(['primeiro']);
    expect(motor.estado()).toEqual({ gerando: 1, naFila: 2 });
    soltarPrimeiro();
    await expect(primeiro).rejects.toMatchObject({ motivo: 'indisponivel' }); // navegador falso
    await expect(segundo).rejects.toMatchObject({ motivo: 'indisponivel' });
    await expect(terceiro).rejects.toThrow('documento não encontrado'); // não vira 503
    expect(montados).toEqual(['primeiro', 'segundo', 'terceiro']);
    expect(motor.estado()).toEqual({ gerando: 0, naFila: 0 });
    await motor.encerrar();
  });

  it('uma pessoa não ocupa todas as vagas: com 2 vagas, a 2ª dela espera e a de outra pessoa passa (seg-09, pdf2-02)', async () => {
    const motor = new MotorPdf({
      executavel: '',
      concorrencia: 2,
      gerandoPorPessoa: 1,
      filaMax: 8,
      esperaMaxMs: 5000,
      tempoMaxMs: 5000,
      tamanhoMaxBytes: 1024 * 1024,
      paginasMax: 10,
      renderizacoesPorNavegador: 100,
      ociosoMs: 60_000,
      semSandbox: true,
    });
    const montados: string[] = [];
    const soltar: Record<string, () => void> = {};
    // cada montagem segura a vaga até ser solta e falha de propósito (sem navegador)
    const pedir = (nome: string, chave: string) =>
      motor
        .gerar(
          async () => {
            montados.push(nome);
            await new Promise<void>((r) => (soltar[nome] = r));
            throw new Error(`fim ${nome}`);
          },
          { chave },
        )
        .catch((e: Error) => e.message);
    const a1 = pedir('a1', 'pessoa:a');
    await new Promise((r) => setTimeout(r, 20));
    const a2 = pedir('a2', 'pessoa:a');
    await new Promise((r) => setTimeout(r, 20));
    const b1 = pedir('b1', 'pessoa:b');
    await new Promise((r) => setTimeout(r, 20));
    // com o defeito, a2 pegava a 2ª vaga e b1 esperava na fila
    expect(montados).toEqual(['a1', 'b1']);
    expect(motor.estado()).toEqual({ gerando: 2, naFila: 1 });
    // a conferência de saúde não entra na fila (pdf2-05): monta na hora
    const saude = motor.gerar(
      async () => {
        montados.push('saude');
        throw new Error('fim saude');
      },
      { saude: true },
    );
    await expect(saude).rejects.toThrow('fim saude');
    soltar.a1!();
    expect(await a1).toBe('fim a1');
    await new Promise((r) => setTimeout(r, 20));
    expect(montados).toEqual(['a1', 'b1', 'saude', 'a2']);
    soltar.a2!();
    soltar.b1!();
    expect(await a2).toBe('fim a2');
    expect(await b1).toBe('fim b1');
    expect(motor.estado()).toEqual({ gerando: 0, naFila: 0 });
    await motor.encerrar();
  });
});
