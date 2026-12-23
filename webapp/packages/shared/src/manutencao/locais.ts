/**
 * Contratos dos locais com QR (MA76, MA77): lista com o link público no
 * formato antigo, criação, edição e exclusão.
 */
import { z } from 'zod';
import { StatusAtivo } from './catalogo';
import {
  CARACTERES_MAX_TEXTO,
  IdOuNulo,
  IdRegistro,
  MensagemResposta,
  OpcaoSelect,
  textoAparado,
  textoOuNulo,
} from './comum';

export const LocalQr = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  setorId: IdRegistro.nullable(),
  setor: z.string().nullable(),
  status: z.string(),
  /** `<raiz>/index.php?m=manutencao&page=qr-scan&token=<token>` (MA76, DM7). */
  link: z.string(),
});
export type LocalQr = z.infer<typeof LocalQr>;

/**
 * GET /locais-qr: os locais por nome e os setores ATIVOS do select (o setor
 * atual de um local, se inativo, entra marcado: PDM1, XM10).
 */
export const ListaLocaisQrResposta = z.object({
  itens: z.array(LocalQr),
  setores: z.array(OpcaoSelect.extend({ ativo: z.boolean() })),
});
export type ListaLocaisQrResposta = z.infer<typeof ListaLocaisQrResposta>;

/** Criação: nome aparado (obrigatório no servidor), setor pelo (int) 0 → nulo, descrição vazia → nula. */
export const LocalQrEntrada = z.object({
  nome: textoAparado(),
  setorId: IdOuNulo,
  descricao: textoOuNulo(CARACTERES_MAX_TEXTO),
});
export type LocalQrEntrada = z.input<typeof LocalQrEntrada>;

/** Edição: os mesmos campos e o status conferido no ENUM (XM20). */
export const LocalQrEdicaoEntrada = LocalQrEntrada.extend({
  status: StatusAtivo.default('active'),
});
export type LocalQrEdicaoEntrada = z.input<typeof LocalQrEdicaoEntrada>;

export const CriacaoLocalQrResposta = MensagemResposta.extend({
  id: IdRegistro,
  token: z.string(),
  link: z.string(),
});
export type CriacaoLocalQrResposta = z.infer<typeof CriacaoLocalQrResposta>;
