/**
 * Painéis de configuração dos módulos na Administração (AD54–AD56, AD119):
 * o que cada module.php declara na chave 'admin' — rótulo, ícone e as abas,
 * com a permissão (uma chave ou uma lista, "qualquer uma") e a marca de
 * escondida. Escrito à mão no TypeScript (a fonte do app); o teste
 * diferencial confere, enquanto o PHP existir, que é igual ao que os
 * module.php exportam (test/diferencial/admin-calculos.test.ts).
 */
import type { Slug } from '../permissoes';
import type { AbaPainel } from './visaoGeral';

export interface DeclaracaoPainel {
  rotulo: string;
  icone: string;
  abas: readonly AbaPainel[];
}

export const PAINEIS_DOS_MODULOS: Partial<Record<Slug, DeclaracaoPainel>> = {
  chat: {
    rotulo: 'Comunicação',
    icone: 'bi-chat-dots',
    abas: [
      {
        chave: 'categories',
        rotulo: 'Categorias de canais',
        icone: 'bi-collection',
        perm: 'categories.view',
        escondida: false,
      },
      {
        chave: 'emojis',
        rotulo: 'Emojis personalizados',
        icone: 'bi-emoji-smile',
        perm: 'emojis.view',
        escondida: false,
      },
      {
        chave: 'settings',
        rotulo: 'Mensagens',
        icone: 'bi-chat-dots',
        perm: 'settings.view',
        escondida: false,
      },
    ],
  },
  documentos: {
    rotulo: 'Documentos',
    icone: 'bi-file-earmark-text',
    abas: [
      { chave: 'sectors', rotulo: 'Setores', icone: 'bi-diagram-3', perm: 'sectors.view', escondida: false },
      {
        chave: 'categories',
        rotulo: 'Categorias',
        icone: 'bi-tags',
        perm: 'categories.view',
        escondida: false,
      },
      {
        chave: 'sector_users',
        rotulo: 'Usuários do setor',
        icone: 'bi-people',
        perm: 'sectors.view',
        escondida: true,
      },
    ],
  },
  manutencao: {
    rotulo: 'Manutenção',
    icone: 'bi-tools',
    abas: [
      { chave: 'sectors', rotulo: 'Setores', icone: 'bi-diagram-3', perm: 'sectors.view', escondida: false },
      {
        chave: 'categories',
        rotulo: 'Categorias de equipamentos',
        icone: 'bi-tags',
        perm: 'categories.view',
        escondida: false,
      },
    ],
  },
  rh: {
    rotulo: 'RH',
    icone: 'bi-people',
    abas: [
      {
        chave: 'departments',
        rotulo: 'Departamentos',
        icone: 'bi-building',
        perm: 'departments.view',
        escondida: false,
      },
      {
        chave: 'positions',
        rotulo: 'Cargos',
        icone: 'bi-diagram-3',
        perm: 'positions.view',
        escondida: false,
      },
      {
        chave: 'access',
        rotulo: 'Acessos dos funcionários',
        icone: 'bi-person-lock',
        perm: 'employee_access.view',
        escondida: false,
      },
      {
        chave: 'birthdays',
        rotulo: 'Aniversariantes (A4)',
        icone: 'bi-gift',
        perm: 'birthdays.configure',
        escondida: false,
      },
      {
        chave: 'vaccines',
        rotulo: 'Vacinas (catálogo)',
        icone: 'bi-shield-plus',
        perm: 'vaccines.config',
        escondida: false,
      },
    ],
  },
};
