/**
 * As abas da parte (c) na Minha Área (docs/porte-rh-parte-d.md §12.2;
 * C/MyController.php:30-55, V/my/index.php:8-9, :67-73, :272-336,
 * V/my/_denuncias.php): Comunicados (announcements.view), Pesquisas
 * (surveys.view) e Denúncias (complaints.create), mais o cartão
 * "Pendências" da aba Início. Registradas em CARREGADORES_ABAS
 * (minhaArea.ts) num bloco "parte (c)".
 *
 * - O departamento é o do funcionário vinculado (`$employee['department_id']`,
 *   como o MyController), não o do perfil da conta.
 * - Comunicados: a lista do portal da parte (c) (`listaDeComunicados`, tipo
 *   `portal`: Announcement::forPortal, 50 no máximo, fixos primeiro); o selo
 *   conta os não lidos (V/my/index.php:8). "Ler" vai à leitura do portal da
 *   parte (c) (`/rh/comunicados/:id/ler`, que marca como lido).
 * - Pesquisas: Survey::forPortal (abertas hoje, do portal e do
 *   departamento; as não respondidas primeiro); o selo conta as abertas não
 *   respondidas (:9). A data da resposta sai só como dia na anônima (U4).
 * - Denúncias: nenhum dado e nenhuma chamada ao canal (XR201 da parte c):
 *   a aba é só texto e os links a /canal/denuncia e /canal/acompanhar.
 * - Pendências: comunicados não lidos + pesquisas abertas; sem a chave da
 *   lista, a parcela dela é 0 (o PHP passava [] à tela, :50-51).
 * Nada aqui loga título, texto ou nome: só ids.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { linhas } from './comum';
import { listaDeComunicados } from './comunicados';
import { TETO_LISTA_PESQUISAS } from './pesquisas';
import type { AbaCarregada, ContextoDaAba } from './minhaArea';

/** O departamento do funcionário vinculado (C/MyController.php:26), ou null. */
async function departamentoDoFuncionario(db: Db, funcionarioId: number): Promise<number | null> {
  const [l] = linhas<{ department_id: number | null }>(
    await db.execute(sql`SELECT department_id FROM rh_employees WHERE id = ${funcionarioId} LIMIT 1`),
  );
  const d = Number(l?.department_id ?? 0);
  return d > 0 ? d : null;
}

/** As duas listas, lidas uma vez por pedido (Início e as abas mostram as mesmas). */
const LIDAS = new WeakMap<
  ContextoDaAba,
  { comunicados?: Promise<RH.ComunicadoDaLista[]>; pesquisas?: Promise<RH.PesquisaDaMinhaArea[]> }
>();
function lidas(c: ContextoDaAba) {
  let m = LIDAS.get(c);
  if (!m) LIDAS.set(c, (m = {}));
  return m;
}

/** Announcement::forPortal (só com announcements.view). */
export function comunicadosDaMinhaArea(c: ContextoDaAba): Promise<RH.ComunicadoDaLista[]> {
  return (lidas(c).comunicados ??= (async () => {
    if (!(await c.pode('announcements.view'))) return [];
    const departamento = await departamentoDoFuncionario(c.db, c.funcionarioId);
    return listaDeComunicados(c.db, c.usuarioId, { tipo: 'portal', departamento });
  })());
}

const tipoDePesquisa = (t: string): RH.TipoPesquisa =>
  (RH.TIPOS_PESQUISA as readonly string[]).includes(t) ? (t as RH.TipoPesquisa) : 'custom';

/** Survey::forPortal (só com surveys.view), com a data da resposta como a tela mostra. */
export function pesquisasDaMinhaArea(c: ContextoDaAba): Promise<RH.PesquisaDaMinhaArea[]> {
  return (lidas(c).pesquisas ??= lerPesquisas(c));
}

async function lerPesquisas(c: ContextoDaAba): Promise<RH.PesquisaDaMinhaArea[]> {
  if (!(await c.pode('surveys.view'))) return [];
  const departamento = await departamentoDoFuncionario(c.db, c.funcionarioId);
  const ls = linhas<{
    id: number;
    title: string;
    description: string | null;
    type: string;
    anonymous: number;
    ends_at: string | null;
    answered: number;
    completed_at: string | null;
    question_count: number;
  }>(
    await c.db.execute(sql`
      SELECT s.id, s.title, s.description, s.type, s.anonymous,
             DATE_FORMAT(s.ends_at, '%Y-%m-%d') AS ends_at,
             (p.user_id IS NOT NULL) AS answered,
             DATE_FORMAT(p.completed_at, '%Y-%m-%d %H:%i:%s') AS completed_at,
             (SELECT COUNT(*) FROM rh_survey_questions q WHERE q.survey_id = s.id) AS question_count
        FROM rh_surveys s
        LEFT JOIN rh_survey_participations p ON p.survey_id = s.id AND p.user_id = ${c.usuarioId}
       WHERE s.status = 'ativa' AND s.show_in_portal = 1
         AND (s.starts_at IS NULL OR s.starts_at <= ${c.hoje})
         AND (s.ends_at IS NULL OR s.ends_at >= ${c.hoje})
         AND (s.department_id IS NULL OR s.department_id = ${departamento ?? 0})
       ORDER BY answered ASC, s.created_at DESC, s.id DESC
       LIMIT ${TETO_LISTA_PESQUISAS}`),
  );
  return ls.map((l) => {
    const anonima = Number(l.anonymous) === 1;
    const em = l.completed_at;
    // V/my/index.php:327: anônima (ou gravada sem hora) → só o dia.
    const respondidaEm = em ? (anonima || em.slice(11) === '00:00:00' ? em.slice(0, 10) : em) : null;
    return {
      id: Number(l.id),
      titulo: l.title,
      descricao: l.description,
      tipo: tipoDePesquisa(l.type),
      anonima,
      fim: l.ends_at,
      perguntas: Number(l.question_count),
      respondida: Number(l.answered) === 1,
      respondidaEm,
    };
  });
}

const seloOuNulo = (n: number) => (n > 0 ? n : null);

/** Aba Comunicados (V/my/index.php:272-301): selo = não lidos. */
export async function abaComunicados(
  c: ContextoDaAba,
): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['comunicados']>>> {
  const lista = await comunicadosDaMinhaArea(c);
  return { selo: seloOuNulo(lista.filter((a) => !a.lido).length), dados: { lista } };
}

/** Aba Pesquisas (V/my/index.php:305-336): selo = abertas não respondidas. */
export async function abaPesquisas(
  c: ContextoDaAba,
): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['pesquisas']>>> {
  const lista = await pesquisasDaMinhaArea(c);
  return { selo: seloOuNulo(lista.filter((p) => !p.respondida).length), dados: { lista } };
}

/** Aba Denúncias (V/my/_denuncias.php): só texto e links; nenhum dado (XR201 da parte c). */
export async function abaDenuncias(): Promise<AbaCarregada<NonNullable<RH.DadosDasAbas['denuncias']>>> {
  return { selo: null, dados: {} };
}

/** O cartão "Pendências" da aba Início (V/my/index.php:8-9, :67-73). */
export async function pendenciasDoPortal(
  c: ContextoDaAba,
): Promise<{ comunicados: number; pesquisas: number }> {
  const comunicados = (await comunicadosDaMinhaArea(c)).filter((a) => !a.lido).length;
  const pesquisas = (await pesquisasDaMinhaArea(c)).filter((p) => !p.respondida).length;
  return { comunicados, pesquisas };
}
