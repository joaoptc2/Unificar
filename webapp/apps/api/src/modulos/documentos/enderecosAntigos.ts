/**
 * Endereços antigos dos Documentos (parte 1) → telas do app
 * (docs/porte-documentos.md §5.3; docs/porte-nucleo.md NC61). Lidos como o
 * roteador do PHP os lê (modules/documentos/index.php:36-44): `url` sem as
 * barras das pontas, partido em página/ação/parâmetro, hífen da ação virando
 * sublinhado; o id vem do parâmetro do caminho ou de `id`, pelo sanitize_int
 * (FILTER_VALIDATE_INT). Telas da parte 2 (Dashboard, Indicadores,
 * Relatórios, Perfil) caem na entrada do módulo (`exato: false`) até a
 * etapa 2; ações (gravar, aprovar, remover) e a API não têm tela: null.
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
    case 'indicators':
    case 'reports':
    case 'profile':
      return { caminho: '/documentos', exato: false };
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
