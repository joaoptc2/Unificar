/**
 * Serviço das páginas do papel (text/html): o ambiente do motor (marca,
 * paleta, URLs, data de hoje, nonce) e a resposta com a CSP própria
 * (docs/piloto-intranet.md, §3.4). A página vai num <iframe> da tela; a
 * barra de ações fica na tela, fora do documento (D7).
 */
import { randomBytes } from 'node:crypto';
import type { FastifyReply } from 'fastify';
import type { AmbientePapel } from '@unificar/documentos';
import { Documentos } from '@unificar/shared';
import type { Config } from '../../config';
import type { Dependencias } from '../../tipos';
import { nomeDaMarca } from '../marca';
import { baseAbsolutaDosUploads } from '../uploads';
import { urlDoLegado } from './arquivos';
import { paletaDeImpressao } from './paleta';

/** date('d/m/Y') no fuso do sistema (America/Sao_Paulo, como o PHP). */
export function hojeBr(agora = new Date()): string {
  const p = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(agora);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${v('day')}/${v('month')}/${v('year')}`;
}

/**
 * date('d/m/Y', strtotime('AAAA-MM-DD HH:MM:SS')): o {{data}} do papel
 * (documents.php:469 e render.php:73/148). O strtotime NORMALIZA: dia 0 é o
 * último dia do mês anterior, mês 0 é dezembro do ano anterior e
 * "0000-00-00" vira 30/11/-0001. Antes o texto era só recortado (00/08/2027
 * onde o PHP imprime 31/07/2027) — fid-09 tinha chegado à tela e ao CSV,
 * não ao papel (v3-telas_fidelidade-04).
 */
export function dataBr(dataHoraBanco: string): string {
  return Documentos.dataComoPhp(dataHoraBanco);
}

export function novoNonce(): string {
  return randomBytes(18).toString('base64');
}

/** Ambiente do motor para uma renderização (marca e paleta lidas do banco a cada pedido). */
export async function ambienteDoPapel(
  deps: Dependencias,
  hospitalId: number | null,
  extra: Partial<Pick<AmbientePapel, 'nonce' | 'cspMeta' | 'urlDe'>> = {},
): Promise<AmbientePapel> {
  const { db } = deps.banco;
  const [org, paleta] = await Promise.all([
    nomeDaMarca(db, deps.config.APP_NAME, hospitalId),
    paletaDeImpressao(db, hospitalId),
  ]);
  return {
    org,
    paleta,
    hoje: hojeBr(),
    urlDe: (c) => urlDoLegado(deps.config, c),
    ...extra,
  };
}

/** As pastas de uploads/ de onde vêm as imagens dos layouts (logo, fundo, fundo da capa). */
const PASTAS_DE_IMAGEM = ['layouts', 'intranet'] as const;

/**
 * seg-01: as fontes de imagem do papel e da tela — só data: (as imagens
 * coladas no editor) e as pastas das imagens dos layouts, onde o PHP as
 * serve (LEGACY_URL, relativo à origem do app ou em outro host). Antes era
 * 'self': um <img> relativo no conteúdo de um documento fazia o navegador de
 * quem o abre pedir, com o cookie dele, qualquer endereço da própria origem
 * — o download, o CSV, a impressão e o PDF do app (que auditam) e as mesmas
 * rotas do PHP (index.php), que o app não tem como filtrar.
 */
export function fontesDeImagem(config: Config): string[] {
  // XA4 (docs/porte-aparencia.md): a base é a dos uploads — com UPLOADS_URL
  // vazio, `<LEGACY_URL>/uploads`, o mesmo endereço de antes.
  const raiz = baseAbsolutaDosUploads(config);
  return ['data:', ...PASTAS_DE_IMAGEM.map((p) => `${raiz}/${p}/`)];
}

/**
 * CSP da página do papel. Só o <style> e o <script> com o nonce rodam; um
 * </style><script> que escapasse dos filtros (D3, D4) não tem o nonce.
 * style-src-attr 'unsafe-inline': o Quill grava cores e alinhamentos em
 * atributos style (já filtrados pelo sanitizador). img-src sem terceiros (D6)
 * e, na própria origem, só as imagens dos layouts (seg-01).
 */
export function cspDoPapel(config: Config, nonce: string): string {
  return [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    `script-src 'nonce-${nonce}'`,
    `img-src ${fontesDeImagem(config).join(' ')}`,
    "font-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
    "object-src 'none'",
  ].join('; ');
}

export function enviarPapel(
  reply: FastifyReply,
  config: Config,
  html: string | Buffer,
  nonce: string,
  opcoes: { publico?: boolean } = {},
): FastifyReply {
  reply
    .type('text/html; charset=utf-8')
    .header('content-security-policy', cspDoPapel(config, nonce))
    .header('referrer-policy', 'no-referrer');
  // D15: a cópia pública é para quem recebe o link, não para buscadores.
  if (opcoes.publico) reply.header('x-robots-tag', 'noindex, nofollow');
  return reply.send(html);
}
