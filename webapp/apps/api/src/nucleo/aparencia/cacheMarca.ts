/**
 * A marca lida do banco, guardada por pouco tempo em memória para as folhas
 * públicas (`marca.css`, `marca-sessao.css`, `css-livre.css`, o manifesto;
 * revisão 1, carga1-02): cada abertura de página pede duas folhas, e um
 * cliente anônimo inundando essas rotas punha cada pedido no banco e no
 * filtro do CSS — o /me de todos ia de 10 ms para centenas de ms.
 *
 * Uma entrada por banco (o pool) e por unidade, válida por MARCA_CACHE_MS
 * (0 desliga). Toda gravação da marca passa pela trava (comTravaDaMarca,
 * gravacao.ts), que esquece a entrada logo depois do COMMIT: a mudança feita
 * pela tela aparece no pedido seguinte. O que muda por fora da trava (uma
 * unidade ativada em Documentos) aparece no fim da validade.
 */
import type { Banco } from '@unificar/db';
import { lerMarca, type MarcaLida } from './marca';

interface Guardada {
  ate: number;
  lida: Promise<MarcaLida>;
}

const porBanco = new WeakMap<object, Map<string, Guardada>>();

export function marcaGuardada(
  banco: Pick<Banco, 'db' | 'pool'>,
  unidade: number | null,
  validadeMs: number,
): Promise<MarcaLida> {
  if (validadeMs <= 0) return lerMarca(banco.db, unidade);
  let mapa = porBanco.get(banco.pool);
  if (!mapa) {
    mapa = new Map();
    porBanco.set(banco.pool, mapa);
  }
  const chave = String(unidade ?? 0);
  const agora = Date.now();
  const guardada = mapa.get(chave);
  if (guardada && guardada.ate > agora) return guardada.lida;
  const lida = lerMarca(banco.db, unidade);
  const deste = mapa;
  deste.set(chave, { ate: agora + validadeMs, lida });
  lida.catch(() => {
    if (deste.get(chave)?.lida === lida) deste.delete(chave);
  });
  return lida;
}

/** Esquece tudo o que foi guardado deste banco (depois de cada gravação da marca). */
export function esquecerMarcaGuardada(banco: Pick<Banco, 'pool'>): void {
  porBanco.delete(banco.pool);
}
