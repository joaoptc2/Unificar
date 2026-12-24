/**
 * Peças comuns do módulo Manutenção (docs/porte-manutencao.md §2.B): a
 * unidade da sessão (MA9), o nome da organização (MA10), o número da OS
 * (MA16), os tokens, os endereços que SAEM do sistema no formato antigo
 * (MA21, MA43, MA74, MA76; DM7), a paginação (MA20), as datas e os números
 * como o PHP os escreve (MA15) e o LIKE com os curingas escapados (XM13).
 *
 * Nada aqui loga texto de usuário: só ids e contagens (LGPD).
 */
import { randomBytes } from 'node:crypto';
import type { FastifyRequest, RouteOptions } from 'fastify';
import { Manutencao, inteiroPhp, trimPhp, type PermKey } from '@unificar/shared';
import type { Config } from '../../config';
import { autenticado } from '../../contextos/autenticado';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { nomeDaMarca } from '../../nucleo/marca';
import { chavesDaPerm, type PermTodas } from '../../tipos';

const { LIMITES_MANUTENCAO: L, normalizarCodigo } = Manutencao;

export const SLUG = 'manutencao' as const;

// ---------------------------------------------------------------------------
// Permissão das escritas (MA5, seg1-01)
// ---------------------------------------------------------------------------

/** As chaves de ação do módulo (tudo o que não é `.view`). */
export type AcaoDaManutencao = Exclude<Extract<PermKey, `manutencao:${string}`>, `manutencao:${string}.view`>;

/**
 * A permissão de uma escrita como o PHP a confere (seg1-01, MA5): cada página
 * chama requireModule('<página>') no topo (M/config.php:103-113: o `.view` do
 * recurso) ANTES do core_require('<recurso>.<ação>') do POST. Quem tem a ação
 * sem o `.view` (um grupo fora dos presets, ou o preset com a negação
 * individual do `.view` — o jeito de esconder de alguém a lista de técnicos)
 * leva 403 nos dois.
 */
export function comView(acao: AcaoDaManutencao): PermTodas {
  const recurso = acao.slice(0, acao.lastIndexOf('.'));
  return { todas: [`${recurso}.view` as PermKey, acao] };
}

/**
 * vc-fid-01: as escritas da configuração do módulo (setores e categorias)
 * exigem SÓ a ação, como o PHP. A rota legada `?m=manutencao&page=admin`
 * (pages/admin.php) só chama requireLogin() — o roteador (M/index.php) não
 * chama requireModule para ela — e o manAdminHandlePost faz
 * core_require('sectors.*' | 'categories.*') sem nenhum `.view`
 * (lib/admin_actions.php); o painel da Administração (admin_panel.php:24)
 * exige o `.view` da aba que o próprio cliente escolhe. Quem tem a ação grava
 * no PHP; aqui também. A leitura (as listas) continua com o `.view`.
 */
export const ESCRITAS_SO_COM_A_ACAO: ReadonlySet<string> = new Set([
  'manutencao:sectors.create',
  'manutencao:sectors.edit',
  'manutencao:sectors.delete',
  'manutencao:categories.create',
  'manutencao:categories.edit',
  'manutencao:categories.delete',
]);

/**
 * Guarda do registro (rotas.ts): uma rota do módulo que exige uma ação sem o
 * `.view` do mesmo recurso não sobe — a escrita nova não esquece o
 * requireModule do PHP. As de ESCRITAS_SO_COM_A_ACAO ficam de fora, como no PHP.
 */
export function exigirViewNaEscrita(rota: Pick<RouteOptions, 'method' | 'url' | 'config'>): void {
  const exigidas = chavesDaPerm(rota.config?.perm);
  if (!exigidas) return;
  const chaves = exigidas.chaves.map(String);
  for (const pk of chaves) {
    if (!pk.startsWith(`${SLUG}:`) || pk.endsWith('.view') || ESCRITAS_SO_COM_A_ACAO.has(pk)) continue;
    const view = `${pk.slice(0, pk.lastIndexOf('.'))}.view`;
    if (exigidas.modo !== 'todas' || !chaves.includes(view)) {
      throw new Error(
        `Rota ${String(rota.method)} ${rota.url} exige ${pk} sem ${view}: use comView() (MA5, seg1-01).`,
      );
    }
  }
}

/** hospitalId() do PHP: a unidade da sessão (MA9). */
export function unidadeDa(req: FastifyRequest): number {
  return Math.trunc(autenticado(req).sessao.hospitalId);
}

/**
 * manOrgName() (MA10): o hospital_name da sessão; vazio → o nome da marca
 * (Branding::name), que já cai no app.name do config e no padrão.
 */
export async function nomeDaOrganizacao(req: FastifyRequest): Promise<string> {
  const ctx = autenticado(req);
  const nome = ctx.sessao.hospitalNome ?? '';
  if (nome !== '') return nome;
  const { db } = req.server.deps.banco;
  return nomeDaMarca(db, req.server.deps.config.APP_NAME, ctx.sessao.hospitalId);
}

/** generateToken(16) do PHP: 32 hexadecimais aleatórios. */
export function tokenHex(bytes = 16): string {
  return randomBytes(bytes).toString('hex');
}

/**
 * generateOsNumber() (MA16): OS-AAAAMMDD-XXXX, a data do dia em São Paulo e
 * os 4 primeiros hexadecimais (maiúsculos) de random_bytes(3).
 */
export function numeroDeOs(agora = new Date()): string {
  const dia = agoraSaoPaulo(agora).slice(0, 10).replace(/-/g, '');
  return `OS-${dia}-${randomBytes(3).toString('hex').slice(0, 4).toUpperCase()}`;
}

// ---------------------------------------------------------------------------
// Endereços que saem do sistema (DM7): o formato antigo, atendido pelo tradutor
// ---------------------------------------------------------------------------

/**
 * A raiz do PHP para os endereços impressos e distribuídos: a origem do
 * APP_URL mais o caminho do LEGACY_URL (a mesma conta de fontesDeImagem).
 * Em produção, `https://<host>` — o mesmo core_url('index.php') do PHP.
 * Pendência (§13, item 5): quando o LEGACY_URL mudar de papel, uma variável
 * própria.
 */
export function raizAntiga(config: Pick<Config, 'LEGACY_URL' | 'origem'>): string {
  let base: URL;
  try {
    base = new URL(config.LEGACY_URL, `${config.origem}/`);
  } catch {
    base = new URL('/', `${config.origem}/`);
  }
  return `${base.origin}${base.pathname.replace(/\/+$/, '')}`;
}

/** man_asset_code_url() (MA43): o QR das etiquetas já coladas. */
export function urlDaEtiqueta(config: Pick<Config, 'LEGACY_URL' | 'origem'>, codigo: string): string {
  return `${raizAntiga(config)}/index.php?m=manutencao&page=equipment&action=lookup&code=${normalizarCodigo(codigo)}`;
}

/** O link público de um local com QR (MA76). */
export function linkDoLocal(config: Pick<Config, 'LEGACY_URL' | 'origem'>, token: string): string {
  return `${raizAntiga(config)}/index.php?m=manutencao&page=qr-scan&token=${encodeURIComponent(token)}`;
}

/** O link anônimo de uma OS (MA74). */
export function linkAnonimo(config: Pick<Config, 'LEGACY_URL' | 'origem'>, token: string): string {
  return `${raizAntiga(config)}/index.php?m=manutencao&page=anonymous-os&token=${encodeURIComponent(token)}`;
}

// ---------------------------------------------------------------------------
// Paginação (MA20) e LIKE (XM13)
// ---------------------------------------------------------------------------

/**
 * paginate() do módulo (M/config.php:487-514): 20 por página, página pela
 * query (menor que 1 vira 1; ACIMA da última não é corrigida — a lista vem
 * vazia), o total conta a consulta inteira. Teto explícito de
 * L.paginaMaxima (seg1-03): um número gigante deixava o deslocamento passar
 * de 2^53 (resposta fora do contrato) ou virar notação exponencial no OFFSET
 * (consulta recusada), e as duas viravam 500.
 */
export function paginar(total: number, pedida: string) {
  const porPagina = L.porPagina;
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const pagina = Math.min(L.paginaMaxima, Math.max(1, inteiroPhp(pedida)));
  return { total, pagina, paginas, porPagina, deslocamento: (pagina - 1) * porPagina };
}

/** `%texto%` com os curingas do LIKE escapados (XM13: `50%` procura o caractere). */
export function likeContendo(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Os dígitos de um texto só procuram o código de identificação quando o
 * texto é só dígitos, espaços, pontos e traços (XM18, PDM16); senão vale o
 * texto como veio (o PHP usava os dígitos de qualquer texto).
 */
export function termoDoCodigo(texto: string): string {
  const digitos = normalizarCodigo(texto);
  return digitos !== '' && /^[\d\s.-]+$/.test(texto) ? digitos : texto;
}

// ---------------------------------------------------------------------------
// Datas e números como o PHP os escreve
// ---------------------------------------------------------------------------

/**
 * formatDate() (MA15) e o date(..., strtotime()) da exportação: vazio → "-";
 * 'Y-m-d H:i:s' ou 'Y-m-d' formatados (os formatos que o módulo usa: d/m/Y,
 * d/m/Y H:i, H:i); outro texto sai como está. O createFromFormat do PHP
 * normaliza o dia (31/02 → 03/03) e a hora que não existe em São Paulo (o
 * início do horário de verão, até 2018: 00:30 → 01:30, fid2-03): a mesma
 * conta aqui e na web (Manutencao.formatarDataComoPhp).
 */
export function formatarDataPhp(data: string | null | undefined, formato = 'd/m/Y'): string {
  return Manutencao.formatarDataComoPhp(data, formato);
}

/**
 * number_format($n, 2, ',', '.') do PHP 8.4 (fid1-01: o toFixed sobre o
 * binário exato dava um centavo a menos quando o produto terminava em meio
 * centavo, como 0,5 × 10,01).
 */
export function numeroBr(n: number): string {
  return Manutencao.numeroComoPhp(n, 2);
}

/** Bytes UTF-8 de um texto (as colunas TEXT têm 65 535 bytes). */
export function bytesUtf8(texto: string): number {
  return Buffer.byteLength(texto, 'utf8');
}

/**
 * O começo de `texto` que cabe em `max` bytes UTF-8, sem partir um caractere
 * (seg2-01: a descrição da OS gerada pela rotina na coluna TEXT).
 */
export function cortarEmBytes(texto: string, max: number): string {
  const b = Buffer.from(texto, 'utf8');
  if (b.length <= max) return texto;
  let n = Math.max(0, max);
  // Recua até o começo de um caractere (os bytes de continuação são 10xxxxxx).
  while (n > 0 && (b[n]! & 0xc0) === 0x80) n--;
  return b.subarray(0, n).toString('utf8');
}

/** O erro (do mysql2 ou embrulhado pelo Drizzle) é a violação da chave única `chave` (1062)? */
export function chaveDuplicada(erro: unknown, chave: string): boolean {
  let atual: unknown = erro;
  for (let i = 0; i < 4 && typeof atual === 'object' && atual !== null; i++) {
    const e = atual as { errno?: unknown; message?: unknown; sqlMessage?: unknown; cause?: unknown };
    if (e.errno === 1062) {
      const texto = [e.sqlMessage, e.message].filter((t) => typeof t === 'string').join(' ');
      return texto.includes(chave);
    }
    atual = e.cause;
  }
  return false;
}

/**
 * A verdade do PHP para um texto do banco (fid2-02): null, '' e '0' são
 * falsos (o `$x ? … : …` do PHP); qualquer outro texto é verdadeiro.
 */
export const verdadePhp = (v: string | null | undefined): v is string =>
  v !== null && v !== undefined && v !== '' && v !== '0';

/** trim() do PHP sobre um campo que pode faltar. */
export const aparar = (v: string | undefined | null): string => trimPhp(v ?? '');
