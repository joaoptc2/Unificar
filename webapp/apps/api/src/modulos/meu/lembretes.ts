/**
 * Tarefa `meu-lembretes` (docs/porte-meu-espaco.md MS33, DMS1, XMS15): o
 * lembrete da agenda vira um aviso no sino do dono quando `lembrete_em`
 * chega (o PHP gravava o lembrete e nunca o lia, PDMS7).
 *
 * Executor único (o do núcleo, com a trava da tarefa e o GET_LOCK do
 * executor), a cada 5 minutos. A janela é meio aberta, (marca, agora], com a
 * marca d'água `meu.lembretes.ate` gravada NA MESMA TRANSAÇÃO dos avisos:
 * cada horário de lembrete entra numa janela só — nunca repetido, nunca
 * perdido por uma rodada que caiu no meio. Depois de uma parada longa a
 * janela começa no máximo 24 horas atrás (não despeja um dia inteiro de
 * lembretes vencidos). Relógio de parede de São Paulo (MS4), como as
 * colunas DATETIME do módulo.
 *
 * Saída, journal e registro só com contagens (decisão de 23/12): nunca
 * título, local ou nome.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { gravarConfiguracao, lerConfiguracao, tabelaDeConfiguracoes } from '../../nucleo/settings';
import type { DeclaracaoTarefa } from '../../nucleo/tarefas/tipos';
import { avisar, comoDb, linhas, linkMeu } from './comum';

export const NOME_TAREFA_LEMBRETES = 'meu-lembretes';
export const CHAVE_MARCA_LEMBRETES = 'meu.lembretes.ate';
/** A cada 5 minutos (OnCalendar do systemd). */
export const AGENDA_LEMBRETES = '*:0/5';
/** Janela máxima depois de uma parada (minutos). */
export const JANELA_MAXIMA_MIN = 24 * 60;
/** Primeira rodada: olha só os últimos 5 minutos. */
export const JANELA_INICIAL_MIN = 5;

const DATA_HORA = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function menosMinutos(dataHora: string, minutos: number): string {
  const t = new Date(`${dataHora.replace(' ', 'T')}Z`);
  t.setUTCMinutes(t.getUTCMinutes() - minutos);
  return t.toISOString().slice(0, 19).replace('T', ' ');
}

interface LinhaLembrete {
  id: number;
  user_id: number;
  titulo: string;
  local: string | null;
  inicio: string;
  dia_inteiro: number;
  ativo: number | null;
}

/** "Lembrete: TÍTULO", "HH:MM · local" ou "Dia inteiro · local" (MS33). */
export function textoDoLembrete(e: {
  titulo: string;
  local: string | null;
  inicio: string;
  diaInteiro: boolean;
}) {
  const quando = e.diaInteiro ? 'Dia inteiro' : e.inicio.slice(11, 16);
  return {
    titulo: `Lembrete: ${e.titulo}`,
    mensagem: e.local !== null && e.local !== '' ? `${quando} · ${e.local}` : quando,
    link: linkMeu({ page: 'agenda', vista: 'semana', ref: e.inicio.slice(0, 10) }),
  };
}

/** Uma rodada: devolve as contagens (avisos gravados e compromissos na janela). */
export async function rodarLembretes(
  db: Db,
  opcoes: { agora: Date; simular: boolean; tabela: string },
): Promise<{ avisos: number; compromissos: number }> {
  const ate = agoraSaoPaulo(opcoes.agora);
  const piso = menosMinutos(ate, JANELA_MAXIMA_MIN);
  const marca = await lerConfiguracao(db, CHAVE_MARCA_LEMBRETES);
  let de = marca !== undefined && DATA_HORA.test(marca) ? marca : menosMinutos(ate, JANELA_INICIAL_MIN);
  if (de < piso) de = piso;
  if (de >= ate) return { avisos: 0, compromissos: 0 };

  const executar = async (t: Db) => {
    const lista = linhas<LinhaLembrete>(
      await t.execute(sql`
        SELECT e.id, e.user_id, e.titulo, e.local, e.inicio, e.dia_inteiro, u.active AS ativo
          FROM meu_eventos e LEFT JOIN users u ON u.id = e.user_id
         WHERE e.lembrete_em IS NOT NULL AND e.lembrete_em > ${de} AND e.lembrete_em <= ${ate}
         ORDER BY e.lembrete_em, e.id`),
    );
    let avisos = 0;
    for (const e of lista) {
      if (Number(e.ativo) !== 1) continue; // conta desativada não recebe aviso
      if (!opcoes.simular) {
        const txt = textoDoLembrete({
          titulo: e.titulo,
          local: e.local,
          inicio: e.inicio,
          diaInteiro: Number(e.dia_inteiro) === 1,
        });
        await avisar(t, { para: Number(e.user_id), tipo: 'lembrete', ...txt });
      }
      avisos++;
    }
    if (!opcoes.simular) await gravarConfiguracao(t, CHAVE_MARCA_LEMBRETES, ate, opcoes.tabela);
    return { avisos, compromissos: lista.length };
  };
  if (opcoes.simular) return executar(db);
  return db.transaction(async (tx) => executar(comoDb(tx)));
}

export function tarefaDeLembretes(relogio: () => Date = () => new Date()): DeclaracaoTarefa {
  return {
    nome: NOME_TAREFA_LEMBRETES,
    agenda: AGENDA_LEMBRETES,
    async executar(ctx) {
      const r = await rodarLembretes(ctx.banco.db, {
        agora: relogio(),
        simular: ctx.simular,
        tabela: tabelaDeConfiguracoes(ctx.config),
      });
      return { situacao: 'ok', motivo: null, contagens: r };
    },
  };
}
