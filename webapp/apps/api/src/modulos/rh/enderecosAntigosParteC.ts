/**
 * Endereços antigos das páginas da parte (c) do RH → destinos do app
 * (docs/porte-rh-parte-c.md §3.5, RHC8, XR205, XR216, XR225). O protocolo e
 * a chave do canal e o token da candidatura NUNCA passam para o destino:
 * são descartados (o PHP os aceitava na URL: PDR203, PDR215).
 *
 * Chamado do enderecosAntigos.ts comum (bloco delimitado da parte c).
 * `undefined` = página que não é desta parte (segue a regra comum).
 */
import { RH } from '@unificar/shared';
import {
  naoVazioPhp,
  type ConsultaAntiga,
  type DestinoNoModulo as DestinoAntigo,
} from '../../nucleo/tradutor';

type Destino = DestinoAntigo | null;

const texto = (q: ConsultaAntiga, nome: string, padrao = ''): string => RH.stringRh(q.texto(nome) ?? padrao);
const id = (q: ConsultaAntiga, nome: string): number | null => {
  const n = RH.intRh(q.texto(nome) ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const num = (q: ConsultaAntiga, nome: string): string => {
  const n = id(q, nome);
  return n ? String(n) : '';
};

/** A aba "Aniversariantes (A4)" do painel do módulo (RHC5). */
export function painelDaParteC(aba: string): Destino | undefined {
  if (aba === 'birthdays') return { caminho: '/admin/rh/aniversariantes', exato: true };
  return undefined;
}

/** Os tipos de download desta parte no `page=files&action=get` (RHC6). */
export function tipoDeDownloadDaParteC(tipo: string): boolean {
  return (RH.TIPOS_DOWNLOAD_PARTE_C as readonly string[]).includes(tipo);
}

export function destinoDaParteC(q: ConsultaAntiga, pagina: string, acao: string): Destino | undefined {
  const i = id(q, 'id');
  switch (pagina) {
    case 'birthdays': {
      const consulta = [
        ['mes', num(q, 'month')],
        ['ano', num(q, 'year')],
        ['departamento', num(q, 'department')],
      ] as const;
      // O cartaz com `pdf` (o `!empty($_GET['pdf'])` do BirthdayController)
      // abre já pedindo a impressão: o tradutor leva o pedido (revisão 2, fid2-06).
      return acao === 'print'
        ? {
            caminho: '/rh/aniversariantes/cartaz',
            consulta: [...consulta, ['pdf', naoVazioPhp(q.texto('pdf')) ? '1' : '']],
            exato: true,
          }
        : { caminho: '/rh/aniversariantes', consulta, exato: true };
    }
    case 'recruitment':
      if (acao === 'create') return { caminho: '/rh/recrutamento/nova', exato: true };
      if ((acao === 'show' || acao === 'edit') && i) {
        return {
          caminho: acao === 'show' ? `/rh/recrutamento/${i}` : `/rh/recrutamento/${i}/editar`,
          exato: true,
        };
      }
      return {
        caminho: '/rh/recrutamento',
        consulta: [['situacao', texto(q, 'status')]],
        exato: acao === 'index',
      };
    case 'talent_pool':
      if (acao === 'show' && i) return { caminho: `/rh/banco-de-talentos/${i}`, exato: true };
      if (acao === 'export') return { caminho: '/rh/banco-de-talentos', exato: false };
      return {
        caminho: '/rh/banco-de-talentos',
        consulta: [
          ['busca', texto(q, 'search')],
          ['area', texto(q, 'area')],
          ['pagina', (id(q, 'p') ?? 0) > 1 ? num(q, 'p') : ''],
        ],
        exato: acao === 'index',
      };
    case 'public_recruitment': {
      if (acao === 'apply') {
        const vaga = id(q, 'job_id');
        return vaga
          ? { caminho: `/publico/rh/vagas/${vaga}`, exato: true }
          : { caminho: '/publico/rh/vagas', exato: false };
      }
      // O token da candidatura é descartado (XR216).
      if (acao === 'track') return { caminho: '/publico/rh/vagas/acompanhar', exato: false };
      return { caminho: '/publico/rh/vagas', exato: acao === 'index' };
    }
    case 'privacy':
      return { caminho: '/publico/rh/privacidade', exato: true };
    case 'onboarding':
      if (acao === 'show' && i) return { caminho: `/rh/onboarding/modelos/${i}`, exato: true };
      if (acao === 'create_template') return { caminho: '/rh/onboarding/modelos/novo', exato: true };
      if (acao === 'assign') return { caminho: '/rh/onboarding/atribuir', exato: true };
      if (acao === 'progress') {
        const f = id(q, 'employee_id');
        if (f) return { caminho: `/rh/onboarding/funcionarios/${f}`, exato: true };
      }
      return { caminho: '/rh/onboarding', exato: acao === 'index' };
    case 'announcements':
      if (acao === 'create') return { caminho: '/rh/comunicados/novo', exato: true };
      if (acao === 'edit' && i) return { caminho: `/rh/comunicados/${i}/editar`, exato: true };
      if (acao === 'read' && i) return { caminho: `/rh/comunicados/${i}`, exato: true };
      return { caminho: '/rh/comunicados', exato: acao === 'index' };
    case 'surveys':
      if (acao === 'create') return { caminho: '/rh/pesquisas/nova', exato: true };
      if (acao === 'edit' && i) return { caminho: `/rh/pesquisas/${i}/editar`, exato: true };
      if (acao === 'show' && i) return { caminho: `/rh/pesquisas/${i}`, exato: true };
      return { caminho: '/rh/pesquisas', exato: acao === 'index' };
    case 'complaints':
      if (acao === 'show' && i) return { caminho: `/rh/denuncias/${i}`, exato: true };
      return { caminho: '/rh/denuncias', exato: acao === 'index' };
    case 'complaint_track':
      // Protocolo e chave descartados (XR205): o acompanhamento só por POST.
      return {
        caminho: '/canal/acompanhar',
        exato: q.texto('protocol') === undefined && q.texto('key') === undefined,
      };
    case 'my':
      // As leituras do portal. O resto da Minha Área (inclusive a aba
      // `denuncias`, que desde a junção da etapa 6d é uma aba de verdade) é
      // da parte (d): enderecosAntigosParteD.ts.
      if (acao === 'announcement' && i) return { caminho: `/rh/comunicados/${i}/ler`, exato: true };
      if (acao === 'survey' && i) return { caminho: `/rh/pesquisas/${i}/responder`, exato: true };
      return undefined;
    default:
      return undefined;
  }
}
