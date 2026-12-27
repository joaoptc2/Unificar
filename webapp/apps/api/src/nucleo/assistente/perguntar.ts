/**
 * Assistente::perguntar (core/src/Assistente.php:189-315;
 * docs/porte-meu-espaco.md MS120–MS130): a ordem do PHP — desligado, sem
 * texto, teto (antes de gastar), corte em 24 000 caracteres, a chamada, o
 * registro — com o teto atômico do app (DMS8, XMS13) e o erro de ia_uso só
 * com a categoria fixa (XMS11). A reserva do teto é o custo máximo da
 * chamada — entrada pelos bytes UTF-8 do sistema e do texto, saída pelo
 * max_tokens — e a chamada só sai se o saldo do mês a cobrir (revisão 1,
 * carga1-06).
 *
 * Toda recusa grava uma linha em ia_uso (custo 0 antes de sair), como o
 * $falhar do PHP. Depois de sair (revisão 2, seg2-02; XMS40): resposta 200
 * sem texto com o uso → o custo real; sem saber se houve cobrança (tempo
 * esgotado, conexão caída) → a reserva do custo máximo fica; recusa da API
 * com status → a estimativa ceil(caracteres/4) do PHP.
 * O texto e a resposta nunca vão a ia_uso, à auditoria nem ao log (MS125).
 */
import { Meu, trimPhp } from '@unificar/shared';
import type { Banco } from '@unificar/db';
import type { Config } from '../../config';
import { chamarModelo, type DestinoIa } from './cliente';
import { estadoDoAssistente } from './configuracao';
import { ERRO_EM_ANDAMENTO, fecharUso, registrarUso, reservarChamada } from './uso';

export interface Pergunta {
  userId: number | null;
  /** Rótulo curto (fica no registro): organizar, resumir, responder, teste. */
  funcao: string;
  sistema: string;
  texto: string;
  maxTokens: number;
}

export type ResultadoDaPergunta = {
  ok: boolean;
  texto: string;
  erro: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
};

/** max(256, min(8000, x)) do perguntar. */
export function maxTokensNaFaixa(x: number): number {
  const F = Meu.FAIXA_MAX_TOKENS;
  return Math.max(F.minimo, Math.min(F.maximo, Math.trunc(Number.isFinite(x) ? x : F.padrao)));
}

export async function perguntar(
  deps: { banco: Banco; config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>; destino: DestinoIa },
  p: Pergunta,
): Promise<ResultadoDaPergunta> {
  const t0 = Date.now();
  const ms = () => Date.now() - t0;
  const { banco } = deps;
  const estado = await estadoDoAssistente(banco.db, deps.config);
  const modeloId = estado.modelo?.id ?? '';
  const chars = Meu.cortarParaEnvio(p.texto).texto;
  const nChars = Array.from(chars).length;
  const falhaAntes = async (erro: string): Promise<ResultadoDaPergunta> => {
    const r = { ok: false, texto: '', erro, tokensIn: 0, tokensOut: 0, ms: ms() };
    await registrarUso(banco, {
      userId: p.userId,
      funcao: p.funcao,
      modelo: modeloId,
      tokensIn: 0,
      tokensOut: 0,
      milicentavos: 0,
      chars: Array.from(p.texto).length,
      ok: false,
      erro,
      ms: r.ms,
    });
    return r;
  };

  if (!estado.ligado || !estado.modelo) return falhaAntes(Meu.ERROS_ASSISTENTE.desligado);
  if (trimPhp(p.texto) === '') return falhaAntes(Meu.ERROS_ASSISTENTE.semTexto);

  const modelo = estado.modelo;
  const maxTokens = maxTokensNaFaixa(p.maxTokens);
  const estimadoEntrada = Meu.tokensEstimados(chars);
  // A reserva é o custo MÁXIMO (carga1-06): entrada pelos bytes, saída pelo max_tokens.
  const entradaNoMaximo = Meu.tokensDeEntradaNoMaximo(p.sistema, chars);
  const custoMaximo = Meu.custoMilicentavos(modelo, entradaNoMaximo, maxTokens);
  const reserva = await reservarChamada(banco, {
    tetoCentavos: estado.tetoCentavos,
    reserva: {
      userId: p.userId,
      funcao: p.funcao,
      modelo: modelo.id,
      tokensIn: 0,
      tokensOut: 0,
      milicentavos: custoMaximo,
      chars: nChars,
      ok: false,
      erro: ERRO_EM_ANDAMENTO,
      ms: 0,
    },
  });
  if (!reserva.reservado) {
    return { ok: false, texto: '', erro: Meu.ERROS_ASSISTENTE.teto, tokensIn: 0, tokensOut: 0, ms: ms() };
  }

  const r = await chamarModelo(
    { chave: estado.chave, modelo: modelo.id, sistema: p.sistema, texto: chars, maxTokens },
    deps.destino,
  );
  const duracao = ms();
  if (!r.ok) {
    // Falha depois de sair (revisão 2, seg2-02; XMS40). Com o uso devolvido (resposta 200
    // sem texto), o custo real; sem saber se houve cobrança (tempo, conexão), a reserva do
    // custo máximo fica; recusa da API com status (nada gerado), a estimativa do PHP
    // (Assistente.php:204-213).
    const uso = r.uso ?? { tokensIn: 0, tokensOut: 0 };
    const milicentavos = r.uso
      ? Meu.custoMilicentavos(modelo, r.uso.tokensIn, r.uso.tokensOut)
      : r.incerta
        ? custoMaximo
        : Meu.custoMilicentavos(modelo, estimadoEntrada, 0);
    await fecharUso(banco, reserva.id, {
      tokensIn: uso.tokensIn,
      tokensOut: uso.tokensOut,
      milicentavos,
      ok: false,
      erro: r.categoria,
      ms: duracao,
    });
    return { ok: false, texto: '', erro: r.mensagem, tokensIn: 0, tokensOut: 0, ms: duracao };
  }
  await fecharUso(banco, reserva.id, {
    tokensIn: r.tokensIn,
    tokensOut: r.tokensOut,
    milicentavos: Meu.custoMilicentavos(modelo, r.tokensIn, r.tokensOut),
    ok: true,
    erro: null,
    ms: duracao,
  });
  return { ok: true, texto: r.texto, erro: '', tokensIn: r.tokensIn, tokensOut: r.tokensOut, ms: duracao };
}
