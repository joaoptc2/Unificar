/**
 * O conteúdo de uma mensagem desenhado pela tela (CH27, D3) — o
 * contentHtml do chat.js, sem HTML nenhum: o texto vira nós do React (o
 * React escapa tudo), linha a linha:
 *
 *  - "> " no começo da linha → citação;
 *  - http(s)://... → link (nova aba, sem o opener). D3 (padrão a confirmar
 *    pelo dono): o PHP embutia <img> para todo link terminado em extensão de
 *    imagem, o que avisava o servidor de fora (com o IP) de cada pessoa que
 *    lê; aqui todo link externo é só link;
 *  - @nome → menção destacada (a coletiva e a da própria pessoa à parte);
 *  - :nome: de um emoji personalizado → a imagem dele (da pasta pública do
 *    chat, que a CSP permite).
 */
import type { ReactNode } from 'react';

/** O link do texto: http(s) e pelo menos dois caracteres, sem terminar em pontuação. */
const RE_LINK = /(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)])/gi;
/** A menção do chat.js: '@' sem letra/dígito/_/@ ASCII antes. */
const RE_MENCAO = /(^|[^\w@])@([\p{L}\p{N}_.-]+)/gu;
const RE_EMOJI = /:([a-z0-9_]+):/g;
const COLETIVAS = /^(canal|channel|todos|here|aqui)$/i;

export interface OpcoesDoConteudo {
  /** O nome da pessoa (a menção a ela fica destacada à parte). */
  meuNome: string;
  /** nome → endereço da imagem dos emojis personalizados. */
  emojis: ReadonlyMap<string, string>;
}

/** O "@Nome.Sobrenome" é da pessoa? (chat.js: sem pontos, sem espaços, sem caixa). */
export function mencaoEhMinha(chave: string, meuNome: string): boolean {
  if (!meuNome) return false;
  return chave.toLowerCase().replace(/\./g, '') === meuNome.toLowerCase().replace(/\s+/g, '');
}

function comEmojis(texto: string, op: OpcoesDoConteudo, chave: string): ReactNode[] {
  const saida: ReactNode[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(RE_EMOJI)) {
    const url = op.emojis.get(m[1]!);
    if (!url) continue;
    if (m.index > ultimo) saida.push(texto.slice(ultimo, m.index));
    saida.push(
      <img key={`${chave}e${m.index}`} src={url} alt={m[0]} title={m[0]} className="custom-emoji-img" />,
    );
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) saida.push(texto.slice(ultimo));
  return saida;
}

function comMencoes(texto: string, op: OpcoesDoConteudo, chave: string): ReactNode[] {
  const saida: ReactNode[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(RE_MENCAO)) {
    const antes = m[1]!;
    const nome = m[2]!;
    const inicio = m.index + antes.length;
    if (inicio > ultimo) saida.push(...comEmojis(texto.slice(ultimo, inicio), op, `${chave}a${ultimo}`));
    const chaveMencao = nome.replace(/\.$/, '');
    const grupo = COLETIVAS.test(chaveMencao);
    const minha = !grupo && mencaoEhMinha(chaveMencao, op.meuNome);
    saida.push(
      <span
        key={`${chave}m${inicio}`}
        className={`mention${grupo ? ' mention-group' : ''}${minha ? ' mention-me' : ''}`}
      >
        @{chaveMencao}
      </span>,
    );
    if (nome.endsWith('.')) saida.push('.');
    ultimo = m.index + m[0].length;
  }
  if (ultimo < texto.length) saida.push(...comEmojis(texto.slice(ultimo), op, `${chave}a${ultimo}`));
  return saida;
}

function linha(texto: string, op: OpcoesDoConteudo, chave: string): ReactNode[] {
  const saida: ReactNode[] = [];
  let ultimo = 0;
  for (const m of texto.matchAll(RE_LINK)) {
    if (m.index > ultimo) saida.push(...comMencoes(texto.slice(ultimo, m.index), op, `${chave}t${ultimo}`));
    const url = m[0];
    saida.push(
      <a
        key={`${chave}l${m.index}`}
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="msg-link"
      >
        {url}
      </a>,
    );
    ultimo = m.index + url.length;
  }
  if (ultimo < texto.length) saida.push(...comMencoes(texto.slice(ultimo), op, `${chave}t${ultimo}`));
  return saida;
}

/** O texto da mensagem como nós do React (nunca HTML). */
export function Conteudo({ texto, opcoes }: { texto: string; opcoes: OpcoesDoConteudo }) {
  const linhas = texto.split('\n');
  return (
    <>
      {linhas.map((l, i) => {
        const citada = /^>\s?/.exec(l);
        const corpo = citada ? l.slice(citada[0].length) : l;
        const nos = linha(corpo, opcoes, `l${i}`);
        return (
          <span key={i}>
            {i > 0 && <br />}
            {citada ? <span className="quote-line">{nos}</span> : nos}
          </span>
        );
      })}
    </>
  );
}
