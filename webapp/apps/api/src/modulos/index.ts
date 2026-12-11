/**
 * Módulos servidos pelo código novo. Entrar nesta lista é o que "migra" um
 * módulo do ponto de vista do app: o menu passa a apontar para cá. Do ponto
 * de vista do usuário, a virada acontece quando o Nginx passa a mandar as
 * URLs do módulo para o Node (ver docs/arquitetura.md, "Convivência").
 */
import type { ModuloDefinido } from '../nucleo/modulos';
import { documentos } from './documentos/modulo';
import { intranet } from './intranet/modulo';

export const MODULOS: readonly ModuloDefinido[] = [intranet, documentos];
