/**
 * Os passos da parte (c) na rh-rotina (docs/porte-rh-parte-c.md §3.6), num
 * bloco próprio no começo, nesta ordem: `canal` (as notificações da comissão
 * das horas cheias encerradas, por notificarCanalDaHora; DR219, XR203) e
 * `aniversarios` (o check_birthdays.php; RHC82, DR212). A ordem final, com a
 * (b): canal → aniversarios → vencimentos (b) → vacinas (b) → limpeza (a).
 *
 * Saída e registro só com contagens; a falha de um passo vira o nome fixo em
 * `comErro` (nunca a mensagem do banco, XR222) e não impede os seguintes.
 */
import { PERFIL_RH, destinoDoEnvio, raizesDaConfig } from '../../nucleo/arquivos';
import type { ContextoTarefa } from '../../nucleo/tarefas/tipos';
import { passoAniversarios } from './aniversariantes';
import { passoCanal } from './canal';
import { SUBPASTAS_PARTE_C } from './arquivosParteC';

export interface ResultadoDaParteC {
  contagens: Record<string, number>;
  comErro: string[];
}

/** O erro (mysql2 ou Drizzle) é a falta de privilégio na tabela ou na coluna (1142, 1143)? */
function semPrivilegio(erro: unknown): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const n = (atual as { errno?: unknown }).errno;
    if (n === 1142 || n === 1143) return true;
    atual = (atual as { cause?: unknown }).cause;
  }
  return false;
}

export async function passosDaParteC(ctx: ContextoTarefa): Promise<ResultadoDaParteC> {
  const r: ResultadoDaParteC = { contagens: {}, comErro: [] };
  const db = ctx.banco.db;
  if (!ctx.parar.aborted) {
    try {
      const pastaDenuncias =
        destinoDoEnvio(PERFIL_RH, raizesDaConfig(ctx.config), { sub: SUBPASTAS_PARTE_C.denuncia })?.pasta ??
        null;
      const canal = await passoCanal({ db, config: ctx.config, simular: ctx.simular, pastaDenuncias });
      Object.assign(r.contagens, canal);
      // Anexo da denúncia que a pasta recusou: nunca em silêncio (a rodada sai com falha).
      if ((canal.canalAnexosSemAcesso ?? 0) > 0) r.comErro.push('canalAnexos');
    } catch (e) {
      // Sem os privilégios do canal (as linhas de rh_complaint* do
      // webapp-privilegios.txt, desde a etapa Deploy da parte c, ainda não
      // aplicadas no banco): conta e segue, sem derrubar a rotina; qualquer
      // outro erro é falha do passo.
      if (semPrivilegio(e)) r.contagens.canalSemAcesso = 1;
      else r.comErro.push('canal');
    }
  }
  if (!ctx.parar.aborted) {
    try {
      Object.assign(r.contagens, await passoAniversarios({ db, simular: ctx.simular }));
    } catch {
      r.comErro.push('aniversarios');
    }
  }
  const c = r.contagens;
  // carga1-07: as contagens são só das horas tratadas nesta rodada (as novas).
  ctx.linha(
    `canal: ${c.canalDenuncias ?? 0} denúncia(s), ${c.canalRespostas ?? 0} resposta(s), ` +
      `${c.canalNotificacoes ?? 0} notificação(ões), ${c.canalAnexos ?? 0} anexo(s)`,
  );
  ctx.linha(
    `aniversarios: ${c.aniversariantes ?? 0} aniversariante(s), ${c.avisosAniversario ?? 0} aviso(s)`,
  );
  return r;
}
