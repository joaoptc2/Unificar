/**
 * Endereços antigos dos Documentos → telas do app
 * (docs/porte-documentos.md §5.3; docs/porte-nucleo.md NC61). Lidos como o
 * roteador do PHP os lê (modules/documentos/index.php:36-44): `url` sem as
 * barras das pontas, partido em página/ação/parâmetro, hífen da ação virando
 * sublinhado; o id vem do parâmetro do caminho ou de `id`, pelo sanitize_int
 * (FILTER_VALIDATE_INT). Parte 2 (docs/porte-documentos-parte2.md, DI110):
 * Dashboard, Conformidade, indicadores, modelos, lançamento, importação,
 * exportação, planos de ação e a série da API; o Perfil cai na entrada do
 * módulo (`exato: false`) até as telas do núcleo de perfil existirem. Ações
 * (gravar, aprovar, remover, trocar o setor) não têm tela: null.
 */
import {
  inteiroPositivoPhp,
  inteiroValidoPhp,
  naoVazioPhp,
  nomeNormalizadoPhp,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

/** query() do módulo (includes/helpers.php:240): o texto aparado, ou ''. */
const texto = (v: string | undefined): string => (v ?? '').trim();

export const enderecosAntigosDosDocumentos: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') {
    // index.php?m=admin&a=module&slug=documentos&tab=... (admin_panel.php:40-56). A aba chega
    // normalizada pelo admin.php:326, como o slug (fid2-01): "Sectors" ou "se.ctors" abrem os setores.
    const aba = nomeNormalizadoPhp(q.texto('tab'));
    if (aba === '') return { caminho: '/admin/documentos', exato: true };
    if (aba === 'sectors') return { caminho: '/admin/documentos/setores', exato: true };
    if (aba === 'categories') return { caminho: '/admin/documentos/categorias', exato: true };
    if (aba === 'sector_users') {
      const setor = inteiroPositivoPhp(q.texto('sector'));
      return setor ? { caminho: `/admin/documentos/setores/${setor}/usuarios`, exato: true } : null;
    }
    return null;
  }

  // url em lista chega ao PHP como ausente (index.php:31-37): a entrada do módulo.
  const limpo = (q.texto('url') ?? '').replace(/^\/+|\/+$/g, '');
  const partes = limpo === '' ? [] : limpo.split('/');
  const pagina = (partes[0] ?? 'dashboard').replace(/-/g, '_');
  const acao = (partes[1] ?? 'index').replace(/-/g, '_');
  const param = partes[2];
  // $param ?: query('id'): parâmetro vazio ou "0" é falso no PHP.
  const idDoPedido = () =>
    inteiroValidoPhp(param !== undefined && param !== '' && param !== '0' ? param : texto(q.texto('id')));

  switch (pagina) {
    case 'dashboard':
      return acao === 'index' ? { caminho: '/documentos', exato: true } : null;
    case 'reports':
      // reports redireciona para dashboard#conformidade (DI95).
      return acao === 'index' ? { caminho: '/documentos#conformidade', exato: true } : null;
    case 'profile':
      return acao === 'index' || acao === 'change_password' ? { caminho: '/documentos', exato: false } : null;
    case 'api':
      if (acao !== 'indicator_data') return null;
      {
        // api_indicator_data lê só o id da query (controllers/api.php:25).
        const id = inteiroValidoPhp(texto(q.texto('id')));
        return id ? { caminho: `/api/documentos/indicadores/${id}/serie`, exato: true } : null;
      }
    case 'indicators':
      return indicadores(q, acao, idDoPedido);
    case 'documents':
      switch (acao) {
        case 'index':
          return {
            caminho: '/documentos/controlados',
            consulta: [
              ['filtro', texto(q.texto('filter'))],
              ['status', texto(q.texto('status'))],
              ['categoria', texto(q.texto('category'))],
              ['busca', texto(q.texto('search'))],
              ['pagina', String(inteiroValidoPhp(q.texto('page')) ?? '')],
            ],
            exato: true,
          };
        case 'uncontrolled':
          return {
            caminho: '/documentos/nao-controlados',
            consulta: [
              ['categoria', texto(q.texto('category'))],
              ['busca', texto(q.texto('search'))],
              ['pagina', String(inteiroValidoPhp(q.texto('page')) ?? '')],
            ],
            exato: true,
          };
        case 'create':
          return {
            caminho: '/documentos/novo',
            consulta: [['tipo', texto(q.texto('type')) === 'uncontrolled' ? 'nao-controlado' : '']],
            exato: true,
          };
        case 'view': {
          const id = idDoPedido();
          return id ? { caminho: `/documentos/${id}`, exato: true } : null;
        }
        case 'edit': {
          const id = idDoPedido();
          return id ? { caminho: `/documentos/${id}/editar`, exato: true } : null;
        }
        case 'print': {
          const id = idDoPedido();
          if (!id) return null;
          return {
            caminho: `/documentos/${id}/papel`,
            consulta: [
              ['versao', String(inteiroValidoPhp(texto(q.texto('version'))) ?? '')],
              ['imprimir', naoVazioPhp(q.texto('pdf')) ? '1' : ''],
            ],
            exato: true,
          };
        }
        case 'download': {
          const id = idDoPedido();
          return id ? { caminho: `/api/documentos/documentos/${id}/arquivo`, exato: true } : null;
        }
        case 'download_version': {
          const id = inteiroValidoPhp(texto(q.texto('id')));
          const versao = inteiroValidoPhp(texto(q.texto('version_id')));
          return id && versao
            ? { caminho: `/api/documentos/documentos/${id}/versoes/${versao}/arquivo`, exato: true }
            : null;
        }
        case 'export': {
          const naoControlados = texto(q.texto('type')) === 'uncontrolled';
          return {
            caminho: naoControlados
              ? '/api/documentos/nao-controlados/csv'
              : '/api/documentos/controlados/csv',
            consulta: [
              ...(naoControlados ? [] : ([['filtro', texto(q.texto('filter'))]] as const)),
              ['categoria', texto(q.texto('category'))],
              ['busca', texto(q.texto('search'))],
            ],
            exato: true,
          };
        }
        default:
          return null;
      }
    case 'notifications':
      return acao === 'index'
        ? {
            caminho: '/documentos/notificacoes',
            consulta: [['filtro', texto(q.texto('filter'))]],
            exato: true,
          }
        : null;
    case 'admin':
      // As rotas antigas do painel redirecionam ao painel central (controllers/admin.php:22-56).
      if (acao === 'index') return { caminho: '/admin/documentos', exato: true };
      if (acao === 'sectors' || acao === 'user_sectors' || acao === 'hospitals') {
        return { caminho: '/admin/documentos/setores', exato: true };
      }
      if (acao === 'categories') return { caminho: '/admin/documentos/categorias', exato: true };
      return null;
    default:
      return null;
  }
};

/** As telas de indicadores e planos (controllers/indicators.php; DI110). */
function indicadores(
  q: Parameters<MapaEnderecosAntigos>[0],
  acao: string,
  idDoPedido: () => number | null,
): ReturnType<MapaEnderecosAntigos> {
  switch (acao) {
    case 'index':
    case 'dashboard':
      return {
        caminho: '/documentos/indicadores',
        consulta: [
          ['periodicidade', texto(q.texto('type'))],
          ['busca', texto(q.texto('search'))],
          ['categoria', texto(q.texto('category'))],
          ['acreditacao', texto(q.texto('accreditation'))],
          ['responsavel', String(inteiroValidoPhp(texto(q.texto('responsible_user_id'))) ?? '')],
          ['meta', texto(q.texto('goal'))],
        ],
        exato: true,
      };
    case 'templates':
      return {
        caminho: '/documentos/indicadores/modelos',
        consulta: [
          ['categoria', texto(q.texto('category'))],
          ['busca', texto(q.texto('search'))],
        ],
        exato: true,
      };
    case 'create':
      return {
        caminho: '/documentos/indicadores/novo',
        consulta: [['modelo', texto(q.texto('template'))]],
        exato: true,
      };
    case 'view': {
      const id = idDoPedido();
      return id ? { caminho: `/documentos/indicadores/${id}`, exato: true } : null;
    }
    case 'edit': {
      const id = idDoPedido();
      return id ? { caminho: `/documentos/indicadores/${id}/editar`, exato: true } : null;
    }
    case 'data': {
      const id = idDoPedido();
      if (!id) return null;
      return {
        caminho: `/documentos/indicadores/${id}/lancamento`,
        consulta: [['lancamento', String(inteiroValidoPhp(texto(q.texto('data_id'))) ?? '')]],
        exato: true,
      };
    }
    case 'import': {
      // indicators_import lê só o id da query (controllers/indicators.php:940).
      const id = inteiroValidoPhp(texto(q.texto('id')));
      return id ? { caminho: `/documentos/indicadores/${id}/importar`, exato: true } : null;
    }
    case 'export': {
      const id = idDoPedido();
      if (!id) return null;
      return {
        caminho: `/api/documentos/indicadores/${id}/exportar`,
        consulta: [['formato', texto(q.texto('format'))]],
        exato: true,
      };
    }
    case 'actions':
      return {
        caminho: '/documentos/planos-de-acao',
        consulta: [['indicador', String(inteiroValidoPhp(texto(q.texto('indicator_id'))) ?? '')]],
        exato: true,
      };
    default:
      // store, update, delete, store_data, delete_data, action_store,
      // action_update_status, action_relink: gravações, sem tela.
      return null;
  }
}
