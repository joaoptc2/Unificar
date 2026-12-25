/**
 * "Acesso ao sistema" — views/employees/_access.php (RHA71, RHA72), na ficha
 * e no formulário de edição: a conta do portal ligada ao funcionário, com
 * "Redefinir senha padrão", "Criar acesso padrão" e "Vincular a um usuário
 * existente…". As ações exigem employees.edit e funcionário não anonimizado.
 *
 * A senha inicial não aparece na tela nem nos avisos (padrão a confirmar
 * pelo dono, docs/porte-rh.md XR6): a regra é conhecida e é a que se mostra
 * — "data de nascimento (ddmmaaaa)". O PHP escrevia a senha calculada.
 *
 * DR19 (seg1-01): a lista de "Vincular a um usuário existente…" só traz conta
 * com permissões ou grupos além do perfil de funcionário (ou desativada) para
 * quem gerencia os acessos; ela vem marcada e o vínculo pede confirmação (o
 * servidor responde 409 "confirmar" e a tela repete com confirmar: true).
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisarRh, CHAVE, dataHoraBr, textoDoErro, useRh } from './comum';

export function PainelDeAcesso({
  funcionarioId,
  cpf,
  status,
  anonimizado,
  acesso,
}: {
  funcionarioId: number;
  /** O CPF formatado (o login padrão). */
  cpf: string;
  status: RH.StatusFuncionario;
  anonimizado: boolean;
  acesso: RH.FichaResposta['acesso'];
}) {
  const { pode, me } = useRh();
  const cliente = useQueryClient();
  const podeAgir = pode('employees.edit') && !anonimizado;
  const [ocupado, setOcupado] = useState(false);
  const [conta, setConta] = useState('');

  const livres = useQuery({
    queryKey: [...CHAVE.ficha(funcionarioId), 'contas-livres'],
    queryFn: () => api.get(`/rh/funcionarios/${funcionarioId}/acesso/contas-livres`, RH.ContasLivres),
    enabled: podeAgir && acesso === null,
  });

  /** fazer devolve null quando a pessoa desistiu na confirmação: nada a avisar. */
  async function agir(fazer: () => Promise<{ mensagem: string } | null>) {
    if (ocupado) return;
    setOcupado(true);
    try {
      const r = await fazer();
      if (r === null) return;
      avisarRh('sucesso', r.mensagem);
      setConta('');
    } catch (falha) {
      avisarRh('erro', textoDoErro(falha));
    } finally {
      setOcupado(false);
      await cliente.invalidateQueries({ queryKey: CHAVE.ficha(funcionarioId) });
      await cliente.invalidateQueries({ queryKey: CHAVE.funcionarios });
    }
  }

  function redefinir() {
    if (
      !window.confirm(
        'Redefinir a senha deste usuário para a senha padrão (data de nascimento, ddmmaaaa; sem data de nascimento válida, o CPF só com números)?',
      )
    )
      return;
    void agir(() => api.post(`/rh/funcionarios/${funcionarioId}/acesso/redefinir`, RH.MensagemResposta));
  }

  function vincular(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (conta === '') return;
    const enviar = (confirmar: boolean) =>
      api.post(`/rh/funcionarios/${funcionarioId}/acesso/vincular`, RH.MensagemResposta, {
        user_id: Number(conta),
        confirmar,
      });
    void agir(async () => {
      try {
        return await enviar(false);
      } catch (falha) {
        // DR19: conta com permissões além do perfil de funcionário — confirma e repete.
        if (!(falha instanceof ErroDaApi) || falha.status !== 409 || falha.codigo !== 'confirmar')
          throw falha;
        if (!window.confirm(`${falha.message}\n\nVincular mesmo assim?`)) return null;
        return enviar(true);
      }
    });
  }

  return (
    <section className="card border-0 shadow-sm mb-3" id="acesso" aria-labelledby="rh-acesso-titulo">
      <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
        <h2 className="h6 mb-0 fw-semibold" id="rh-acesso-titulo">
          <i className="bi bi-person-lock me-1" aria-hidden="true" /> Acesso ao sistema
        </h2>
        {acesso ? (
          <span className={`badge ${acesso.ativo ? 'bg-success' : 'bg-secondary'}`}>
            {acesso.ativo ? 'Ativo' : 'Inativo'}
          </span>
        ) : (
          <span className="badge bg-warning text-dark">Sem acesso</span>
        )}
      </div>
      <div className="card-body">
        {acesso && status === 'desligado' && acesso.ativo && (
          <div className="alert alert-warning py-2 small mb-3">
            <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" /> Funcionário{' '}
            <strong>desligado</strong> com usuário ainda <strong>ativo</strong> — o acesso ao portal continua
            funcionando. Ao salvar o desligamento pela ficha o usuário é desativado automaticamente; se
            necessário, desative-o na administração central.
          </div>
        )}
        {acesso ? (
          <>
            <div className="row g-2 mb-3">
              <div className="col-md-4">
                <small className="text-muted">Usuário (login)</small>
                <div>
                  <code>{acesso.login}</code>
                </div>
              </div>
              <div className="col-md-4">
                <small className="text-muted">Nome</small>
                <div className="text-break">{acesso.nome}</div>
              </div>
              <div className="col-md-4">
                <small className="text-muted">E-mail</small>
                <div className="text-truncate">
                  {acesso.email === null ? <span className="text-muted">— (sem e-mail)</span> : acesso.email}
                </div>
              </div>
              <div className="col-md-4">
                <small className="text-muted">Último acesso</small>
                <div>{acesso.ultimoAcesso ? dataHoraBr(acesso.ultimoAcesso) : 'Nunca acessou'}</div>
              </div>
              <div className="col-md-4">
                <small className="text-muted">Senha</small>
                <div>
                  {acesso.trocaObrigatoria ? (
                    <span className="badge bg-warning text-dark">Troca obrigatória no próximo login</span>
                  ) : (
                    <span className="badge bg-light text-dark border">Definida pelo usuário</span>
                  )}
                </div>
              </div>
              <div className="col-md-4">
                <small className="text-muted">Perfil</small>
                <div>
                  {acesso.admin ? (
                    <span className="badge bg-primary">Administrador global</span>
                  ) : (
                    <span className="badge bg-light text-dark border">Funcionário (portal)</span>
                  )}
                </div>
              </div>
            </div>
            {podeAgir && (
              <>
                <div className="d-flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-warning btn-sm"
                    onClick={redefinir}
                    disabled={ocupado}
                  >
                    <i className="bi bi-key me-1" aria-hidden="true" /> Redefinir senha padrão
                  </button>
                  {/* A tela de usuários da administração central é só do administrador global. */}
                  {me.usuario.admin && (
                    <Link to={`/admin/usuarios/${acesso.id}`} className="btn btn-outline-secondary btn-sm">
                      <i className="bi bi-shield-lock me-1" aria-hidden="true" /> Usuário na administração
                      central
                    </Link>
                  )}
                </div>
                <small className="text-muted d-block mt-2">
                  Login padrão: <code>{cpf}</code> (CPF) · senha padrão: data de nascimento no formato{' '}
                  <code>ddmmaaaa</code> (sem data de nascimento válida no cadastro, o CPF só com números).
                </small>
              </>
            )}
          </>
        ) : (
          <>
            <p className="text-muted mb-3">
              Este funcionário ainda não possui usuário para acessar o portal.
            </p>
            {podeAgir && (
              <div className="row g-3">
                <div className="col-md-6">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={ocupado}
                    onClick={() =>
                      void agir(() =>
                        api.post(`/rh/funcionarios/${funcionarioId}/acesso`, RH.MensagemResposta),
                      )
                    }
                  >
                    <i className="bi bi-person-plus me-1" aria-hidden="true" /> Criar acesso padrão
                  </button>
                  <small className="text-muted d-block mt-2">
                    Login <code>{cpf}</code> (CPF) · senha inicial: data de nascimento (<code>ddmmaaaa</code>;
                    sem data válida, o CPF só com números), com troca obrigatória no primeiro acesso.
                  </small>
                </div>
                <div className="col-md-6">
                  <form className="d-flex gap-2 align-items-start rh-vincular" onSubmit={vincular}>
                    <label className="visually-hidden" htmlFor={`rh-vincular-${funcionarioId}`}>
                      Vincular a um usuário existente
                    </label>
                    <select
                      id={`rh-vincular-${funcionarioId}`}
                      className="form-select form-select-sm"
                      required
                      value={conta}
                      onChange={(e) => setConta(e.target.value)}
                    >
                      <option value="">Vincular a um usuário existente…</option>
                      {livres.data?.contas.map((u) => (
                        <option
                          key={u.id}
                          value={String(u.id)}
                          data-confirmar={u.exigeConfirmacao || undefined}
                        >
                          {u.nome} ({u.login})
                          {u.exigeConfirmacao ? ' — com permissões além de funcionário' : ''}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="btn btn-outline-primary btn-sm text-nowrap"
                      disabled={ocupado}
                    >
                      <i className="bi bi-link-45deg" aria-hidden="true" /> Vincular
                    </button>
                  </form>
                  <small className="text-muted d-block mt-2">
                    {livres.data?.podeConfirmar
                      ? 'Usuários ainda sem vínculo com funcionário; os que têm permissões além de funcionário pedem confirmação.'
                      : 'Somente usuários ativos, sem permissões além de funcionário e ainda sem vínculo.'}
                  </small>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
