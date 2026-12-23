/**
 * Endereços antigos do Planejamento → telas do app
 * (docs/porte-planejamento.md §3.5, PL3, PL4, PL154). Lidos como o roteador
 * do PHP os lê (modules/planejamento/index.php:12): `page` em minúsculas
 * (só ASCII), só `[a-z0-9-]`, ausente = dashboard; `action` só `[a-z_]` sem
 * passar para minúsculas, ausente = list, desconhecida = a lista; ids pelo
 * (int) do PHP. As ações de POST (gravar, excluir…), a API JSON e id ausente
 * onde é exigido não têm tela: null (o tradutor leva à página inicial).
 */
import {
  inteiroPositivoPhp,
  naoVazioPhp,
  type ConsultaAntiga,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

const ACOES_DE_POST: Record<string, readonly string[]> = {
  plans: ['save', 'archive', 'unarchive', 'delete', 'status'],
  boards: ['save', 'archive', 'unarchive', 'delete'],
  diagrams: ['save', 'restore', 'delete', 'meta', 'save_template'],
  templates: ['save', 'duplicate', 'toggle', 'delete'],
};

/** (int) $_GET[nome] > 0 como texto, ou '' (a consulta deixa de fora os vazios). */
const idTexto = (q: ConsultaAntiga, nome: string): string => String(inteiroPositivoPhp(q.texto(nome)) ?? '');

export const enderecosAntigosDoPlanejamento: MapaEnderecosAntigos = (q, via) => {
  // O módulo não tem tela na Administração.
  if (via === 'admin') return null;
  const pagina = (q.texto('page') ?? 'dashboard')
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/[^a-z0-9-]/g, '');
  const acao = (q.texto('action') ?? 'list').replace(/[^a-z_]/g, '');
  const id = inteiroPositivoPhp(q.texto('id'));
  if (ACOES_DE_POST[pagina]?.includes(acao)) return null;
  const tela = (caminho: string, consulta: ReadonlyArray<readonly [string, string]> = []) => ({
    caminho: `/planejamento${caminho}`,
    consulta,
    exato: true,
  });

  switch (pagina) {
    case 'dashboard':
      return tela('');
    case 'plans':
      switch (acao) {
        case 'create':
          return tela('/planos/novo', [['modelo', idTexto(q, 'template')]]);
        case 'edit':
          return id ? tela(`/planos/${id}/editar`) : null;
        case 'view':
          return id ? tela(`/planos/${id}`) : null;
        case 'print':
          return id
            ? tela(`/planos/${id}/papel`, [
                ['capa', naoVazioPhp(q.texto('cover')) ? '1' : ''],
                ['imprimir', naoVazioPhp(q.texto('pdf')) ? '1' : ''],
                ['layout', idTexto(q, 'layout')],
              ])
            : null;
        default: {
          // status ausente = 'open' (o padrão da tela); vazio = todos
          const status = q.texto('status');
          return tela('/planos', [
            ['busca', q.texto('q') ?? ''],
            ['status', status === '' ? 'todos' : (status ?? '')],
            ['tipo', q.texto('kind') ?? ''],
            ['responsavel', idTexto(q, 'owner')],
          ]);
        }
      }
    case 'boards':
      switch (acao) {
        case 'create':
          return tela('/quadros/novo', [
            ['modelo', idTexto(q, 'template')],
            ['plano', idTexto(q, 'plan_id')],
          ]);
        case 'edit':
          return id ? tela(`/quadros/${id}/configurar`) : null;
        case 'view':
          return id ? tela(`/quadros/${id}`, [['cartao', idTexto(q, 'card')]]) : null;
        default:
          return tela('/quadros', [['escopo', q.texto('scope') ?? '']]);
      }
    case 'diagrams':
      switch (acao) {
        case 'create':
          return tela('/diagramas/novo', [
            ['modelo', idTexto(q, 'template')],
            ['plano', idTexto(q, 'plan_id')],
            ['tipo', q.texto('kind') ?? ''],
          ]);
        case 'edit':
          return id ? tela(`/diagramas/${id}/editar`) : null;
        case 'view':
          return id ? tela(`/diagramas/${id}`) : null;
        case 'versions':
          return id ? tela(`/diagramas/${id}/versoes`, [['v', idTexto(q, 'v')]]) : null;
        case 'print':
          return id
            ? tela(`/diagramas/${id}/imprimir`, [
                ['tamanho', q.texto('size') === 'a3' ? 'a3' : ''],
                ['v', idTexto(q, 'v')],
                ['auto', q.texto('auto') === '0' ? '0' : ''],
              ])
            : null;
        case 'export':
          return id
            ? {
                caminho: `/api/planejamento/diagramas/${id}/exportar`,
                consulta: [
                  ['formato', q.texto('format') === 'json' ? 'json' : ''],
                  ['v', idTexto(q, 'v')],
                ],
                exato: true,
              }
            : null;
        default:
          return tela('/diagramas', [
            ['tipo', q.texto('kind') ?? ''],
            ['busca', q.texto('q') ?? ''],
            ['escopo', q.texto('scope') ?? ''],
            ['plano', idTexto(q, 'plan_id')],
          ]);
      }
    case 'templates':
      switch (acao) {
        case 'create':
          return tela('/modelos/novo', [['tipo', q.texto('kind') ?? '']]);
        case 'edit':
          return id ? tela(`/modelos/${id}/editar`) : null;
        default:
          return tela('/modelos', [
            ['tipo', q.texto('kind') ?? ''],
            ['inativos', naoVazioPhp(q.texto('inactive')) ? '1' : ''],
          ]);
      }
    default:
      // page=api e páginas desconhecidas (404 no PHP)
      return null;
  }
};
