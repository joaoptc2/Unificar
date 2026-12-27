/**
 * O grupo "Candidatos" da busca global do RH (docs/porte-rh-parte-d.md §12.2;
 * C/SearchController.php:106-125), registrado em CONSULTAS_BUSCA (busca.ts)
 * num bloco "parte (c)". Libera com recruitment.view ou talent_pool.view
 * (RH.GRUPOS_BUSCA_RH).
 *
 * - Critério: só o nome (o PHP achava também pelo e-mail; XR309 da parte d:
 *   nem critério nem resultado). Os mais recentes primeiro, até 5.
 * - Item: o nome; o subtítulo "vaga · Status" (`ucfirst`, `_` → espaço).
 * - Destino (XR329): o PHP levava sempre à ficha do banco de talentos, que
 *   o app só abre para quem tem talent_pool.view e para o candidato que está
 *   no banco. Senão, o processo seletivo da vaga (recruitment.view), ou a
 *   lista de onde a pessoa pode chegar. Nunca um destino que daria 403/404.
 */
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { candidatosDaBusca, rotuloDaSituacao } from './recrutamento';

export async function buscarCandidatos(
  db: Db,
  like: string,
  pode: (chave: string) => Promise<boolean>,
): Promise<RH.ItemBusca[]> {
  const banco = await pode('talent_pool.view');
  const processo = await pode('recruitment.view');
  const l = await candidatosDaBusca(db, like, RH.LIMITES_BUSCA_RH.porGrupo);
  return l.map((c) => ({
    titulo: c.nome,
    subtitulo: (c.vaga ? `${c.vaga} · ` : '') + rotuloDaSituacao(c.status),
    url:
      banco && c.noBanco
        ? `/rh/banco-de-talentos/${c.id}`
        : processo && c.vagaId
          ? `/rh/recrutamento/${c.vagaId}`
          : processo
            ? '/rh/recrutamento'
            : '/rh/banco-de-talentos',
  }));
}
