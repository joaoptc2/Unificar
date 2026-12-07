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
});
