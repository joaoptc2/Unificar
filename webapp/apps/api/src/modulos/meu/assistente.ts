/**
 * Assistente — a tela da pessoa (modules/meu/pages/assistente.php;
 * docs/porte-meu-espaco.md MS111–MS125; XMS9, XMS10).
 *
 * Dois passos, para que o que sai seja EXATAMENTE o que a pessoa viu (XMS9;
 * o PHP recalculava o resumo no envio e não mostrava a intenção):
 *  1. prévia: o servidor monta o texto (livre, ou o resumo das solicitações
 *     recebidas e abertas, sem o nome de quem pediu — MS114), junta a
 *     intenção do "responder" (MS115), corta em 24 000 caracteres avisando
 *     (XMS10), procura as marcas sensíveis (MS117) e assina
 *     (HMAC com chave derivada da APP_KEY: pessoa, função, texto, validade);
 *  2. envio: confere a assinatura (texto mudou ou venceu → refazer a
 *     prévia), exige a confirmação quando há marca (MS118) e audita
 *     `ia.envio_com_marca` só com a função e as marcas — nunca o texto.
 */
import { createHash, createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { Meu, trimPhp } from '@unificar/shared';
import type { Db } from '@unificar/db';
import { listar } from './solicitacoes';
import { invalido } from './comum';

const M = Meu.MENSAGENS_MEU;

function chaveDaPrevia(appKey: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(appKey, 'utf8'), Buffer.alloc(0), 'meu.assistente.previa', 32),
  );
}

function corpoAssinado(userId: number, funcao: string, texto: string, expira: number): string {
  const resumo = createHash('sha256').update(texto, 'utf8').digest('hex');
  return `${userId}\n${funcao}\n${expira}\n${resumo}`;
}

export function assinarPrevia(
  appKey: string,
  userId: number,
  funcao: Meu.FuncaoAssistente,
  texto: string,
  agoraMs: number,
): string {
  const expira = Math.floor(agoraMs / 1000) + Meu.VALIDADE_PREVIA_S;
  const mac = createHmac('sha256', chaveDaPrevia(appKey))
    .update(corpoAssinado(userId, funcao, texto, expira))
    .digest('hex');
  return `${expira}.${mac}`;
}

export function previaValida(
  appKey: string,
  userId: number,
  funcao: Meu.FuncaoAssistente,
  texto: string,
  assinatura: string,
  agoraMs: number,
): boolean {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(assinatura);
  if (!m) return false;
  const expira = Number(m[1]);
  if (expira < Math.floor(agoraMs / 1000)) return false;
  const esperado = createHmac('sha256', chaveDaPrevia(appKey))
    .update(corpoAssinado(userId, funcao, texto, expira))
    .digest();
  return timingSafeEqual(esperado, Buffer.from(m[2]!, 'hex'));
}

/** date('d/m/Y', strtotime('AAAA-MM-DD')). */
function dataBr(d: string): string {
  const [a, mes, dia] = d.slice(0, 10).split('-');
  return `${dia}/${mes}/${a}`;
}

/**
 * $montar('solicitacoes') (assistente.php:72-90): uma linha por pedido
 * RECEBIDO e aberto (pendente ou aceito), na ordem da lista; o nome de quem
 * pediu NÃO vai (dado pessoal de terceiro). A lista é paginada (carga1-05):
 * lê página a página só até passar do corte de envio, que é o que o PHP
 * mandaria de todo jeito (os primeiros 24 000 caracteres e "cortado").
 */
export async function resumoDasSolicitacoes(db: Db, eu: number): Promise<string> {
  const linhasDoTexto: string[] = [];
  let tamanho = 0;
  for (let pagina = 1; ; pagina++) {
    const { itens, temMais } = await listar(db, eu, 'recebidas', false, pagina);
    for (const s of itens) {
      const linha = Meu.linhaDeSolicitacao(
        s.titulo,
        s.prioridade,
        s.prazo ? dataBr(s.prazo) : null,
        s.situacao,
      );
      linhasDoTexto.push(linha);
      tamanho += Array.from(linha).length + 1;
    }
    if (!temMais || tamanho > Meu.TAMANHO_MAX_ASSISTENTE) break;
  }
  return linhasDoTexto.join('\n');
}

/** O texto que sairia (antes do corte), com os textos de vazio do PHP (MS116). */
export async function textoDaFuncao(db: Db, eu: number, entrada: Meu.PreviaEntrada): Promise<string> {
  const def = Meu.DEFINICOES_FUNCOES[entrada.funcao];
  let texto = def.entrada === 'livre' ? trimPhp(entrada.texto) : await resumoDasSolicitacoes(db, eu);
  if (entrada.funcao === 'responder') {
    const intencao = trimPhp(entrada.intencao);
    if (intencao !== '') texto = Meu.textoDeResposta(texto, intencao);
  }
  if (texto === '') throw invalido(def.entrada === 'livre' ? M.escrevaOuCole : M.nadaParaResumir);
  return texto;
}

export async function previa(
  db: Db,
  appKey: string,
  eu: number,
  entrada: Meu.PreviaEntrada,
  agoraMs: number,
  saldoCentavos: number | null,
): Promise<Meu.PreviaResposta> {
  const bruto = await textoDaFuncao(db, eu, entrada);
  const { texto, cortado } = Meu.cortarParaEnvio(bruto);
  return {
    funcao: entrada.funcao,
    texto,
    cortado,
    marcas: Meu.marcasSensiveis(texto),
    assinatura: assinarPrevia(appKey, eu, entrada.funcao, texto, agoraMs),
    saldoCentavos,
  };
}

export function telaDoAssistente(saldoCentavos: number | null): Meu.AssistenteTela {
  return {
    funcoes: Meu.FUNCOES_ASSISTENTE.map((id) => {
      const d = Meu.DEFINICOES_FUNCOES[id];
      return { id, rotulo: d.rotulo, ajuda: d.ajuda, entrada: d.entrada };
    }),
    saldoCentavos,
    tamanhoMax: Meu.TAMANHO_MAX_ASSISTENTE,
  };
}
