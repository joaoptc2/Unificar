/**
 * Endereços antigos do Meu espaço (`index.php?m=meu&page=…`) para as telas
 * do app (docs/porte-meu-espaco.md §3.4, MS14). A página passa pelo mesmo
 * saneamento do roteador do PHP (strtolower e `[^a-z0-9\-]`, padrão 'hoje');
 * página desconhecida → sem destino (o PHP dá 404; DMS13). Os parâmetros só
 * seguem quando batem o formato (números, datas AAAA-MM-DD, valores da
 * lista); o resto é descartado. Nenhum destino sai do domínio: todo caminho
 * é relativo ao BASE_PATH e começa por '/meu'.
 */
import { Meu } from '@unificar/shared';
import {
  inteiroPositivoPhp,
  minusculasPhp,
  naoVazioPhp,
  type ConsultaAntiga,
  type DestinoNoModulo,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const FUNCOES: readonly string[] = Object.keys(Meu.DEFINICOES_FUNCOES);

type Par = readonly [string, string];

function pagina(q: ConsultaAntiga): string | null {
  if (!q.tem('page')) return 'hoje';
  const v = q.texto('page');
  if (v === undefined) return null; // page[]=…: o (string) do PHP dá "Array" → 404
  // strtolower do PHP 8 (só A–Z), depois o filtro do roteador
  return minusculasPhp(v).replace(/[^a-z0-9-]/g, '');
}

function inteiro(q: ConsultaAntiga, nome: string): Par[] {
  const n = inteiroPositivoPhp(q.texto(nome));
  return n === null ? [] : [[nome, String(n)]];
}

function dia(q: ConsultaAntiga, nome: string): Par[] {
  const v = q.texto(nome);
  return v !== undefined && DIA.test(v) ? [[nome, v]] : [];
}

function daLista(q: ConsultaAntiga, nome: string, lista: readonly string[]): Par[] {
  const v = q.texto(nome);
  return v !== undefined && lista.includes(v) ? [[nome, v]] : [];
}

/** `!empty($_GET[x])` vira `x=1`. */
function marcado(q: ConsultaAntiga, nome: string): Par[] {
  return naoVazioPhp(q.texto(nome)) ? [[nome, '1']] : [];
}

/** `isset($_GET[x])` vira `x=1`. */
function presente(q: ConsultaAntiga, nome: string): Par[] {
  return q.tem(nome) ? [[nome, '1']] : [];
}

function destino(caminho: string, consulta: Par[]): DestinoNoModulo {
  return consulta.length > 0 ? { caminho, consulta, exato: true } : { caminho, exato: true };
}

export const enderecosAntigosDoMeu: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') return null; // o Meu espaço não tem painel na Administração
  switch (pagina(q)) {
    case 'hoje':
      return destino('/meu', []);
    case 'agenda':
      return destino('/meu/agenda', [
        ...daLista(q, 'vista', Meu.VISOES_AGENDA),
        ...dia(q, 'ref'),
        ...dia(q, 'semana'),
        ...dia(q, 'dia'),
        ...inteiro(q, 'editar'),
      ]);
    case 'tarefas':
      return destino('/meu/tarefas', inteiro(q, 'editar'));
    case 'notas':
      return destino('/meu/notas', [...marcado(q, 'arquivadas'), ...inteiro(q, 'editar')]);
    case 'solicitacoes': {
      const busca = q.texto('q');
      return destino('/meu/solicitacoes', [
        ...daLista(q, 'aba', Meu.ABAS_SOLICITACOES),
        ...marcado(q, 'todas'),
        ...inteiro(q, 'ver'),
        ...presente(q, 'nova'),
        ...(busca !== undefined &&
        busca !== '' &&
        Array.from(busca).length <= Meu.LIMITES_MEU.caracteresBuscaPessoa
          ? ([['q', busca]] as Par[])
          : []),
      ]);
    }
    case 'formularios':
      return destino('/meu/formularios', [...inteiro(q, 'editar'), ...presente(q, 'novo')]);
    case 'formulario': {
      const id = inteiroPositivoPhp(q.texto('id'));
      return id === null ? null : destino(`/meu/formularios/${id}/responder`, []);
    }
    case 'email':
      return destino('/meu/email', [...presente(q, 'config'), ...inteiro(q, 'ver')]);
    case 'assistente':
      return destino('/meu/assistente', daLista(q, 'funcao', FUNCOES));
    default:
      return null;
  }
};
