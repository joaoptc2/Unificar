/**
 * "Meu perfil" e "Meus acessos" (docs/porte-administracao.md AD8–AD10;
 * C/auth.php:577-640): o formulário com Nome, E-mail e Usuário (só
 * leitura), Telefone, "Salvar" e "Senha e 2FA"; ao lado, um módulo por
 * linha com "N/T permissões" e os grupos da pessoa. Os tetos de nome e
 * telefone (XA5) são conferidos antes do envio com as mesmas mensagens do
 * servidor. Conta que o Node não grava (administrador com o gravador pela
 * visão, DA2/XA27): o aviso no topo, Nome e Telefone só de leitura e o
 * "Salvar" desligado, como na "Senha e 2FA" (web2-01).
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
export const CHAVE_PERFIL = ['conta', 'perfil'] as const;

export function Perfil() {
  useTituloDaTela(M.meuPerfil);
  const cliente = useQueryClient();
  const perfil = useQuery({
    queryKey: CHAVE_PERFIL,
    queryFn: () => api.get('/conta/perfil', Administracao.Perfil),
  });
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [enviando, setEnviando] = useState(false);
  // web1-03: os campos vêm do servidor na carga e depois de salvar — não a
  // cada recarga ao voltar à aba ("Meus acessos" continua atualizando): com
  // o perfil mudado em outra aba, a volta apagava o que tinha sido digitado.
  const [sincronizar, setSincronizar] = useState(true);
  const dados = perfil.data;
  useEffect(() => {
    if (dados && sincronizar) {
      setNome(dados.nome);
      setTelefone(dados.telefone);
      setSincronizar(false);
    }
  }, [dados, sincronizar]);

  if (perfil.isPending) return <Carregando />;
  if (perfil.isError) return <FalhaAoCarregar erro={perfil.error} />;
  const p = perfil.data;
  const bloqueada = p.gravacaoBloqueada;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const problema = Administracao.problemaNoPerfil(nome.trim(), telefone.trim());
    if (problema) {
      avisar('erro', problema);
      return;
    }
    setEnviando(true);
    try {
      const r = await api.put('/conta/perfil', Administracao.RespostaComAviso, { nome, telefone });
      avisar('sucesso', r.mensagem);
      // O nome do topo vem do /me (a sessão acompanha, C/auth.php:168).
      await Promise.all([
        cliente.invalidateQueries({ queryKey: CHAVE_PERFIL }),
        cliente.invalidateQueries({ queryKey: ['me'] }),
      ]);
      // o que ficou gravado (aparado) volta aos campos
      setSincronizar(true);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o perfil.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-person me-2" aria-hidden="true" />
        {M.meuPerfil}
      </h1>
      {bloqueada && (
        <div className="alert alert-info">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          {M.contaDeAdministrador}
        </div>
      )}
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <div className="card">
            <div className="card-body">
              <form onSubmit={(e) => void salvar(e)}>
                <div className="mb-3">
                  <label className="form-label" htmlFor="perfil-nome">
                    Nome
                  </label>
                  <input
                    id="perfil-nome"
                    className="form-control"
                    required
                    maxLength={Administracao.LIMITES_CONTA.nome}
                    autoComplete="name"
                    readOnly={bloqueada}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="perfil-email">
                    E-mail
                  </label>
                  <input id="perfil-email" className="form-control" value={p.email} disabled />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="perfil-usuario">
                    Usuário
                  </label>
                  <input id="perfil-usuario" className="form-control" value={p.usuario} disabled />
                  {p.origem === 'moodle' && (
                    <div className="form-text">
                      <i className="bi bi-mortarboard me-1" aria-hidden="true" />
                      {M.contaVinculadaMoodle}
                    </div>
                  )}
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="perfil-telefone">
                    Telefone
                  </label>
                  <input
                    id="perfil-telefone"
                    className="form-control"
                    maxLength={Administracao.LIMITES_CONTA.telefone}
                    autoComplete="tel"
                    readOnly={bloqueada}
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                  />
                </div>
                <div className="d-flex flex-wrap gap-2">
                  <button className="btn btn-primary" disabled={enviando || bloqueada}>
                    Salvar
                  </button>
                  <Link className="btn btn-outline-secondary" to="/perfil/seguranca">
                    <i className="bi bi-shield-lock me-1" aria-hidden="true" />
                    Senha e 2FA
                  </Link>
                </div>
              </form>
            </div>
          </div>
        </div>
        <div className="col-12 col-lg-6">
          <div className="card">
            <div className="card-header">
              <h2 className="h6 mb-0 fw-normal">{M.meusAcessos}</h2>
            </div>
            <div className="card-body" data-teste="meus-acessos">
              {p.acessos.length === 0 && p.grupos.length === 0 && (
                <p className="text-muted small mb-0">Nenhuma permissão nos módulos.</p>
              )}
              {p.acessos.map((a) => (
                <div
                  className="d-flex justify-content-between align-items-center gap-2 border-bottom py-2"
                  key={a.slug}
                >
                  <span>
                    <i className={`bi ${a.icone} me-2`} aria-hidden="true" />
                    {a.nome}
                  </span>
                  <span className="badge text-bg-secondary">{M.permissoesDoModulo(a.efetivas, a.total)}</span>
                </div>
              ))}
              {p.grupos.length > 0 && (
                <div className="small text-muted mt-2">
                  Grupos:{' '}
                  {p.grupos.map((g) => (
                    <span className="badge text-bg-light border me-1" key={g}>
                      {g}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
