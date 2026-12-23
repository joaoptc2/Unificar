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
import { OUTRA_PESSOA, TROCA_PENDENTE } from '../consultas';
import { avisoDeAlteracoes, confirmarSaida, entradaComVolta, haAlteracoesNaoSalvas } from '../sessao';

export function AvisoDeSessao({ erro }: { erro: unknown }) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const local = useLocation();
  const tentarDeNovo = () =>
    void (async () => {
      await cliente.refetchQueries({ queryKey: ['me'] });
      // web-09: o que a tela pediu enquanto a sessão estava fora (e falhou)
      // é buscado de novo junto — senão a tela continuava em "Sessão
      // encerrada" mesmo com a sessão de volta.
      await cliente.refetchQueries({
        type: 'active',
        predicate: (q) => q.queryKey[0] !== 'me' && q.state.status === 'error',
      });
    })();

  const irParaEntrada = () => {
    if (haAlteracoesNaoSalvas()) {
      if (!window.confirm(avisoDeAlteracoes())) return;
      confirmarSaida();
    }
    cliente.clear();
    void navegar(entradaComVolta(local), { replace: true });
  };

  // web-15: outra pessoa entrou neste navegador com algo por salvar na tela.
  if (erro instanceof ErroDaApi && erro.codigo === OUTRA_PESSOA) {
    return (
      <div
        className="alert alert-danger d-flex flex-wrap align-items-center gap-2"
        role="alert"
        data-teste="outra-pessoa"
      >
        <i className="bi bi-people fs-5" aria-hidden="true" />
        <div className="flex-grow-1">
          <strong>{erro.message}</strong> Copie o texto se precisar, saia da conta dessa pessoa e entre de
          novo com a sua; depois clique em “Continuar”.
        </div>
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={tentarDeNovo}>
          Continuar
        </button>
        <button type="button" className="btn btn-sm btn-link" onClick={irParaEntrada}>
          Ir para a tela de entrada
        </button>
      </div>
    );
  }

  // web-17: troca obrigatória de senha marcada com algo por salvar na tela.
  if (erro instanceof ErroDaApi && erro.codigo === TROCA_PENDENTE) {
    return (
      <div
        className="alert alert-warning d-flex flex-wrap align-items-center gap-2"
        role="alert"
        data-teste="troca-pendente"
      >
        <i className="bi bi-shield-lock fs-5" aria-hidden="true" />
        <div className="flex-grow-1">
          <strong>{erro.message}</strong> O que está nesta tela continua aqui: troque a senha em outra aba e
          depois clique em “Continuar”.
        </div>
        <a
          className="btn btn-sm btn-primary"
          href={`${BASE}/trocar-senha`}
          target="_blank"
          rel="noopener noreferrer"
        >
          <i className="bi bi-box-arrow-up-right me-1" aria-hidden="true" />
          Trocar a senha em outra aba
        </a>
        <button type="button" className="btn btn-sm btn-outline-primary" onClick={tentarDeNovo}>
          Continuar
        </button>
      </div>
    );
  }

  if (erro instanceof ErroDaApi && erro.status === 401) {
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
