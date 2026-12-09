/**
 * Regras da Intranet que não são rotas: os campos de layout do editor
 * (intra_collect_layout_fields), a capa de um registro (intra_cover_for), o
 * link público e os limites de coluna (D10). Origem: modules/intranet/lib.php.
 * Diferencial: test/diferencial/documentos-selecao.test.ts.
 */
import type { Db } from '@unificar/db';
import {
  fontesDo,
  sanitizarHtml,
  semTagsPhp,
  tamanhosDo,
  trimPhp,
  type CapaPapel,
} from '@unificar/documentos';
import type { Config } from '../../config';
import { acharLayout, layoutOuPadrao, type LinhaLayout } from '../../nucleo/documentos/layouts';

export interface EntradaCamposLayout {
  layoutId?: number | null;
  capaLayoutId?: number | null;
  fonte?: string;
  tamanho?: string;
  capaHtml?: string;
}

export interface CamposLayout {
  layoutId: number | null;
  capaLayoutId: number | null;
  fonte: string | null;
  tamanho: string | null;
  capaHtml: string | null;
  /** O layout de página resolvido (para quem precisa dele depois). */
  layout: LinhaLayout | null;
}

/** Colunas font_family VARCHAR(80) e font_size VARCHAR(10) (D10: a gravação recusa o que não cabe). */
export const MAX_FONTE = 80;
export const MAX_TAMANHO = 10;

/** intra_collect_layout_fields (modules/intranet/lib.php:79-112). */
export async function coletarCamposLayout(db: Db, e: EntradaCamposLayout): Promise<CamposLayout> {
  // layout de página: existe E está ativo (o kind não é conferido); senão o padrão
  let layoutId = e.layoutId ? e.layoutId : null;
  let layout = layoutId ? await acharLayout(db, layoutId) : null;
  if (!layout || !layout.active) {
    layout = await layoutOuPadrao(db, null);
    layoutId = layout ? layout.id : null;
  }

  // capa: existe, ativa e de uso cover/both; senão nenhuma
  let capaLayoutId = e.capaLayoutId ? e.capaLayoutId : null;
  const capa = capaLayoutId ? await acharLayout(db, capaLayoutId) : null;
  if (!capa || !capa.active || !['cover', 'both'].includes(capa.kind ?? 'both')) capaLayoutId = null;

  // fonte e tamanho: só os da lista do layout de página
  let fonte = trimPhp(e.fonte ?? '');
  let tamanho = trimPhp(e.tamanho ?? '');
  if (fonte !== '' && !fontesDo(layout).includes(fonte)) fonte = '';
  if (tamanho !== '' && !tamanhosDo(layout).includes(tamanho)) tamanho = '';
  // Um nome da lista do layout maior que a coluna sai como veio, como no PHP;
  // quem grava recusa com mensagem (D10) — antes era descartado sem aviso (fid-04).

  // conteúdo da capa: sanitizado; gravado só se tiver texto ou imagem
  const capaHtml = capaLayoutId ? sanitizarHtml(e.capaHtml ?? '') : '';
  return {
    layoutId,
    capaLayoutId,
    fonte: fonte !== '' ? fonte : null,
    tamanho: tamanho !== '' ? tamanho : null,
    capaHtml: trimPhp(semTagsPhp(capaHtml)) !== '' || capaHtml.includes('<img') ? capaHtml : null,
    layout,
  };
}

/** intra_cover_for (lib.php:241-250): o bloco 'cover' do renderHtml, ou null sem capa. */
export async function capaDo(
  db: Db,
  registro: { coverLayoutId: number | null; coverHtml: string | null },
): Promise<CapaPapel | null> {
  const capaId = registro.coverLayoutId ? registro.coverLayoutId : null;
  const layout = capaId ? await acharLayout(db, capaId) : null;
  const html = trimPhp(registro.coverHtml ?? '');
  if (layout === null && html === '') return null;
  return { layout, html };
}

/**
 * Link da cópia pública no app novo (D13). O token vai na query, nunca no
 * caminho (D14): o log do Node e o do Nginx gravam o caminho.
 */
export function linkPublico(config: Config, token: string): string {
  return `${config.APP_URL.replace(/\/+$/, '')}${config.BASE_PATH}/publico/intranet/documento?token=${encodeURIComponent(token)}`;
}

/** Caracteres como o MariaDB conta num VARCHAR utf8mb4 (pontos de código, não unidades UTF-16). */
export function caracteres(texto: string): number {
  let n = 0;
  for (const _c of texto) n++;
  return n;
}

export function bytesUtf8(texto: string): number {
  return Buffer.byteLength(texto, 'utf8');
}
