/**
 * Busca global do RH (Ctrl+K), parte (d) (docs/porte-rh-parte-d.md RHD44,
 * RHD45; C/SearchController.php). Rota sob {BASE_PATH}/api/rh.
 *
 * DR309 (padrão a confirmar pelo dono), XR309, XR310: o termo vai no corpo de
 * um POST (fora da URL e do log de acesso, como o XE3 da Enfermagem), de 2 a
 * 100 caracteres (abaixo de 2, grupos vazios, como o PHP; acima de 100, 422);
 * até 5 itens por grupo. Cada item só tem título, subtítulo e o destino no
 * app: nunca CPF, e-mail, telefone ou nascimento no JSON. O CPF só serve de
 * critério com os 11 dígitos exatos; e-mail não é critério (o PHP devolvia os
 * dois no subtítulo e achava por fragmento de 3 dígitos do CPF, PDR307).
 *
 * Registro de grupos (DR309): a lista canônica (RH.GRUPOS_BUSCA_RH) dá a
 * ordem, o rótulo, o ícone e as chaves; `CONSULTAS_BUSCA` dá a consulta de
 * cada grupo; o grupo "Candidatos" da parte (c) entrou no registro na junção
 * (buscaParteC.ts, §12.2). Sem nenhuma chave de grupo, 403 (XR322; o PHP devolvia
 * grupos vazios a qualquer pessoa logada). Nada aqui loga o termo.
 */
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH, type PermKey } from '@unificar/shared';
import { descricaoSemCid } from './agenda';
import { formatarDataPhp, likeContendo, linhas, recusar } from './comum';
import { pode } from './rotasFuncionarios';
// parte (c): início
import { buscarCandidatos } from './buscaParteC';
// parte (c): fim

const APP = RH.MENSAGENS_APP_RH_D;
const POR_GRUPO = RH.LIMITES_BUSCA_RH.porGrupo;

/**
 * A consulta de um grupo: o termo como veio (aparado), o LIKE literal (curingas
 * escapados) e as chaves da pessoa (o destino de um item pode depender delas).
 */
type ConsultaDoGrupo = (
  db: Db,
  termo: string,
  like: string,
  pode: (chave: string) => Promise<boolean>,
) => Promise<RH.ItemBusca[]>;

/** Sem acento e em minúsculas: a comparação aproximada da collation utf8mb4_unicode_ci. */
const comparavel = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();

/**
 * O registro dos grupos: os desta parte e, no bloco "parte (c)", o dos
 * candidatos (nome; subtítulo vaga · status; sem e-mail no JSON nem como
 * critério; buscaParteC.ts, §12.2).
 */
export const CONSULTAS_BUSCA: Partial<Record<string, ConsultaDoGrupo>> = {
  // parte (c): início
  async candidatos(db, _termo, like, podeChave) {
    return buscarCandidatos(db, like, podeChave);
  },
  // parte (c): fim
  /** Funcionários (employees.view): pelo nome ou pelo CPF com os 11 dígitos; subtítulo cargo · setor. */
  async funcionarios(db, termo, like) {
    const digitos = termo.replace(/\D+/g, '');
    const cpfExato = digitos.length === 11 && /^[\d.\-\s]+$/.test(termo) ? digitos : '';
    const l = linhas<{ id: number; full_name: string; cargo: string | null; departamento: string | null }>(
      await db.execute(sql`
        SELECT e.id, e.full_name, j.title AS cargo, d.name AS departamento
          FROM rh_employees e
          LEFT JOIN rh_job_positions j ON j.id = e.job_position_id
          LEFT JOIN rh_departments d ON d.id = e.department_id
         WHERE e.full_name LIKE ${like}
            OR (${cpfExato} <> '' AND REPLACE(REPLACE(e.cpf, '.', ''), '-', '') = ${cpfExato})
         ORDER BY e.full_name
         LIMIT ${POR_GRUPO}`),
    );
    return l.map((r) => ({
      titulo: r.full_name,
      subtitulo: [r.cargo, r.departamento].filter((x): x is string => !!x).join(' · '),
      url: `/rh/funcionarios/${Number(r.id)}`,
    }));
  },
  /** Vencimentos (expirations.view): pelo título ou pelo nome; "funcionário · vence em dd/mm/aaaa". */
  async vencimentos(db, _termo, like) {
    const l = linhas<{ id: number; title: string; expiry_date: string; employee_name: string }>(
      await db.execute(sql`
        SELECT ex.id, ex.title, ex.expiry_date, e.full_name AS employee_name
          FROM rh_expirations ex JOIN rh_employees e ON ex.employee_id = e.id
         WHERE ex.title LIKE ${like} OR e.full_name LIKE ${like}
         ORDER BY ex.expiry_date
         LIMIT ${POR_GRUPO}`),
    );
    return l.map((r) => ({
      titulo: r.title,
      subtitulo: `${r.employee_name} · vence em ${formatarDataPhp(r.expiry_date)}`,
      url: `/rh/vencimentos/${Number(r.id)}`,
    }));
  },
  /**
   * Agenda (schedules.view): pelo título ou pela descrição; "data hora ·
   * funcionário". XR323: a descrição conta sem o CID que o PHP grava no
   * retorno do atestado (a agenda do app não o mostra, XR29/RHB33) — senão a
   * busca serviria para descobrir o CID de alguém.
   */
  async agenda(db, termo, like) {
    const l = linhas<{
      id: number;
      title: string;
      description: string | null;
      event_date: string;
      event_time: string | null;
      employee_name: string | null;
      pelo_titulo: number;
    }>(
      await db.execute(sql`
        SELECT s.id, s.title, s.description, s.event_date, s.event_time, e.full_name AS employee_name,
               s.title LIKE ${like} AS pelo_titulo
          FROM rh_schedules s LEFT JOIN rh_employees e ON s.employee_id = e.id
         WHERE s.title LIKE ${like} OR s.description LIKE ${like}
         ORDER BY s.event_date DESC
         LIMIT ${POR_GRUPO * 10}`),
    );
    const alvo = comparavel(termo);
    return l
      .filter((r) => {
        if (Number(r.pelo_titulo) === 1) return true;
        const semCid = descricaoSemCid(r.title, r.description);
        return semCid === r.description || comparavel(semCid ?? '').includes(alvo);
      })
      .slice(0, POR_GRUPO)
      .map((r) => ({
        titulo: r.title,
        subtitulo:
          formatarDataPhp(r.event_date) +
          (r.event_time ? ` ${r.event_time.slice(0, 5)}` : '') +
          (r.employee_name ? ` · ${r.employee_name}` : ''),
        url: `/rh/agenda/${Number(r.id)}`,
      }));
  },
};

/** As chaves que liberam a busca: as dos grupos registrados (basta uma). */
export const PERM_DA_BUSCA = [
  ...new Set(
    (RH.GRUPOS_BUSCA_RH as readonly RH.GrupoBuscaRh[])
      .filter((g) => CONSULTAS_BUSCA[g.id])
      .flatMap((g) => g.perms.map((p) => `rh:${p}` as PermKey)),
  ),
];

/** O corpo: o termo (a guarda de tamanho antes de aparar; o teto de 100 vem depois). */
const CorpoDaBusca = z.strictObject({ termo: z.string().max(RH.LIMITES_BUSCA_RH.maximo * 4 + 64) });

export const rotasDaBusca: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;

  // ---------------------------------------------------------------- busca (RHD45; DR309)
  app.post('/busca', { config: { perm: PERM_DA_BUSCA } }, async (req, reply) => {
    const lido = CorpoDaBusca.safeParse(req.body ?? {});
    if (!lido.success) return recusar(reply, APP.termoDaBusca, 422, ['termo']);
    const termo = lido.data.termo.trim();
    const tamanho = [...termo].length;
    // mb_strlen($term) < 2: grupos vazios, como o PHP (não é erro).
    if (tamanho < RH.LIMITES_BUSCA_RH.minimo) return { grupos: [], termo } satisfies RH.BuscaResposta;
    if (tamanho > RH.LIMITES_BUSCA_RH.maximo) return recusar(reply, APP.termoDaBusca, 422, ['termo']);
    const like = likeContendo(termo);
    const grupos: RH.BuscaResposta['grupos'] = [];
    for (const g of RH.GRUPOS_BUSCA_RH as readonly RH.GrupoBuscaRh[]) {
      const consulta = CONSULTAS_BUSCA[g.id];
      if (!consulta) continue;
      let pode1 = false;
      for (const p of g.perms) if (await pode(req, p)) pode1 = true;
      if (!pode1) continue;
      const itens = await consulta(db, termo, like, (chave) => pode(req, chave));
      if (itens.length > 0) grupos.push({ id: g.id, rotulo: g.rotulo, icone: g.icone, itens });
    }
    return { grupos, termo } satisfies RH.BuscaResposta;
  });
};
