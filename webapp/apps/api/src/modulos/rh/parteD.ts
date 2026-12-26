/**
 * Peças comuns da parte (d) do RH (docs/porte-rh-parte-d.md): a coleta pelo
 * contrato com a recusa no formato do RH (422 com as mensagens e os campos —
 * os textos do PHP, os tetos do XR306 e o "valor inválido" do XR305), o
 * `$x ?: null` do PHP e o aviso do núcleo com o corte do título (U6).
 *
 * Nada aqui loga texto de usuário: só ids e contagens.
 */
import type { FastifyReply } from 'fastify';
import type { z } from 'zod';
import type { Db } from '@unificar/db';
import { RH } from '@unificar/shared';
import { notificar } from '../../nucleo/notificacoes';
import { caberNoAviso } from '../manutencao/avisos';
import { recusar } from './comum';

const M = RH.MENSAGENS_RH;
const APP = RH.MENSAGENS_APP_RH_D;

/** `$x ?: null` do PHP: o texto vazio e o "0" contam como vazio. */
export const vazioPhp = (s: string): boolean => s === '' || s === '0';
export const ouNulo = (s: string): string | null => (vazioPhp(s) ? null : s);

/** O rótulo de cada campo (para o "valor inválido") e o teto em caracteres (para o XR306). */
export type RotulosDosCampos = Record<string, { rotulo: string; teto?: number }>;

/**
 * Coleta o corpo pelo contrato. Na recusa, 422 com as mensagens na ordem em
 * que o contrato as acha e os campos: a do refine (os textos do PHP e os
 * tetos), o teto do campo quando a guarda de tamanho estoura antes do refine,
 * "Valor inválido em X." para o valor fora da lista e "Dados inválidos." para
 * campo que o formulário não tem (o resgate sem `notes`, XR318).
 */
export function coletar<S extends z.ZodType>(
  reply: FastifyReply,
  esquema: S,
  corpo: unknown,
  rotulos: RotulosDosCampos,
): { dados: z.output<S> } | { resposta: FastifyReply } {
  const lido = esquema.safeParse(corpo ?? {});
  if (lido.success) return { dados: lido.data };
  const mensagens: string[] = [];
  const campos: string[] = [];
  for (const i of lido.error.issues) {
    const campo = typeof i.path[0] === 'string' ? i.path[0] : '';
    const r = rotulos[campo];
    let msg: string;
    if (i.code === 'unrecognized_keys' || !r) msg = M.dadosInvalidos;
    else if (i.code === 'custom') msg = i.message;
    else if (i.code === 'too_big' && r.teto !== undefined) msg = APP.tetoTexto(r.teto);
    else msg = M.valorInvalido(r.rotulo);
    if (!mensagens.includes(msg)) mensagens.push(msg);
    if (campo && r && !campos.includes(campo)) campos.push(campo);
  }
  return { resposta: recusar(reply, mensagens, 422, campos) };
}

/** O aviso do RH pelo `notificar()` do núcleo, com os cortes do Notifications::add (U6). */
export async function avisar(
  db: Db,
  destinatarios: readonly number[],
  aviso: { tipo: 'info' | 'success' | 'warning'; titulo: string; mensagem: string; link: string },
): Promise<void> {
  const unicos = [...new Set(destinatarios.filter((u) => u > 0))];
  if (unicos.length === 0) return;
  const a = caberNoAviso(aviso);
  await notificar(db, {
    destinatarios: unicos,
    modulo: 'rh',
    tipo: a.tipo,
    titulo: a.titulo,
    mensagem: a.mensagem,
    link: a.link,
  });
}
