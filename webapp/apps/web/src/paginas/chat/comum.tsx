/**
 * Peças comuns das telas da Comunicação (chat) — docs/porte-chat.md, §13:
 * a porta do módulo, o aviso curto do chat (o toast do chat.js), os formatos
 * de data, hora e tamanho do PHP e os endereços dos anexos e dos emojis.
 */
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { Chat } from '@unificar/shared';
import { PREFIXO_API } from '../../api';
import { PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeNo, temAcessoAo, type Pode } from '../../permissoes';

export const MC = Chat.MENSAGENS_CHAT;

/** Os textos da porta do portal (index.php), os mesmos dos outros módulos. */
export const TEXTOS_DA_PORTA = {
  desativado: 'Módulo não encontrado ou desativado.',
  semAcesso: 'Você não tem acesso a este módulo. Solicite ao administrador.',
  paginaNaoEncontrada: 'Página não encontrada no módulo Comunicação.',
} as const;

export interface ContextoChat extends ContextoShell {
  pode: Pode<'chat'>;
}

/**
 * Porta das telas do chat dentro do shell — o que o index.php da raiz faz
 * antes de entregar a página ao módulo: desativado → 404, sem nenhuma chave
 * do módulo → 403. Cada tela confere depois a chave da própria ação (o
 * core_require de cada controller).
 */
export function AreaDoChat() {
  const ctx = useOutletContext<ContextoShell>();
  const { me } = ctx;
  // O mesmo `pode` enquanto o /me for o mesmo: um `pode` novo a cada
  // desenho do shell reabria o canal (os efeitos dependem dele) e levava o
  // rascunho do compositor (web1-02).
  const pode = useMemo(() => podeNo(me, 'chat'), [me]);
  if (me.modulosDesativados.includes('chat'))
    return <PaginaDeErro status={404} mensagem={TEXTOS_DA_PORTA.desativado} />;
  if (!temAcessoAo(me, 'chat')) return <PaginaDeErro status={403} mensagem={TEXTOS_DA_PORTA.semAcesso} />;
  return (
    <>
      <Outlet context={{ ...ctx, pode } satisfies ContextoChat} />
      <AvisoDoChat />
    </>
  );
}

export function useChat(): ContextoChat {
  return useOutletContext<ContextoChat>();
}

/**
 * seg1-05: o estado de navegação que os links do próprio app põem em
 * /chat/direta/:id (busca, nova conversa, membros). Só com ele a tela abre
 * a conversa sozinha; um link de fora (outro site, o endereço antigo
 * traduzido, um favorito) pede a confirmação antes do POST — o estado da
 * história do navegador não vem de outra origem.
 */
export const ESTADO_DIRETA_INTERNA = { chatDiretaInterna: true } as const;
export function ehDiretaInterna(estado: unknown): boolean {
  return (
    typeof estado === 'object' &&
    estado !== null &&
    (estado as Record<string, unknown>).chatDiretaInterna === true
  );
}

/** Página desconhecida dentro do módulo (modules/chat/index.php:57). */
export function PaginaDesconhecidaDoChat() {
  return <PaginaDeErro status={404} mensagem={TEXTOS_DA_PORTA.paginaNaoEncontrada} />;
}

// ---------------------------------------------------------------------------
// O aviso curto do chat (ChatApp.toast): uma linha no pé da tela, 3 s.
// ---------------------------------------------------------------------------

interface EstadoAviso {
  texto: string;
  erro: boolean;
  visivel: boolean;
  n: number;
}
let aviso: EstadoAviso = { texto: '', erro: false, visivel: false, n: 0 };
const ouvintes = new Set<() => void>();
let relogio: ReturnType<typeof setTimeout> | undefined;

function publicar(novo: EstadoAviso): void {
  aviso = novo;
  for (const o of ouvintes) o();
}

/** ChatApp.toast(texto, erro). */
export function avisoDoChat(texto: string, erro = false): void {
  publicar({ texto, erro, visivel: true, n: aviso.n + 1 });
  clearTimeout(relogio);
  relogio = setTimeout(() => publicar({ ...aviso, visivel: false }), 3000);
}

function AvisoDoChat() {
  const a = useSyncExternalStore(
    (o) => {
      ouvintes.add(o);
      return () => ouvintes.delete(o);
    },
    () => aviso,
  );
  // Sair do módulo leva o aviso junto.
  useEffect(() => () => publicar({ ...aviso, visivel: false }), []);
  return (
    <div
      className={`chat-toast${a.erro ? ' error' : ''}${a.visivel ? ' show' : ''}`}
      role={a.erro ? 'alert' : 'status'}
      aria-live={a.erro ? 'assertive' : 'polite'}
      data-teste="aviso-do-chat"
    >
      {a.visivel ? a.texto : ''}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Formatos (iguais aos do PHP e do chat.js)
// ---------------------------------------------------------------------------

/** User::initials / ChatApp.initials: a primeira letra do primeiro e do último nome. */
export function iniciais(nome: string | null | undefined): string {
  const partes = (nome ?? '?').trim().split(/\s+/);
  const primeira = [...(partes[0] ?? '')][0] ?? '?';
  const ultima = partes.length > 1 ? ([...(partes[partes.length - 1] ?? '')][0] ?? '') : '';
  return (primeira + ultima).toLocaleUpperCase('pt-BR');
}

/** 'AAAA-MM-DD hh:mm:ss' (o relógio do banco, -03:00) → 'hh:mm', sem passar pelo fuso do navegador. */
export function horaDe(valor: string): string {
  return valor.slice(11, 16);
}

/** A chave do dia ('AAAA-MM-DD'). */
export function diaDe(valor: string): string {
  return valor.slice(0, 10);
}

/** Sanitize::formatDate: 'dd/mm/AAAA'. */
export function dataBr(valor: string): string {
  return `${valor.slice(8, 10)}/${valor.slice(5, 7)}/${valor.slice(0, 4)}`;
}

/** Sanitize::formatDateTime: 'dd/mm/AAAA hh:mm'. */
export function dataHoraBr(valor: string): string {
  return `${dataBr(valor)} ${horaDe(valor)}`;
}

/**
 * Milissegundos de uma data do banco, lida como se fosse UTC: serve só para
 * diferenças entre duas datas do mesmo relógio (o do banco), nunca para
 * mostrar.
 */
export function msDoBanco(valor: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(valor);
  if (!m) return Number.NaN;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
}

/** Upload::formatSize: B, KB, MB, GB com uma casa (o round do PHP). */
export function tamanhoEmTexto(bytes: number): string {
  const unidades = ['B', 'KB', 'MB', 'GB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < 3) {
    v /= 1024;
    i++;
  }
  return `${Math.round(v * 10) / 10} ${unidades[i]}`;
}

/** O tamanho do arquivo escolhido no compositor (showAttachPreview do chat.js). */
export function tamanhoDoEscolhido(bytes: number): string {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

/** O download do anexo: só pela API, a quem participa do canal (CH29). */
export function urlDoAnexo(id: number): string {
  return `${PREFIXO_API}/chat/anexos/${id}`;
}

/** O rótulo da presença (o seletor do próprio status e os títulos dos pontos). */
export const ROTULO_DA_PRESENCA: Record<Chat.Presenca, string> = {
  online: 'Disponível',
  away: 'Ausente',
  dnd: 'Não perturbe',
  offline: 'Offline',
};
