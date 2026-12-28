/**
 * Contratos das notificações do portal (tabela notifications, todos os
 * módulos): o sino do topo, a tela geral, a abertura e o `notificar` que os
 * módulos chamam. Requisitos NC1–NC16 e decisões §4.6–§4.7 de
 * docs/porte-nucleo.md.
 */
import { z } from 'zod';
import { inteiroPhp } from '../intranet/comum';
import { DataHoraIso, type DataHoraBanco } from './comum';

/**
 * Tamanhos das colunas de notifications (NC1); o `notificar` confere antes de
 * gravar (XN17). Tipo, título e link contam caracteres como a coluna utf8mb4
 * e as funções mb_* do PHP: o `.max()` do zod 4.6 mede texto em pontos de
 * código, não em unidades UTF-16 (um emoji conta 1). O teste do contrato
 * (rv7a-01) prende isso, caso uma troca do zod mude a conta.
 */
export const LIMITES_NOTIFICACAO = {
  modulo: 40,
  tipo: 60,
  titulo: 190,
  link: 255,
  /** TEXT: 65 535 bytes em UTF-8. */
  mensagemBytes: 65_535,
} as const;

/** Quantas o sino traz (N/Layout.php e o feed) e quantas a tela geral mostra (NC4). */
export const ULTIMAS_DO_SINO = 10;
export const ULTIMAS_DA_TELA_GERAL = 200;

const bytesUtf8 = (texto: string): number => new TextEncoder().encode(texto).length;
const semQuebra = (texto: string): boolean => !/[\r\n\0]/.test(texto);

/**
 * Link no formato que o PHP grava (NC16): `index.php?...`, relativo. O app
 * novo grava sempre assim e traduz na hora de mostrar (NC60–NC64): é o
 * padrão aplicado desde a decisão de 23/12/2026 (o R1 abolido; virada.md
 * DV36). Só a contingência R2 até D+1 volta ao PHP, e ela restaura o retrato,
 * então o formato não precisa mais servir ao sino do PHP. Gravar a rota nova
 * é opção (plano §4.3); quem a adotar troca, no mesmo commit, a régua do
 * canal de denúncias (LINK_DO_CANAL, criterioDoCanal/DO_CANAL,
 * ehNotificacaoDoCanal) e os testes do anonimato do sino.
 */
export const LinkFormatoAntigo = z
  .string()
  .max(LIMITES_NOTIFICACAO.link)
  .regex(/^index\.php(?:\?[^\s#]*)?(?:#[A-Za-z0-9_-]*)?$/);
export type LinkFormatoAntigo = z.infer<typeof LinkFormatoAntigo>;

/** Os campos de uma notificação nova, iguais para todos os destinatários. */
const camposDaNotificacao = {
  destinatarios: z.array(z.number().int().positive().max(4294967295)).min(1),
  tipo: z.string().max(LIMITES_NOTIFICACAO.tipo).nullable().default(null),
  titulo: z.string().min(1).max(LIMITES_NOTIFICACAO.titulo).refine(semQuebra),
  mensagem: z
    .string()
    .refine((m) => bytesUtf8(m) <= LIMITES_NOTIFICACAO.mensagemBytes)
    .nullable()
    .default(null),
};

/**
 * Entrada do `notificar` (apps/api/src/nucleo/notificacoes.ts): o mesmo para
 * todos os destinatários. Fora destes limites é erro de programação do
 * módulo que chama, antes de gravar qualquer linha (XN17).
 *
 * Nunca uma notificação do canal de denúncias (seg2-01): gravada na hora da
 * denúncia, ela consome ids do AUTO_INCREMENT global naquele instante, e as
 * notificações comuns da mesma pessoa (id e segundo exato) situam a denúncia
 * em segundos, mesmo com a hora truncada e o id opaco. As do canal só entram
 * por `NotificacoesDoCanalDaHora` (a gravação da hora cheia, §4.7). Chave
 * desconhecida (o antigo `canalDeDenuncias`) também é recusada.
 */
export const NotificacaoNova = z
  .strictObject({
    ...camposDaNotificacao,
    modulo: z
      .string()
      .min(1)
      .max(LIMITES_NOTIFICACAO.modulo)
      .regex(/^[a-z0-9_-]+$/),
    link: LinkFormatoAntigo.nullable().default(null),
  })
  .refine((e) => !ehNotificacaoDoCanal({ modulo: e.modulo, link: e.link }), {
    message: 'notificação do canal de denúncias só pela gravação da hora cheia (seg2-01)',
    path: ['link'],
  });
export type NotificacaoNova = z.input<typeof NotificacaoNova>;

/** Uma hora cheia no formato do banco ("2026-12-12 14:00:00"). */
export const HoraCheiaBanco = z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:00:00$/);
export type HoraCheiaBanco = z.infer<typeof HoraCheiaBanco>;

/**
 * Entrada da gravação das notificações do canal de denúncias (seg2-01;
 * `notificarCanalDaHora`, apps/api/src/nucleo/notificacoes.ts): as da
 * **hora cheia já encerrada** `hora` — as denúncias e respostas daquela
 * hora —, gravadas de uma vez pela tarefa da hora cheia do porte do RH
 * (etapa 6), com `created_at = hora`. A linha já nasce visível (XN4: a
 * partir da hora cheia seguinte à gravada), então os ids do AUTO_INCREMENT
 * são consumidos no MESMO instante em que ela aparece: a posição entre as
 * comuns da pessoa diz quando a tarefa rodou, nunca quando a denúncia foi
 * feita. Módulo sempre `rh`; o link, o da tela da comissão (NC15).
 */
export const NotificacoesDoCanalDaHora = z.strictObject({
  hora: HoraCheiaBanco,
  notificacoes: z
    .array(
      z.strictObject({
        ...camposDaNotificacao,
        link: LinkFormatoAntigo.refine((l) => ehNotificacaoDoCanal({ modulo: 'rh', link: l })),
      }),
    )
    .min(1),
});
export type NotificacoesDoCanalDaHora = z.input<typeof NotificacoesDoCanalDaHora>;

/** O início do link das notificações do canal de denúncias (NC15). */
export const LINK_DO_CANAL = 'index.php?m=rh&page=complaints';

/** strtolower() do PHP 8 (só A–Z): o roteador do PHP lê `m` e `page` assim. */
const minusculasAscii = (v: string): string => v.replace(/[A-Z]/g, (c) => c.toLowerCase());

/**
 * "É do canal de denúncias" (§4.7): módulo `rh` e link da tela da comissão,
 * no formato que o PHP grava (NC15). Sobra de cuidado é melhor que falta:
 * qualquer link que comece pela tela das denúncias conta, e sem diferenciar
 * maiúsculas (o roteador do PHP passa `m` e `page` para minúsculas, e as
 * colunas são `utf8mb4_unicode_ci`); o módulo vale aparado à direita, como o
 * PAD SPACE do banco (vc-seg-02).
 *
 * Esta é a régua da ENTRADA (os contratos de gravação). Quem decide sobre uma
 * linha JÁ GRAVADA é o SQL (`DO_CANAL`, apps/api/src/nucleo/notificacoes.ts),
 * com a collation da coluna — que também iguala acentos e formas largas — e
 * a tela recebe a decisão dele; o `notificar` do Node confere no banco também
 * (a mesma expressão), para nunca gravar com o segundo exato uma linha que a
 * leitura trataria como do canal.
 */
export function ehNotificacaoDoCanal(n: { modulo: string | null; link: string | null }): boolean {
  return (
    minusculasAscii((n.modulo ?? '').replace(/ +$/, '')) === 'rh' &&
    minusculasAscii((n.link ?? '').slice(0, LINK_DO_CANAL.length)) === LINK_DO_CANAL
  );
}

/**
 * A partir de quando uma notificação do canal pode aparecer (XN4): a hora
 * cheia seguinte à gravada ("2026-12-12 14:00:00" ou "14:37:12" →
 * "2026-12-12 15:00:00"). Conta sobre o texto do banco, sem fuso: o banco
 * e a comparação ficam em -03:00.
 */
export function entregaDoCanal(criadaEm: DataHoraBanco): DataHoraBanco {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):/.exec(criadaEm);
  if (!m) throw new Error('data fora do formato do banco');
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) + 1);
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00:00`;
}

/**
 * Intervalos do sino em segundos (NC6, N/Notifications.php:52-58), a partir
 * dos valores crus de `settings` (undefined = ausente ou nulo → padrão):
 * aba visível presa em 2..120 (texto vale 0 → 2); escondida em 10..600, com
 * 0 valendo o padrão 20.
 */
export function intervalosDoSino(
  ativoCru: string | undefined,
  ocultoCru: string | undefined,
): { ativo: number; oculto: number } {
  const ativo = inteiroPhp(ativoCru ?? '5');
  const oculto = inteiroPhp(ocultoCru ?? '20');
  return {
    ativo: Math.max(2, Math.min(120, ativo)),
    oculto: Math.max(10, Math.min(600, oculto === 0 ? 20 : oculto)),
  };
}

/** Cadência do poller da tela (NC13, assets/core/app.js:74-205). */
export const POLLER_DO_SINO = {
  partidaAtivoMs: 5000,
  partidaOcultoMs: 20000,
  minimoAtivoMs: 2000,
  minimoOcultoMs: 5000,
  recuoTetoMs: 120_000,
  recuoMaxFalhas: 5,
  avisosPorResposta: 3,
  avisoDuracaoMs: 8000,
  avisoTransicaoMs: 300,
} as const;

/** Espera até o próximo pedido: o intervalo da aba, dobrado a cada falha seguida (até 2 min). */
export function esperaDoPoller(baseMs: number, falhas: number): number {
  return falhas > 0 ? Math.min(baseMs * 2 ** falhas, POLLER_DO_SINO.recuoTetoMs) : baseMs;
}

/**
 * O id de uma notificação como a tela recebe e devolve (abrir, marcar): o do
 * banco (positivo) ou, nas do canal de denúncias, um id opaco negativo (XN21)
 * — o do banco, AUTO_INCREMENT global, diria entre quais notificações comuns
 * ela foi gravada.
 */
export const IdNotificacaoDaTela = z
  .number()
  .int()
  .min(-Number.MAX_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER)
  .refine((v) => v !== 0);

/**
 * Uma notificação como a tela recebe (o publicRow do PHP, NC5): só os campos
 * que a tela usa; nulos viram ''. O link cru gravado não sai do servidor:
 * vai o destino traduzido, ou nulo quando não há rota interna (XN5). A do
 * canal vem com o id opaco e a hora cheia (XN21).
 */
export const ItemNotificacao = z.object({
  id: IdNotificacaoDaTela,
  titulo: z.string(),
  mensagem: z.string(),
  modulo: z.string(),
  tipo: z.string(),
  lida: z.boolean(),
  em: DataHoraIso,
  destino: z.string().nullable(),
});
export type ItemNotificacao = z.infer<typeof ItemNotificacao>;

/** ?desde=<id>: texto lido com (int) e max(0) no servidor, como o since do PHP. */
export const ConsultaFeed = z.object({
  desde: z.string().max(32).default('0'),
});
export type ConsultaFeed = z.input<typeof ConsultaFeed>;

/**
 * Resposta do feed (NC5): não lidas de todos os módulos, as 10 últimas, o
 * maior id entre elas, as que chegaram depois de `desde` (nunca as do canal
 * de denúncias, XN4) e os intervalos do sino.
 *
 * `semAviso`: os ids, entre os `itens`, que a tela nunca anuncia (as do canal
 * de denúncias, XN4). O sino calcula as novidades no navegador, como o
 * app.js do PHP (NC13: com a caixa vazia na primeira carga, `desde` fica 0 e
 * o servidor não manda `novas`), e o link cru não chega à tela (XN5): sem
 * esta lista, uma notificação do canal que fica visível na hora cheia viraria
 * aviso de canto.
 */
export const FeedNotificacoes = z.object({
  naoLidas: z.number().int().nonnegative(),
  ultimoId: z.number().int().nonnegative(),
  itens: z.array(ItemNotificacao).max(ULTIMAS_DO_SINO),
  novas: z.array(ItemNotificacao).max(ULTIMAS_DO_SINO),
  semAviso: z.array(IdNotificacaoDaTela).max(ULTIMAS_DO_SINO),
  intervalos: z.object({
    ativo: z.number().int().min(2).max(120),
    oculto: z.number().int().min(10).max(600),
  }),
});
export type FeedNotificacoes = z.infer<typeof FeedNotificacoes>;

/** Contagem (NC10) e resposta de marcar como lida (NC7). */
export const ContagemNaoLidas = z.object({
  naoLidas: z.number().int().nonnegative(),
});
export type ContagemNaoLidas = z.infer<typeof ContagemNaoLidas>;

/** Tela geral (NC11): as 200 últimas. */
export const ListaNotificacoesGeral = z.object({
  itens: z.array(ItemNotificacao).max(ULTIMAS_DA_TELA_GERAL),
});
export type ListaNotificacoesGeral = z.infer<typeof ListaNotificacoesGeral>;

/**
 * Abrir (NC9, XN1): marca como lida e devolve o destino traduzido; nulo
 * quando a notificação não tem link ou o link não tem rota interna (a tela
 * fica na lista com o aviso).
 */
export const AberturaNotificacao = z.object({
  destino: z.string().nullable(),
  naoLidas: z.number().int().nonnegative(),
});
export type AberturaNotificacao = z.infer<typeof AberturaNotificacao>;

/** :id de uma notificação (BIGINT; o PHP lê com (int)) ou o id opaco de uma do canal (XN21). */
export const ParamIdNotificacao = z.object({
  id: z.coerce.number().pipe(IdNotificacaoDaTela),
});
export type ParamIdNotificacao = z.infer<typeof ParamIdNotificacao>;
