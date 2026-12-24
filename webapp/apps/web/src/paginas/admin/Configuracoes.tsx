/**
 * Administração > Configurações (docs/porte-administracao.md AD57–AD64;
 * C/admin.php:1160-1394): "Geral" (nome da organização, unidade padrão e os
 * intervalos do sino), "Limpeza automática" (os prazos, "Simular (só
 * contar)" e "Limpar agora") e os cartões de status do e-mail e do Moodle.
 *
 * Divergências (§5): o bloco HTTPS e HSTS sai da tela (XA15: quem manda é o
 * Nginx; as chaves ficam intocadas para o PHP de retorno); o status do
 * e-mail é o da configuração efetiva, e o "arquivo" é o webapp.env (DA5); a
 * nota da retenção dos pacotes de backup sai (DA1, AD111); "Limpar agora"
 * exige o backup do dia e a trava da rotina (XA16: o 409 do servidor vira
 * o aviso de erro).
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao, Nucleo } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { dataHoraBr } from '../../formatos';
import { useTituloDaTela } from '../../titulo';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO } from './comum';

const M = Administracao.MENSAGENS_ADMINISTRACAO;
const N = Nucleo.MENSAGENS_NUCLEO;

export function Configuracoes() {
  useTituloDaTela('Configurações');
  const config = useQuery({
    queryKey: CHAVES_ADMIN.configuracoes,
    queryFn: () => api.get('/admin/configuracoes', Administracao.Configuracoes),
    ...OPCOES_DE_FORMULARIO,
  });
  if (config.isPending) return <Carregando />;
  if (config.isError) return <FalhaAoCarregar erro={config.error} />;
  const c = config.data;
  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-sliders me-2" aria-hidden="true" />
        Configurações
      </h1>
      <div className="row g-3">
        <div className="col-12 col-lg-6">
          <CartaoGeral key={config.dataUpdatedAt} geral={c.geral} />
        </div>
        <div className="col-12">
          <CartaoLimpeza key={config.dataUpdatedAt} limpeza={c.limpeza} />
        </div>
        <div className="col-12 col-lg-6">
          <CartaoEmail email={c.email} />
          <CartaoMoodle moodle={c.moodle} />
        </div>
      </div>
    </>
  );
}

function CartaoGeral({ geral }: { geral: Administracao.Configuracoes['geral'] }) {
  const cliente = useQueryClient();
  const [nome, setNome] = useState(geral.nomeOrganizacao);
  const [unidade, setUnidade] = useState(String(geral.unidadePadrao));
  const [ativo, setAtivo] = useState(String(geral.sinoAtivo));
  const [oculto, setOculto] = useState(String(geral.sinoOculto));
  const [enviando, setEnviando] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.put('/admin/configuracoes/geral', Administracao.RespostaComAviso, {
        nomeOrganizacao: nome,
        unidadePadrao: unidade,
        sinoAtivo: ativo,
        sinoOculto: oculto,
      });
      avisar('sucesso', r.mensagem);
      // O nome da organização vai para o topo, e os intervalos do sino valem para o poller.
      await Promise.all([
        cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.configuracoes }),
        cliente.invalidateQueries({ queryKey: ['me'] }),
      ]);
    } catch (falha) {
      avisar(
        'erro',
        falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar as configurações.',
      );
    } finally {
      setEnviando(false);
      window.scrollTo(0, 0);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">Geral</h2>
      </div>
      <div className="card-body">
        <form onSubmit={(e) => void salvar(e)}>
          <div className="mb-3">
            <label className="form-label" htmlFor="cfg-org">
              Nome da organização (exibido no topo)
            </label>
            <input
              id="cfg-org"
              className="form-control"
              maxLength={190}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
            />
          </div>
          <div className="mb-3">
            <label className="form-label" htmlFor="cfg-unidade">
              ID da unidade padrão (módulos multi-unidade legados)
            </label>
            <input
              id="cfg-unidade"
              type="number"
              className="form-control"
              aria-describedby="cfg-unidade-ajuda"
              value={unidade}
              onChange={(e) => setUnidade(e.target.value)}
            />
            <div className="form-text" id="cfg-unidade-ajuda">
              Usado pelos módulos Documentos e Manutenção, que herdaram estrutura multi-unidade.
            </div>
          </div>
          <hr />
          <h3 className="h6">
            <i className="bi bi-bell me-1" aria-hidden="true" />
            Notificações
          </h3>
          <p className="small text-muted">
            De quanto em quanto tempo o sino procura novidades. Valores menores deixam a notificação mais
            imediata e aumentam o número de consultas; a aba em segundo plano usa o intervalo maior.
          </p>
          <div className="row g-3">
            <div className="col-6">
              <label className="form-label" htmlFor="cfg-sino-ativo">
                Aba à frente (segundos)
              </label>
              <input
                id="cfg-sino-ativo"
                type="number"
                className="form-control"
                min={2}
                max={120}
                value={ativo}
                onChange={(e) => setAtivo(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label" htmlFor="cfg-sino-oculto">
                Aba em segundo plano (segundos)
              </label>
              <input
                id="cfg-sino-oculto"
                type="number"
                className="form-control"
                min={10}
                max={600}
                value={oculto}
                onChange={(e) => setOculto(e.target.value)}
              />
            </div>
          </div>
          <div className="form-text mb-3">Padrão: 5 s e 20 s (a mesma ordem de grandeza do chat).</div>
          <p className="small text-muted">
            <i className="bi bi-shield-lock me-1" aria-hidden="true" />O redirecionamento para https e o HSTS
            são configurados no servidor web (Nginx), não nesta tela.
          </p>
          <button className="btn btn-primary" disabled={enviando}>
            Salvar
          </button>
        </form>
      </div>
    </div>
  );
}

/** O aviso da limpeza como o PHP monta (C/admin.php:1512-1521). */
function avisoDaLimpeza(r: Nucleo.ResultadoLimpeza): void {
  const linhas = Object.values(r.itens)
    .filter((i) => i && i.qtd > 0)
    .map((i) => `${i.rotulo}: ${i.qtd}`);
  const resumo = linhas.length === 0 ? N.limpezaNadaForaDoPrazo : linhas.join(' · ');
  const texto = r.simulado ? N.limpezaSimulada(r.total, resumo) : N.limpezaConcluida(r.total, resumo);
  avisar(r.total > 0 ? 'sucesso' : 'info', texto);
}

function CartaoLimpeza({ limpeza }: { limpeza: Administracao.Configuracoes['limpeza'] }) {
  const cliente = useQueryClient();
  const [ligada, setLigada] = useState(limpeza.ligada);
  const [prazos, setPrazos] = useState<Record<string, string>>(() =>
    Object.fromEntries(Nucleo.NOMES_ALVOS_LIMPEZA.map((a) => [a, String(limpeza.prazos[a] ?? '')])),
  );
  const [ocupado, setOcupado] = useState(false);

  async function executar(acao: () => Promise<void>, erro: string) {
    setOcupado(true);
    try {
      await acao();
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : erro);
    } finally {
      setOcupado(false);
      window.scrollTo(0, 0);
    }
  }

  const salvar = (e: FormEvent) => {
    e.preventDefault();
    void executar(async () => {
      const r = await api.put('/admin/configuracoes/limpeza', Administracao.RespostaComAviso, {
        ligada,
        prazos,
      });
      avisar('sucesso', r.mensagem);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.configuracoes });
    }, 'Não foi possível salvar os prazos.');
  };
  const simular = () =>
    void executar(async () => {
      avisoDaLimpeza(await api.get('/admin/limpeza/simulacao', Nucleo.ResultadoLimpeza));
    }, 'Não foi possível simular a limpeza.');
  const limparAgora = () => {
    if (!window.confirm(M.confirmarLimpar)) return;
    void executar(async () => {
      avisoDaLimpeza(await api.post('/admin/limpeza/executar', Nucleo.ResultadoLimpeza));
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.configuracoes });
    }, 'Não foi possível executar a limpeza.');
  };

  return (
    <div className="card mb-3">
      <div className="card-header d-flex flex-wrap align-items-center gap-2">
        <h2 className="h6 mb-0 fw-normal">
          <i className="bi bi-trash3 me-1" aria-hidden="true" />
          Limpeza automática
        </h2>
        <span className="ms-auto small text-muted" data-teste="ultima-limpeza">
          {limpeza.ultimaExecucao
            ? `última execução em ${dataHoraBr(limpeza.ultimaExecucao)} (${limpeza.ultimaContagem ?? 0} registro(s) removidos)`
            : 'ainda não executou'}
        </span>
      </div>
      <div className="card-body">
        <p className="text-muted small">
          Por quantos dias cada tipo de registro é guardado. Passado o prazo, o cron apaga —{' '}
          <strong>0 significa nunca apagar</strong>. O que ainda está em uso nunca é removido: notificação não
          lida, e-mail pendente na fila e o backup mais recente ficam.
        </p>
        <form onSubmit={salvar}>
          <div className="form-check form-switch mb-3">
            <input
              className="form-check-input"
              type="checkbox"
              role="switch"
              id="cfg-limpeza-ligada"
              checked={ligada}
              onChange={(e) => setLigada(e.target.checked)}
            />
            <label className="form-check-label" htmlFor="cfg-limpeza-ligada">
              Executar a limpeza junto com a rotina periódica (cron)
            </label>
          </div>
          <div className="row g-3">
            {Nucleo.NOMES_ALVOS_LIMPEZA.map((alvo) => {
              const def = Nucleo.ALVOS_LIMPEZA[alvo];
              return (
                <div className="col-12 col-md-6 col-xl-4" key={alvo}>
                  <label className="form-label" htmlFor={`cl_${alvo}`}>
                    {def.rotulo}
                  </label>
                  <div className="input-group">
                    <input
                      type="number"
                      className="form-control"
                      id={`cl_${alvo}`}
                      min={0}
                      max={Nucleo.LIMPEZA.prazoMax}
                      aria-describedby={`cl_${alvo}_ajuda`}
                      value={prazos[alvo] ?? ''}
                      onChange={(e) => setPrazos((p) => ({ ...p, [alvo]: e.target.value }))}
                    />
                    <span className="input-group-text">dias</span>
                  </div>
                  <div className="form-text" id={`cl_${alvo}_ajuda`}>
                    {def.detalhe}
                    {def.piso > 0 && (
                      <>
                        <br />
                        Mínimo {def.piso} dias (ou 0 para nunca apagar).
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="d-flex flex-wrap gap-2 mt-3">
            <button className="btn btn-primary" disabled={ocupado}>
              <i className="bi bi-check-lg me-1" aria-hidden="true" />
              Salvar prazos
            </button>
            <button type="button" className="btn btn-outline-secondary" disabled={ocupado} onClick={simular}>
              <i className="bi bi-search me-1" aria-hidden="true" />
              Simular (só contar)
            </button>
            <button type="button" className="btn btn-outline-danger" disabled={ocupado} onClick={limparAgora}>
              <i className="bi bi-trash3 me-1" aria-hidden="true" />
              Limpar agora
            </button>
          </div>
        </form>
        <p className="small text-muted mt-3 mb-0">
          A retenção das cópias de segurança do banco segue a rotina de backup do servidor (7 diárias, 4
          semanais e 12 mensais): veja <Link to="/admin/backup">Administração › Backup</Link>.
        </p>
      </div>
    </div>
  );
}

function CartaoEmail({ email }: { email: Administracao.Configuracoes['email'] }) {
  return (
    <div className="card mb-3">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">E-mail (SMTP)</h2>
      </div>
      <div className="card-body" data-teste="status-email">
        {email.ligado ? (
          <p className="mb-0">
            <span className="badge text-bg-success">Habilitado</span>{' '}
            <span className="small text-muted">
              {email.host}:{email.porta} · de {email.remetente}
            </span>
          </p>
        ) : (
          <>
            <p>
              <span className="badge text-bg-secondary">Desabilitado</span>
            </p>
            <p className="small text-muted mb-0">
              Habilite em <Link to="/admin/email">Administração › E-mail</Link> (ou no bloco{' '}
              <code>MAIL_*</code> do <code>webapp.env</code>) para o envio de comunicados, pesquisas, alertas
              de vencimento e redefinição de senha. Os envios ficam na{' '}
              <Link to="/admin/email/fila">fila de e-mails</Link>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function CartaoMoodle({ moodle }: { moodle: Administracao.Configuracoes['moodle'] }) {
  return (
    <div className="card">
      <div className="card-header">
        <h2 className="h6 mb-0 fw-normal">Integração Moodle</h2>
      </div>
      <div className="card-body">
        {moodle.ligado ? (
          <>
            <p>
              <span className="badge text-bg-success">Habilitada</span>
            </p>
            <dl className="row small mb-0">
              <dt className="col-4">URL</dt>
              <dd className="col-8 text-break">{moodle.url}</dd>
              <dt className="col-4">Serviço</dt>
              <dd className="col-8">{moodle.servico}</dd>
              <dt className="col-4">Token admin</dt>
              <dd className="col-8">{moodle.tokenConfigurado ? 'configurado' : '—'}</dd>
            </dl>
          </>
        ) : (
          <>
            <p>
              <span className="badge text-bg-secondary">Desabilitada</span>
            </p>
            <p className="small text-muted mb-0">
              Habilite no bloco <code>MOODLE_*</code> do <code>webapp.env</code> para permitir login com
              credenciais do Moodle e auto-provisionamento de usuários.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
