/**
 * Configuração do Assistente (core/src/Assistente.php:71-117 e
 * core/controllers/admin_assistente.php; docs/porte-meu-espaco.md MS111,
 * MS126, MS128, MS132, MS134, MS138, MS139; DMS2, DMS6).
 *
 * As chaves de settings são as do PHP (ia.ativo, ia.chave, ia.modelo,
 * ia.teto_centavos) e a do app, ia.modelos (a lista de modelos e preços,
 * DMS6). A lista NUNCA vem do repositório: ou de settings (gravada pela tela
 * da administração) ou de IA_MODELOS no ambiente do servidor; sem nenhuma,
 * o Assistente fica indisponível.
 *
 * A chave da API fica cifrada com a APP_KEY no formato do MailSecret (v1,
 * AES-256-GCM; nucleo/email/segredo.ts): a gravada pelo PHP abre aqui e
 * vice-versa. Ilegível (outra APP_KEY) = sem chave = desligado.
 */
import { Meu, RH } from '@unificar/shared';
import type { Db } from '@unificar/db';
import type { Config } from '../../config';
import { cifrarSegredo, chaveDeExemplo, revelarSegredo, segredoIlegivel } from '../email/segredo';
import { apagarConfiguracoes, gravarConfiguracao, lerConfiguracoes } from '../settings';

export const CHAVES_IA = {
  ativo: 'ia.ativo',
  chave: 'ia.chave',
  modelo: 'ia.modelo',
  teto: 'ia.teto_centavos',
  modelos: 'ia.modelos',
} as const;

export type OrigemModelos = 'banco' | 'ambiente' | 'nenhuma';

/** A lista como o JSON gravado/configurado a descreve; inválida = nenhuma. */
export function lerListaDeModelos(json: string | undefined): Meu.ListaModelos | null {
  if (json === undefined || json.trim() === '') return null;
  try {
    const r = Meu.ListaModelos.safeParse(JSON.parse(json));
    return r.success && r.data.length > 0 ? r.data : null;
  } catch {
    return null;
  }
}

export interface EstadoDoAssistente {
  /** ia.ativo === '1' (o interruptor gravado). */
  ativoGravado: boolean;
  /** A chave decifrada ('' sem chave ou ilegível). Só para a chamada; nunca vai a resposta, log ou auditoria. */
  chave: string;
  temChave: boolean;
  chaveIlegivel: boolean;
  modelos: Meu.ListaModelos;
  origemModelos: OrigemModelos;
  /** Assistente::modelo com a lista da configuração (XMS12); null sem lista. */
  modelo: Meu.ModeloAssistente | null;
  modeloGravado: string;
  /** Assistente::teto: max(0, (int) ia.teto_centavos), padrão 2000; 0 = sem teto. */
  tetoCentavos: number;
  /** Assistente::ligado + a lista (DMS6): ativo, chave legível e ao menos um modelo. */
  ligado: boolean;
}

export async function estadoDoAssistente(db: Db, config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>) {
  const s = await lerConfiguracoes(db, Object.values(CHAVES_IA));
  const blob = (s.get(CHAVES_IA.chave) ?? '').trim();
  const chave = blob === '' ? '' : revelarSegredo(s.get(CHAVES_IA.chave) ?? '', config.APP_KEY);
  const doBanco = lerListaDeModelos(s.get(CHAVES_IA.modelos));
  const doAmbiente = doBanco ? null : lerListaDeModelos(config.IA_MODELOS);
  const modelos = doBanco ?? doAmbiente ?? [];
  const origemModelos: OrigemModelos = doBanco ? 'banco' : doAmbiente ? 'ambiente' : 'nenhuma';
  const modeloGravado = s.get(CHAVES_IA.modelo) ?? '';
  const teto = s.get(CHAVES_IA.teto);
  const ativoGravado = (s.get(CHAVES_IA.ativo) ?? '0') === '1';
  const estado: EstadoDoAssistente = {
    ativoGravado,
    chave,
    temChave: chave !== '',
    chaveIlegivel: blob !== '' && segredoIlegivel(blob, config.APP_KEY),
    modelos,
    origemModelos,
    modelo: Meu.modeloEfetivo(modeloGravado, modelos),
    modeloGravado,
    tetoCentavos: Math.max(0, RH.intCastPhp(teto ?? String(Meu.TETO_PADRAO_CENTAVOS))),
    ligado: ativoGravado && chave !== '' && modelos.length > 0,
  };
  return estado;
}

/** A APP_KEY é a de exemplo (a tela avisa que a chave guardada não está protegida; MS136). */
export function appKeyDeExemplo(config: Pick<Config, 'APP_KEY'>): boolean {
  return chaveDeExemplo(config.APP_KEY);
}

/** Assistente::guardarChave: em branco apaga; senão cifra com a APP_KEY. */
export async function guardarChave(
  db: Db,
  config: Pick<Config, 'APP_KEY'>,
  chave: string,
  tabela: string,
): Promise<void> {
  const limpa = chave.trim();
  if (limpa === '') {
    await gravarConfiguracao(db, CHAVES_IA.chave, null, tabela);
    return;
  }
  await gravarConfiguracao(db, CHAVES_IA.chave, cifrarSegredo(limpa, config.APP_KEY), tabela);
}

/** Grava (ou apaga, com lista vazia) a lista de modelos e preços do banco (DMS6). */
export async function gravarListaDeModelos(db: Db, lista: Meu.ListaModelos, tabela: string): Promise<void> {
  if (lista.length === 0) {
    await apagarConfiguracoes(db, { chaves: [CHAVES_IA.modelos] }, tabela);
    return;
  }
  await gravarConfiguracao(db, CHAVES_IA.modelos, JSON.stringify(lista), tabela);
}
