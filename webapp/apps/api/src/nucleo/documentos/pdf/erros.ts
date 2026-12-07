/** Recusas do gerador de PDF, com o status HTTP e o texto da tela (MENSAGENS_INTRANET). */
import { MENSAGENS_INTRANET } from '@unificar/shared';

export type MotivoPdf = 'ocupado' | 'demorou' | 'imagens' | 'grande' | 'indisponivel';

const DADOS: Record<MotivoPdf, { status: number; mensagem: string }> = {
  ocupado: { status: 503, mensagem: MENSAGENS_INTRANET.pdfOcupado },
  demorou: { status: 503, mensagem: MENSAGENS_INTRANET.pdfDemorou },
  imagens: { status: 422, mensagem: MENSAGENS_INTRANET.pdfImagensGrandes },
  grande: { status: 422, mensagem: MENSAGENS_INTRANET.pdfGrandeDemais },
  indisponivel: { status: 503, mensagem: MENSAGENS_INTRANET.pdfIndisponivel },
};

export class ErroPdf extends Error {
  readonly status: number;
  constructor(readonly motivo: MotivoPdf) {
    super(DADOS[motivo].mensagem);
    this.status = DADOS[motivo].status;
  }
}
