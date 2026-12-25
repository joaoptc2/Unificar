/**
 * Endereços antigos do RH, parte (a) → telas e rotas do app (docs/porte-rh.md
 * RHA108). Lidos como o roteador do PHP os lê (R/index.php:28-30): `page` e
 * `action` pelo Sanitize::get (só aparados, sem trocar a caixa — a tabela de
 * rotas compara exato), ids pelo Sanitize::int (dígitos e sinal).
 *
 *  - `m=rh` sem page → a entrada do módulo;
 *  - `page=employees[&action=show|edit|create|print][&id=]` e os filtros da
 *    lista (search, status, department, contract, p);
 *  - `page=documents&action=create&employee_id=&type=` e
 *    `page=certificates&action=create&employee_id=`;
 *  - `page=trainings`;
 *  - `page=files&action=get&type=document|certificate&id=` → a rota de
 *    download do app (os outros tipos são das partes b e c);
 *  - `page=departments|positions[&action=create|edit][&id=]` (o PHP já
 *    redirecionava para o painel, mantendo a ação e o id) e
 *    `m=admin&a=module&slug=rh&tab=departments|positions|access[&action=create|edit|reenvio][&id=]`.
 *
 * As rotas só POST (salary_history, scores, compliments, dependents,
 * warnings, signatures) não têm endereço a traduzir; as páginas das partes
 * (b) e (c) e as desconhecidas caem na entrada com `exato: false`. Nada de
 * `complaint_*` aqui (canal de denúncias, parte c). Nenhum destino sai do
 * domínio: o tradutor do núcleo monta e confere o caminho.
 */
import { RH } from '@unificar/shared';
import { TIPOS_DOWNLOAD_RH } from './arquivos';
// parte (c): início
import { destinoDaParteC, painelDaParteC, tipoDeDownloadDaParteC } from './enderecosAntigosParteC';
// parte (c): fim
import {
  minusculasPhp,
  nomeNormalizadoPhp,
  type ConsultaAntiga,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

const ENTRADA = { caminho: '/rh', exato: false } as const;

/** Sanitize::get: só aparado (e sem NUL); ausente = padrão. */
const get = (q: ConsultaAntiga, nome: string, padrao = ''): string => RH.stringRh(q.texto(nome) ?? padrao);
/** Sanitize::int($_GET[x] ?? 0) > 0, ou null. */
const idPositivo = (q: ConsultaAntiga, nome: string): number | null => {
  const n = RH.intRh(q.texto(nome) ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};

const LISTA = { caminho: '/rh/funcionarios', exato: false } as const;

function funcionarios(q: ConsultaAntiga, acao: string) {
  const id = idPositivo(q, 'id');
  switch (acao) {
    case 'index': {
      const departamento = idPositivo(q, 'department');
      const pagina = idPositivo(q, 'p');
      return {
        caminho: '/rh/funcionarios',
        consulta: [
          ['busca', get(q, 'search')],
          ['situacao', get(q, 'status')],
          ['departamento', departamento ? String(departamento) : ''],
          ['contrato', get(q, 'contract')],
          ['pagina', pagina && pagina > 1 ? String(pagina) : ''],
        ] as const,
        exato: true,
      };
    }
    case 'create':
      return { caminho: '/rh/funcionarios/novo', exato: true };
    case 'show':
      return id ? { caminho: `/rh/funcionarios/${id}`, exato: true } : LISTA;
    case 'edit':
      return id ? { caminho: `/rh/funcionarios/${id}/editar`, exato: true } : LISTA;
    case 'print':
      return id ? { caminho: `/rh/funcionarios/${id}/impressao`, exato: true } : LISTA;
    default:
      return LISTA;
  }
}

/**
 * Departamentos e cargos: a lista, "novo" e "editar" (fid2-06 da revisão 2:
 * o roteador do PHP preserva action=create|edit e id ao mandar para o painel,
 * R/index.php:67-76, RHA6; antes o app descartava e abria sempre a lista).
 * Editar sem id válido cai na lista (não exato), como o painel do PHP.
 */
function cadastroDoPainel(base: string, acao: string, id: number | null) {
  if (acao === 'create') return { caminho: `${base}/novo`, exato: true };
  if (acao === 'edit')
    return id ? { caminho: `${base}/${id}/editar`, exato: true } : { caminho: base, exato: false };
  return { caminho: base, exato: acao === 'index' };
}

/** As abas da Administração desta parte (admin_panel.php:36-40). */
function painel(aba: string, acao: string, id: number | null = null) {
  switch (aba) {
    case '':
      return { caminho: '/admin/rh', exato: true };
    case 'departments':
      return cadastroDoPainel('/admin/rh/departamentos', acao, id);
    case 'positions':
      return cadastroDoPainel('/admin/rh/cargos', acao, id);
    case 'access':
      if (acao === 'reenvio') return { caminho: '/admin/rh/acessos/reenvio', exato: true };
      return { caminho: '/admin/rh/acessos', exato: acao === 'index' };
    default:
      // birthdays e vaccines são das partes (b) e (c).
      return { caminho: '/admin/rh', exato: false };
  }
}

export const enderecosAntigosDoRh: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') {
    // index.php?m=admin&a=module&slug=rh&tab=...&action=... (admin_panel.php:31-32)
    // strtolower() do PHP 8 (só A–Z): toLowerCase() baixaria o sinal de Kelvin e o İ.
    const acao = minusculasPhp(get(q, 'action', 'index')).replace(/[^a-z0-9_]/g, '') || 'index';
    // parte (c): início — a aba Aniversariantes (A4)
    const dc = painelDaParteC(nomeNormalizadoPhp(q.texto('tab')));
    if (dc !== undefined) return dc;
    // parte (c): fim
    const d = painel(nomeNormalizadoPhp(q.texto('tab')), acao, idPositivo(q, 'id'));
    if (d.caminho === '/admin/rh/acessos/reenvio' && get(q, 'escopo') === 'todos') {
      return { ...d, consulta: [['escopo', 'todos']] };
    }
    return d;
  }

  if (q.texto('page') === undefined) return { caminho: '/rh', exato: true };
  const pagina = get(q, 'page', 'dashboard');
  const acao = get(q, 'action', 'index');

  // parte (c): início — as páginas da parte (c) (§3.5; XR225 substitui a XR22)
  const parteC = destinoDaParteC(q, pagina, acao);
  if (parteC !== undefined) return parteC;
  // parte (c): fim

  switch (pagina) {
    case 'logout':
    case 'login':
    case 'password_reset':
    case 'two_factor':
    case 'profile':
      return { caminho: '/', exato: false };
    case 'users':
    case 'employees':
      return pagina === 'users' ? LISTA : funcionarios(q, acao);
    case 'documents': {
      const emp = idPositivo(q, 'employee_id');
      if (acao !== 'create' || !emp) return LISTA;
      return {
        caminho: `/rh/funcionarios/${emp}/documentos/novo`,
        consulta: [['tipo', get(q, 'type')]],
        exato: true,
      };
    }
    case 'certificates': {
      const emp = idPositivo(q, 'employee_id');
      if (acao !== 'create' || !emp) return LISTA;
      return { caminho: `/rh/funcionarios/${emp}/atestados/novo`, exato: true };
    }
    case 'trainings':
      return { caminho: '/rh/treinamentos', exato: true };
    case 'files': {
      const tipo = get(q, 'type');
      const id = idPositivo(q, 'id');
      // Só os tipos desta parte (os outros chegam nas partes b e c).
      // parte (c): início — os tipos announcement, resume e complaint
      if (id && tipoDeDownloadDaParteC(tipo))
        return { caminho: `/api/rh/arquivos/${tipo}/${id}`, exato: true };
      // parte (c): fim
      if (!id || !Object.hasOwn(TIPOS_DOWNLOAD_RH, tipo)) return null;
      return { caminho: `/api/rh/arquivos/${tipo}/${id}`, exato: true };
    }
    case 'complaints':
    case 'complaint_track':
      // Canal de denúncias (parte c): nenhum destino no app até lá.
      return null;
    case 'departments':
    case 'positions':
      return painel(pagina, acao === 'create' || acao === 'edit' ? acao : 'index', idPositivo(q, 'id'));
    default:
      return ENTRADA;
  }
};
