/**
 * Estado do canal aberto na tela do chat: as mensagens (as do servidor por
 * id, as que a pessoa acabou de enviar no fim, até a confirmação), o cursor
 * do polling e o desvio entre o relógio do banco e o do navegador.
 *
 * O cursor do polling (`cursor`) é o maior id que veio do SERVIDOR (abrir,
 * polling, anteriores) — nunca o id da própria mensagem enviada. No chat.js
 * o envio adiantava o lastMessageId para o id da mensagem nova, e a mensagem
 * de outra pessoa gravada entre o último polling e o envio (id menor) nunca
 * aparecia até recarregar a página (PDC19).
 */
import type { Chat } from '@unificar/shared';
import { msDoBanco } from './comum';

export type MensagemTela = Chat.MensagemChat & {
  /** Enviada e ainda sem a resposta do servidor (id negativo). */
  pendente?: boolean;
  /** O envio falhou: o texto do erro (a mensagem fica com "Reenviar"). */
  falha?: string;
  /** O texto e o anexo para reenviar. */
  reenvio?: { conteudo: string; arquivo: File | null };
};

export interface EstadoCanal {
  id: number;
  canal: Chat.CanalDaLista;
  mensagens: MensagemTela[];
  temMais: boolean;
  membros: Chat.MembroCanal[];
  quantosMembros: number;
  fixadas: number;
  podeGerir: boolean;
  exclusao: Chat.AbrirCanalResposta['exclusao'];
  digitando: Chat.PollingResposta['digitando'];
  cursor: number;
  desde: string;
  /** relógio do banco − relógio do navegador, em ms (a janela de exclusão). */
  desvio: number;
}

export type Acao =
  | { tipo: 'aberto'; r: Chat.AbrirCanalResposta; agora: number }
  | { tipo: 'polling'; r: Chat.PollingResposta; agora: number }
  | { tipo: 'anteriores'; mensagens: Chat.MensagemChat[]; temMais: boolean }
  | { tipo: 'local'; m: MensagemTela }
  | { tipo: 'confirmada'; idLocal: number; m: Chat.MensagemChat }
  | { tipo: 'falhou'; idLocal: number; erro: string }
  | { tipo: 'descartar'; id: number }
  | { tipo: 'editada'; id: number; conteudo: string }
  | { tipo: 'excluida'; id: number }
  | { tipo: 'fixada'; id: number; fixada: boolean; total: number }
  | { tipo: 'reacoes'; id: number; reacoes: Chat.Reacao[] }
  | { tipo: 'respostas'; id: number; mais: number }
  | { tipo: 'membros'; quantos: number }
  | { tipo: 'membroAdicionado' };

/** Põe a mensagem do servidor na posição do id, antes das pendentes do fim. */
function inserir(lista: MensagemTela[], m: MensagemTela): MensagemTela[] {
  if (lista.some((x) => x.id === m.id)) return lista;
  const saida = [...lista];
  let i = saida.length;
  while (i > 0) {
    const anterior = saida[i - 1]!;
    if (anterior.id > 0 && anterior.id < m.id) break;
    i--;
  }
  saida.splice(i, 0, m);
  return saida;
}

function maiorId(lista: readonly { id: number }[], piso: number): number {
  return lista.reduce((n, m) => (m.id > n ? m.id : n), piso);
}

function mudar(estado: EstadoCanal, id: number, f: (m: MensagemTela) => MensagemTela): EstadoCanal {
  return { ...estado, mensagens: estado.mensagens.map((m) => (m.id === id ? f(m) : m)) };
}

export function inicial(r: Chat.AbrirCanalResposta, agora: number): EstadoCanal {
  return {
    id: r.canal.id,
    canal: r.canal,
    mensagens: r.mensagens,
    temMais: r.temMais,
    membros: r.membros,
    quantosMembros: r.membros.length,
    fixadas: r.fixadas,
    podeGerir: r.podeGerir,
    exclusao: r.exclusao,
    digitando: [],
    cursor: maiorId(r.mensagens, 0),
    desde: r.sincronizadoEm,
    desvio: msDoBanco(r.sincronizadoEm) - agora,
  };
}

export function reduzir(estado: EstadoCanal | null, acao: Acao): EstadoCanal | null {
  if (acao.tipo === 'aberto') return inicial(acao.r, acao.agora);
  if (!estado) return estado;
  switch (acao.tipo) {
    case 'polling': {
      const { r } = acao;
      let mensagens = estado.mensagens;
      for (const m of r.novas) mensagens = inserir(mensagens, m);
      const alteradas = new Map(r.alteradas.map((a) => [a.id, a]));
      if (alteradas.size > 0) {
        mensagens = mensagens
          .filter((m) => !alteradas.get(m.id)?.excluida)
          .map((m) => {
            const a = alteradas.get(m.id);
            if (!a) return m;
            return {
              ...m,
              conteudo: a.conteudo,
              editada: a.editada,
              fixada: a.fixada,
              respostas: a.respostas,
              reacoes: r.reacoes[String(m.id)] ?? m.reacoes,
            };
          });
      }
      return {
        ...estado,
        mensagens,
        digitando: r.digitando,
        cursor: maiorId(r.novas, estado.cursor),
        desde: r.sincronizadoEm,
        desvio: msDoBanco(r.sincronizadoEm) - acao.agora,
      };
    }
    case 'anteriores': {
      const conhecidas = new Set(estado.mensagens.map((m) => m.id));
      const novas = acao.mensagens.filter((m) => !conhecidas.has(m.id));
      return {
        ...estado,
        mensagens: [...novas, ...estado.mensagens],
        temMais: acao.temMais,
        cursor: maiorId(novas, estado.cursor),
      };
    }
    case 'local':
      return { ...estado, mensagens: [...estado.mensagens, acao.m] };
    case 'confirmada': {
      const sem = estado.mensagens.filter((m) => m.id !== acao.idLocal);
      return { ...estado, mensagens: inserir(sem, acao.m) };
    }
    case 'falhou':
      return mudar(estado, acao.idLocal, (m) => ({ ...m, pendente: false, falha: acao.erro }));
    case 'descartar':
      return { ...estado, mensagens: estado.mensagens.filter((m) => m.id !== acao.id) };
    case 'editada':
      return mudar(estado, acao.id, (m) => ({ ...m, conteudo: acao.conteudo, editada: true }));
    case 'excluida':
      return { ...estado, mensagens: estado.mensagens.filter((m) => m.id !== acao.id) };
    case 'fixada':
      return { ...mudar(estado, acao.id, (m) => ({ ...m, fixada: acao.fixada })), fixadas: acao.total };
    case 'reacoes':
      return mudar(estado, acao.id, (m) => ({ ...m, reacoes: acao.reacoes }));
    case 'respostas':
      return mudar(estado, acao.id, (m) => ({ ...m, respostas: Math.max(0, m.respostas + acao.mais) }));
    case 'membros':
      return { ...estado, quantosMembros: acao.quantos };
    case 'membroAdicionado':
      return { ...estado, quantosMembros: estado.quantosMembros + 1 };
  }
}

/**
 * Segundos que ainda restam para excluir a mensagem (deleteSecondsLeft do
 * chat.js), medidos no relógio do banco: a recém-enviada (sem data do
 * servidor) conta como zero de idade.
 */
export function segundosParaExcluir(m: MensagemTela, janela: number, desvio: number, agora: number): number {
  if (janela <= 0) return 0;
  if (m.pendente || m.id < 0) return janela;
  const criada = msDoBanco(m.criadaEm);
  if (Number.isNaN(criada)) return janela;
  const idade = Math.floor((agora + desvio - criada) / 1000);
  return Math.max(0, janela - idade);
}
