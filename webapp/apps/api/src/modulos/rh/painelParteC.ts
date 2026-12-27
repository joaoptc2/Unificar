/**
 * Os blocos da parte (c) no painel do RH (docs/porte-rh-parte-d.md §12.2;
 * C/DashboardController.php:30-90, V/dashboard/index.php:49-60, :84-92,
 * :196-262). Registrados em CARREGADORES_PAINEL (painel.ts) num bloco
 * "parte (c)"; a política de cache de cada um está em RH.BLOCOS_PAINEL_RH:
 *
 * - `vagas_abertas` (comum): COUNT das vagas `aberta` (recrutamento.ts);
 * - `candidatos_por_status` (comum): Candidate::countByStatus com o rótulo
 *   do gráfico (recrutamento.ts);
 * - `aniversariantes` (comum): Employee::birthdaysInMonth — os ativos com
 *   nascimento no mês, por dia, até 10; o valor leva só o nome, o DIA e o
 *   setor (nunca o ano). O "Hoje!" a tela calcula pelo dia de hoje;
 * - `denuncias_abertas` (usuario, só com complaints.view): Complaint::openCount
 *   (canal.ts devolve só a contagem); nunca vai ao cache e não deixa rastro de
 *   quem viu (nenhuma auditoria nem log).
 *
 * Cache (DR308): como no PHP, as gravações de vagas, candidatos e denúncias
 * NÃO apagam o cache do painel (FileCache::forget só nas gravações de
 * funcionários, atestados e vacinas); vagas e candidatos podem levar até
 * 300 s para aparecer, como lá. As denúncias saem frescas a cada pedido, e os
 * aniversariantes mudam com o cadastro do funcionário, que já apaga o cache
 * (esquecerPainel). Só contagens no log.
 */
import { aniversariantesDoMes } from './aniversariantes';
import { contarDenunciasEmAberto } from './canal';
import { candidatosPorStatus, contarVagasAbertas } from './recrutamento';
import type { ContextoDoPainel } from './painel';
import type { RH } from '@unificar/shared';

/** Até 10 aniversariantes no painel (Employee::birthdaysInMonth, LIMIT 10). */
export const TETO_ANIVERSARIANTES_PAINEL = 10;

export const CARREGADORES_PAINEL_PARTE_C = {
  async vagas_abertas({ db }: ContextoDoPainel): Promise<number> {
    return contarVagasAbertas(db);
  },
  async denuncias_abertas({ db }: ContextoDoPainel): Promise<number> {
    return contarDenunciasEmAberto(db);
  },
  async aniversariantes({ db, dia }: ContextoDoPainel): Promise<RH.BlocosDoPainel['aniversariantes'] & {}> {
    const mes = Number(dia.slice(5, 7));
    const l = await aniversariantesDoMes(db, mes, 0);
    return l.slice(0, TETO_ANIVERSARIANTES_PAINEL).map((a) => ({
      nome: a.full_name,
      dia: a.birth_day,
      departamento: a.department_name,
    }));
  },
  async candidatos_por_status({
    db,
  }: ContextoDoPainel): Promise<RH.BlocosDoPainel['candidatos_por_status'] & {}> {
    return candidatosPorStatus(db);
  },
};
