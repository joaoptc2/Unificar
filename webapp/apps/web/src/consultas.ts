/**
 * Consultas compartilhadas (TanStack Query).
 */
import { useQuery } from '@tanstack/react-query';
import { MarcaPublica, MeResposta } from '@unificar/shared';
import { api, definirCsrf, definirUsuarioDaTela, ErroDaApi, usuarioAtualDaTela } from './api';
import { recomecarNovidades } from './notificacoes';
import { haAlteracoesNaoSalvas } from './sessao';

/** Códigos das recusas da própria tela ao adotar um /me novo (a faixa de sessão os explica). */
export const OUTRA_PESSOA = 'outra_pessoa';
export const TROCA_PENDENTE = 'troca_de_senha_pendente';

/** O último /me adotado: o que a tela mostra. */
let ultimo: MeResposta | undefined;

/** Ao trocar de pessoa SEM nada por salvar: as outras consultas eram da pessoa anterior. */
let aoTrocarDePessoa: () => void = () => undefined;
export function definirAoTrocarDePessoa(f: () => void): void {
  aoTrocarDePessoa = f;
}

/**
 * Busca o /me e decide se a tela pode adotá-lo. Com algo por salvar na tela,
 * o /me NÃO é adotado em silêncio quando:
 *  - é de outra pessoa (web-15: saiu-se e outra pessoa entrou neste
 *    navegador) — o topo mostraria o nome novo, o token novo iria junto e o
 *    Salvar gravaria o texto em nome dela;
 *  - pede a troca obrigatória de senha (web-17) — o shell iria para a troca
 *    e desmontaria o editor, sem perguntar, com o texto.
 * Nos dois casos a consulta falha com um código próprio: a tela continua com
 * o /me anterior e a faixa de sessão explica o que fazer.
 */
async function buscarMe(): Promise<MeResposta> {
  const me = await api.get('/auth/me', MeResposta);
  const daTela = usuarioAtualDaTela();
  const outraPessoa = daTela !== null && daTela !== me.usuario.id;
  if (haAlteracoesNaoSalvas()) {
    if (outraPessoa) {
      throw new ErroDaApi(
        409,
        OUTRA_PESSOA,
        `Outra pessoa entrou neste navegador (${me.usuario.nome}). O que está nesta tela continua aqui, ` +
          'mas não será gravado em nome dela.',
      );
    }
    if (me.usuario.trocarSenha && ultimo && !ultimo.usuario.trocarSenha) {
      throw new ErroDaApi(403, TROCA_PENDENTE, 'Sua senha precisa ser trocada antes de continuar.');
    }
  }
  if (outraPessoa) aoTrocarDePessoa();
  definirUsuarioDaTela(me.usuario.id);
  definirCsrf(me.csrf);
  ultimo = me;
  return me;
}

/** Entrar ou sair NESTA aba é a própria pessoa escolhendo: a tela adota quem vier. */
export function esquecerPessoaDaTela(): void {
  definirUsuarioDaTela(null);
  ultimo = undefined;
  recomecarNovidades();
}

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: buscarMe,
    // Falha passageira (rede, 502/503 na publicação) repete; recusa (401) não.
    // Com a tela já montada, o shell mostra a faixa e o /me é repetido a cada
    // 15 s até voltar (web-01, web-02) — sem desmontar o que está na tela.
    retry: (falhas, erro) =>
      !(erro instanceof ErroDaApi && erro.status >= 400 && erro.status < 500) && falhas < 2,
    refetchInterval: (q) => (q.state.status === 'error' && q.state.data !== undefined ? 15_000 : false),
    staleTime: 60_000,
  });
}

export function useMarcaPublica() {
  return useQuery({
    queryKey: ['marca'],
    queryFn: () => api.get('/marca', MarcaPublica),
    staleTime: 5 * 60_000,
  });
}
