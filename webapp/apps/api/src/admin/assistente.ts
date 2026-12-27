/**
 * Administração › Assistente (IA) (core/controllers/admin_assistente.php;
 * docs/porte-meu-espaco.md MS133–MS139; DMS6).
 *
 * A configuração volta SEM a chave (só "tem chave" e "ilegível"). Salvar
 * segue o PHP: chave em branco mantém a guardada; "remover" apaga e
 * desliga; o modelo fora da lista vira o primeiro da lista (XMS12); o teto
 * fica em 0..1 000 000 centavos; ligar sem chave avisa e deixa desligado. No
 * app a tela também grava a lista de modelos e preços (DMS6) — nunca vinda
 * do repositório.
 *
 * Auditoria: `ia.chave` com o texto do PHP (sem a chave) e `ia.config` com
 * ativo e o modelo; `ia.modelos` só com a quantidade de modelos.
 */
import { sql } from 'drizzle-orm';
import { Meu, RH } from '@unificar/shared';
import type { Banco, Db } from '@unificar/db';
import type { Config } from '../config';
import type { Auditar } from '../tipos';
import { cortar } from '../modulos/meu/comum';
import { destinoDe, type DestinoIa } from '../nucleo/assistente/cliente';
import {
  CHAVES_IA,
  appKeyDeExemplo,
  estadoDoAssistente,
  gravarListaDeModelos,
  guardarChave,
} from '../nucleo/assistente/configuracao';
import { perguntar } from '../nucleo/assistente/perguntar';
import { resumoDoMes } from '../nucleo/assistente/uso';
import { gravarConfiguracao } from '../nucleo/settings';

const M = Meu.MENSAGENS_MEU;

async function atualizadoEm(db: Db): Promise<string | null> {
  const r = (await db.execute(
    sql`SELECT MAX(updated_at) AS em FROM settings WHERE setting_key IN (${sql.join(
      Object.values(CHAVES_IA).map((k) => sql`${k}`),
      sql`, `,
    )})`,
  )) as unknown as [{ em: string | null }[]];
  return r[0][0]?.em ?? null;
}

/** core_admin_assistente: a configuração (sem a chave) e o uso do mês. */
export async function configuracaoDoAssistente(
  db: Db,
  config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>,
): Promise<Meu.ConfiguracaoAssistenteResposta> {
  const e = await estadoDoAssistente(db, config);
  return {
    ativo: e.ativoGravado,
    temChave: e.temChave,
    chaveIlegivel: e.chaveIlegivel,
    chaveDoAppDeExemplo: appKeyDeExemplo(config),
    modelo: e.modelo?.id ?? null,
    modelos: e.modelos,
    origemModelos: e.origemModelos,
    tetoCentavos: e.tetoCentavos,
    resumo: await resumoDoMes(db),
    atualizadoEm: await atualizadoEm(db),
  };
}

/** core_admin_assistente_save (admin_assistente.php:20-52). */
export async function salvarAssistente(
  db: Db,
  config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>,
  tabela: string,
  entrada: Meu.ConfiguracaoAssistenteEntrada,
  auditar: Auditar,
): Promise<Meu.GravacaoAssistenteResposta> {
  let ativo = entrada.ativo;
  const chave = (entrada.chave ?? '').trim();
  // Campo em branco NÃO apaga a chave (a chave nunca volta para a tela).
  if (chave !== '') {
    await guardarChave(db, config, chave, tabela);
    await auditar('ia.chave', 'settings', null, M.auditoriaChaveAtualizada);
  }
  if (entrada.remover_chave) {
    await guardarChave(db, config, '', tabela);
    ativo = false;
    await auditar('ia.chave', 'settings', null, M.auditoriaChaveRemovida);
  }
  if (entrada.modelos !== undefined) {
    await gravarListaDeModelos(db, entrada.modelos, tabela);
    await auditar('ia.modelos', 'settings', null, { quantidade: entrada.modelos.length });
  }

  const lista = (await estadoDoAssistente(db, config)).modelos;
  const pedido = Meu.textoDoCampo(entrada.modelo);
  const modelo = Meu.modeloEfetivo(pedido, lista);
  await gravarConfiguracao(db, CHAVES_IA.modelo, modelo?.id ?? null, tabela);
  const tetoInformado =
    entrada.teto === undefined || entrada.teto === null ? '2000' : Meu.textoDoCampo(entrada.teto);
  const teto = Math.max(0, Math.min(Meu.TETO_MAXIMO_CENTAVOS, RH.intCastPhp(tetoInformado)));
  await gravarConfiguracao(db, CHAVES_IA.teto, String(teto), tabela);

  let aviso: string | null = null;
  if (ativo && !(await estadoDoAssistente(db, config)).temChave) {
    aviso = M.naoLigouSemChave;
    ativo = false;
  }
  await gravarConfiguracao(db, CHAVES_IA.ativo, ativo ? '1' : '0', tabela);
  const depois = await estadoDoAssistente(db, config);
  await auditar('ia.config', 'settings', null, { ativo, modelo: depois.modelo?.id ?? null });
  return { mensagem: M.configuracaoSalva, aviso, configuracao: await configuracaoDoAssistente(db, config) };
}

/** core_admin_assistente_test (admin_assistente.php:55-75): entra em ia_uso (função 'teste') e no teto. */
export async function testarAssistente(
  deps: { banco: Banco; config: Pick<Config, 'APP_KEY' | 'IA_MODELOS'>; ia?: DestinoIa },
  userId: number,
): Promise<Meu.TesteAssistenteResposta> {
  const r = await perguntar(
    { banco: deps.banco, config: deps.config, destino: destinoDe(deps) },
    {
      userId,
      funcao: 'teste',
      sistema: Meu.TESTE_DA_ADMINISTRACAO.sistema,
      texto: Meu.TESTE_DA_ADMINISTRACAO.texto,
      maxTokens: Meu.MAX_TOKENS_TESTE,
    },
  );
  if (!r.ok) return { ok: false, mensagem: r.erro };
  return {
    ok: true,
    mensagem: M.testeFuncionou(cortar(r.texto, Meu.CARACTERES_TRECHO_TESTE), r.tokensIn, r.tokensOut, r.ms),
  };
}
