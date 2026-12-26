/**
 * Módulos servidos pelo app. Só os desta lista aparecem no topo, no menu e
 * no Início; os outros módulos do catálogo entram aqui à medida que são
 * portados. Para os usuários, todos passam ao app de uma vez, no dia da
 * virada (docs/migracao-total.md, §1 e §5).
 */
import type { ModuloDefinido } from '../nucleo/modulos';
import { chat } from './chat/modulo';
import { documentos } from './documentos/modulo';
import { enfermagem } from './enfermagem/modulo';
import { intranet } from './intranet/modulo';
import { manutencao } from './manutencao/modulo';
// Meu espaço e Assistente (etapa 8): início
import { meu } from './meu/modulo';
// Meu espaço e Assistente (etapa 8): fim
import { planejamento } from './planejamento/modulo';
import { rh } from './rh/modulo';

export const MODULOS: readonly ModuloDefinido[] = [
  intranet,
  documentos,
  manutencao,
  planejamento,
  enfermagem,
  chat,
  rh,
  meu, // Meu espaço e Assistente (etapa 8)
];
