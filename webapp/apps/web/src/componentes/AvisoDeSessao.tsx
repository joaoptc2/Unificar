/**
 * Faixa de sessão: a consulta do /me falhou DEPOIS de a tela já estar
 * montada (achados web-01, web-02 e web-06 da verificação do piloto).
 *
 * Antes, qualquer falha da busca em segundo plano do /me (ao voltar à aba)
 * trocava o shell inteiro por um alerta — ou, com 401, navegava para a
 * entrada — e desmontava o editor com o texto digitado. Agora a tela fica
 * como está e a faixa explica:
 *
 *  - sessão encerrada (401: Sair em outra aba, inatividade, teto): entrar de
 *    novo em outra aba e continuar aqui, sem perder o que está na tela;
 *  - falha passageira (rede, 502/503 na publicação): "tentando de novo", e o
 *    /me é repetido sozinho até voltar.
 */
import { useNavigate, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { BASE, ErroDaApi } from '../api';
import { AVISO_ALTERACOES, confirmarSaida, entradaComVolta, haAlteracoesNaoSalvas } from '../sessao';

export function AvisoDeSessao({ erro }: { erro: unknown }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const local = useLocation();
  const tentarDeNovo = () => void cliente.refetchQueries({ queryKey: ['me'] });

  if (erro instanceof ErroDaApi && erro.status === 401) {
    const irParaEntrada = () => {
      if (haAlteracoesNaoSalvas()) {
        if (!window.confirm(AVISO_ALTERACOES)) return;
        confirmarSaida();
      }
      cliente.clear();
      void navegar(entradaComVolta(local), { replace: true });
    };
    return (
      <div
        className="alert alert-warning d-flex flex-wrap align-items-center gap-2"
        role="alert"
        data-teste="sessao-encerrada"
      >
        <i className="bi bi-person-lock fs-5" aria-hidden="true" />
        <div className="flex-grow-1">
          <strong>Sua sessão terminou.</strong> O que está nesta tela continua aqui: entre de novo em outra
          aba e depois clique em “Continuar”.
        </div>
        <a
          className="btn btn-sm btn-primary"
          href={`${BASE}/entrar`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          Entrar de novo em outra aba
        </a>
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={tentarDeNovo}>
          Continuar
        </button>
        <button type="button" className="btn btn-sm btn-link" onClick={irParaEntrada}>
          Ir para a tela de entrada
        </button>
      </div>
    );
  }
  return (
    <div
      className="alert alert-warning d-flex flex-wrap align-items-center gap-2"
      role="status"
      data-teste="sem-conexao"
    >
      <span className="spinner-border spinner-border-sm" aria-hidden="true" />
      <div className="flex-grow-1">
        Sem conexão com o servidor; tentando de novo. O que está nesta tela continua aqui.
      </div>
      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={tentarDeNovo}>
        Tentar agora
      </button>
    </div>
  );
}
