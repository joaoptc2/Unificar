/**
 * Contratos das abas Departamentos e Cargos da Administração central
 * (RHA31-RHA38 de docs/porte-rh.md).
 */
import { z } from 'zod';
import { CampoInteiro, IdRegistro, OpcaoRh, textoRh } from './comum';

/** `active` vem de checkbox: marcado = 1, ausente = 0 (como o PHP). */
const CampoAtivo = z
  .union([z.string(), z.number(), z.boolean(), z.null()])
  .optional()
  .transform((v) => v === true || v === 1 || v === '1' || v === 'on');

/** Departamento (DepartmentController.php:43-116): nome obrigatório e único. */
export const DepartamentoEntrada = z.object({
  name: textoRh(),
  description: textoRh(),
  active: CampoAtivo,
});
export type DepartamentoEntrada = z.infer<typeof DepartamentoEntrada>;

export const ItemDepartamento = z.object({
  id: IdRegistro,
  nome: z.string(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  /** Funcionários com status 'ativo' no departamento (DepartmentController.php:16-31). */
  funcionarios: z.number().int().nonnegative(),
});
export type ItemDepartamento = z.infer<typeof ItemDepartamento>;

/**
 * Cargo (PositionController.php:48-108). O PHP não exige o título (PDR8): o
 * app exige ("Título é obrigatório.", XR15). O departamento inativo já
 * gravado continua aceito (XR1).
 */
export const CargoEntrada = z.object({
  title: textoRh(),
  department_id: CampoInteiro,
  description: textoRh(),
  active: CampoAtivo,
});
export type CargoEntrada = z.infer<typeof CargoEntrada>;

export const ItemCargo = z.object({
  id: IdRegistro,
  titulo: z.string(),
  departamento: z.string().nullable(),
  departamentoInativo: z.boolean(),
  descricao: z.string().nullable(),
  ativo: z.boolean(),
  /** Funcionários com status 'ativo' no cargo (PositionController.php). */
  funcionarios: z.number().int().nonnegative(),
});
export type ItemCargo = z.infer<typeof ItemCargo>;

export const ListaCargosResposta = z.object({
  itens: z.array(ItemCargo),
  departamentos: z.array(OpcaoRh),
});
export type ListaCargosResposta = z.infer<typeof ListaCargosResposta>;
