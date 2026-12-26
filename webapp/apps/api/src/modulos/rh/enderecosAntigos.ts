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
 * Parte (b) (docs/porte-rh.md §21.3):
 *  - `page=expirations[&search=&type=&status=&p=]`, `action=create
 *    [&employee_id=]`, `action=edit&id=` (o link dos avisos da rotina) e
 *    `action=export` (o CSV é um botão: o link antigo abre a lista);
 *  - `page=schedules[&action=create&date=|edit&id=]`;
 *  - `page=vacations[&status=&p=|action=create|edit&id=]`;
 *  - `page=shifts[&department=&week=]`, `action=monthly|monthly_print
 *    [&mes=&department=]`;
 *  - `page=vaccines[&status=&vaccine_id=&department_id=]`,
 *    `action=requests[&status=]` e `action=catalog[&id=]` (a rota GET do
 *    catálogo no roteador do PHP, C/VaccineController.php:359-369: vai para a
 *    mesma aba `vaccines` da Administração);
 *  - `page=employees&action=show&id=N#tabVacinas` (o link dos avisos de
 *    vacina) → a ficha com o fragmento `vacinas` (a aba da tela);
 *  - `page=files&action=get&type=expiration|vaccine&id=`;
 *  - a aba `vaccines` da Administração (`[&id=]` abre a vacina em edição).
 *
 * As rotas só POST (salary_history, scores, compliments, dependents,
 * warnings, signatures, shifts swap/approve, vaccines store/validate/…) não
 * têm endereço a traduzir; as desconhecidas caem na entrada com
 * `exato: false`. As páginas, a aba e os tipos de download da parte (c)
 * (inclusive o canal de denúncias, `complaints`/`complaint_*`) ficam em
 * enderecosAntigosParteC.ts (docs/porte-rh-parte-c.md §3.5), chamado nos
 * blocos delimitados abaixo. Nenhum destino sai do domínio: o tradutor do
 * núcleo monta e confere o caminho.
 */
import { RH } from '@unificar/shared';
import { TIPOS_DOWNLOAD_RH } from './arquivos';
// parte (c): início
import { destinoDaParteC, painelDaParteC, tipoDeDownloadDaParteC } from './enderecosAntigosParteC';
// parte (c): fim
// parte (d): início
import { destinoDaParteD } from './enderecosAntigosParteD';
// parte (d): fim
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

function funcionarios(q: ConsultaAntiga, acao: string, fragmento?: string) {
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
      if (!id) return LISTA;
      // O link dos avisos de vacina (cron/check_vaccines.php:50) abre a aba Vacinas.
      return fragmento === 'tabVacinas'
        ? { caminho: `/rh/funcionarios/${id}`, fragmento: 'vacinas', exato: true }
        : { caminho: `/rh/funcionarios/${id}`, exato: true };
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
    case 'vaccines':
      // O catálogo (V/admin/vaccines.php): `id` abre a vacina em edição (C/VaccineController.php:362).
      return id
        ? { caminho: '/admin/rh/vacinas', consulta: [['editar', String(id)]] as const, exato: true }
        : { caminho: '/admin/rh/vacinas', exato: true };
    default:
      // birthdays (parte c) já saiu no painelDaParteC; o module.php não tem outras abas.
      return { caminho: '/admin/rh', exato: false };
  }
}

/** Sanitize::date (AAAA-MM-DD ou D/M/AAAA de calendário) → AAAA-MM-DD, ou ''. */
function dataOuVazio(q: ConsultaAntiga, nome: string): string {
  return RH.dataRh(get(q, nome)) ?? '';
}

function vencimentos(q: ConsultaAntiga, acao: string) {
  const id = idPositivo(q, 'id');
  switch (acao) {
    case 'create': {
      const emp = idPositivo(q, 'employee_id');
      return {
        caminho: '/rh/vencimentos/novo',
        consulta: [['funcionario', emp ? String(emp) : '']] as const,
        exato: true,
      };
    }
    case 'edit':
      return id
        ? { caminho: `/rh/vencimentos/${id}`, exato: true }
        : { caminho: '/rh/vencimentos', exato: false };
    case 'export':
      // O CSV sai por um botão da lista: o link antigo não baixa nada.
      return { caminho: '/rh/vencimentos', exato: false };
    default: {
      const pagina = idPositivo(q, 'p');
      return {
        caminho: '/rh/vencimentos',
        consulta: [
          ['busca', get(q, 'search')],
          ['tipo', get(q, 'type')],
          ['situacao', get(q, 'status')],
          ['pagina', pagina && pagina > 1 ? String(pagina) : ''],
        ] as const,
        exato: acao === 'index',
      };
    }
  }
}

function agenda(q: ConsultaAntiga, acao: string) {
  const id = idPositivo(q, 'id');
  if (acao === 'create')
    return { caminho: '/rh/agenda/novo', consulta: [['data', dataOuVazio(q, 'date')]] as const, exato: true };
  if (acao === 'edit')
    return id ? { caminho: `/rh/agenda/${id}`, exato: true } : { caminho: '/rh/agenda', exato: false };
  return { caminho: '/rh/agenda', exato: acao === 'index' };
}

function ferias(q: ConsultaAntiga, acao: string) {
  const id = idPositivo(q, 'id');
  if (acao === 'create') return { caminho: '/rh/ferias/nova', exato: true };
  if (acao === 'edit')
    return id ? { caminho: `/rh/ferias/${id}`, exato: true } : { caminho: '/rh/ferias', exato: false };
  const pagina = idPositivo(q, 'p');
  return {
    caminho: '/rh/ferias',
    consulta: [
      ['status', get(q, 'status')],
      ['pagina', pagina && pagina > 1 ? String(pagina) : ''],
    ] as const,
    exato: acao === 'index',
  };
}

function escalas(q: ConsultaAntiga, acao: string) {
  const dep = idPositivo(q, 'department');
  const departamento = dep ? String(dep) : '';
  if (acao === 'monthly' || acao === 'monthly_print') {
    const mes = get(q, 'mes');
    return {
      caminho: acao === 'monthly' ? '/rh/escalas/mensal' : '/rh/escalas/mensal/imprimir',
      consulta: [
        ['mes', /^\d{4}-\d{2}$/.test(mes) ? mes : ''],
        ['departamento', departamento],
      ] as const,
      exato: true,
    };
  }
  return {
    caminho: '/rh/escalas',
    consulta: [
      ['departamento', departamento],
      ['semana', dataOuVazio(q, 'week')],
    ] as const,
    exato: acao === 'index',
  };
}

function vacinas(q: ConsultaAntiga, acao: string) {
  // index.php?m=rh&page=vaccines&action=catalog[&id=N]: o PHP desenha o
  // catálogo também fora da Administração (conferência final da parte b).
  if (acao === 'catalog') return painel('vaccines', acao, idPositivo(q, 'id'));
  if (acao === 'requests') {
    return {
      caminho: '/rh/vacinas/solicitacoes',
      consulta: [['status', get(q, 'status')]] as const,
      exato: true,
    };
  }
  const vac = idPositivo(q, 'vaccine_id');
  const dep = idPositivo(q, 'department_id');
  return {
    caminho: '/rh/vacinas',
    consulta: [
      ['situacao', get(q, 'status')],
      ['vacina', vac ? String(vac) : ''],
      ['departamento', dep ? String(dep) : ''],
    ] as const,
    exato: acao === 'index',
  };
}

export const enderecosAntigosDoRh: MapaEnderecosAntigos = (q, via, fragmento) => {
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
      return pagina === 'users' ? LISTA : funcionarios(q, acao, fragmento);
    case 'expirations':
      return vencimentos(q, acao);
    case 'schedules':
      return agenda(q, acao);
    case 'vacations':
      return ferias(q, acao);
    case 'shifts':
      return escalas(q, acao);
    case 'vaccines':
      return vacinas(q, acao);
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
      // Só os tipos das partes (a) e (b) (TIPOS_DOWNLOAD_RH) e os da parte (c).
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
    // parte (d): início — Minha Área, solicitações, brindes, painel, busca e notificações (porte-rh-parte-d.md §3.3)
    case 'my':
    case 'requests':
    case 'rewards':
    case 'dashboard':
    case 'search':
    case 'notifications':
      return destinoDaParteD(pagina, acao, q, fragmento) ?? ENTRADA;
    // parte (d): fim
    default:
      return ENTRADA;
  }
};
