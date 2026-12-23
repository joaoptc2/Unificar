/**
 * Galeria de superfícies (core/views/surfaces.php; docs/porte-aparencia.md
 * AP62): todas as peças da interface com a identidade em uso — as cores e a
 * legibilidade de cada uma, botões, selos, alertas, formulário, tabela e o
 * "contrato do CSS livre" (as classes estáveis). Só o administrador global;
 * o item ativo do menu é "Aparência". É também a página que o teste visual
 * fotografa (e2e/aparencia-visual.spec.ts; AP63, XA16).
 */
import { Link, useOutletContext } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Aparencia, Nucleo } from '@unificar/shared';
import { api } from '../../../api';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../../componentes/Estados';
import type { ContextoShell } from '../../../componentes/Shell';
import { useTituloDaTela } from '../../../titulo';

const A = Aparencia;
const NIVEL = { ok: 'success', aviso: 'warning', erro: 'danger' } as const;
const VARIANTES = ['primary', 'secondary', 'success', 'warning', 'danger', 'info'] as const;

function Selo({ r }: { r: Aparencia.RelatorioContraste }) {
  return <span className={`badge text-bg-${NIVEL[r.nivel]}`}>{r.texto}</span>;
}

export function Galeria() {
  useTituloDaTela('Galeria de superfícies');
  const { me } = useOutletContext<ContextoShell>();
  const consulta = useQuery({
    queryKey: ['aparencia', 'galeria'],
    queryFn: () => api.get('/aparencia/galeria', A.Galeria),
    enabled: me.usuario.admin,
  });
  if (!me.usuario.admin) {
    return <PaginaDeErro status={403} mensagem={Nucleo.MENSAGENS_NUCLEO.acessoRestritoAdmin} />;
  }
  if (consulta.error) return <FalhaAoCarregar erro={consulta.error} />;
  if (!consulta.data) return <Carregando />;

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-grid-3x3-gap me-2" aria-hidden="true" />
          Galeria de superfícies
        </h1>
        <Link className="btn btn-outline-secondary" to="/admin/aparencia">
          <i className="bi bi-palette me-1" aria-hidden="true" />
          Voltar à Aparência
        </Link>
      </div>
      <p className="text-muted">
        Todas as peças da interface com a identidade em uso. Serve para conferir de uma vez o efeito de uma
        mudança de cor — e é esta página que o teste visual automatizado compara entre versões.
      </p>

      <div className="row g-3">
        <div className="col-12">
          <div className="card">
            <div role="heading" aria-level={2} className="card-header">
              Cores em uso e legibilidade
            </div>
            <div className="card-body">
              <div className="row g-2">
                {consulta.data.cores.map((c) => (
                  <div className="col-6 col-md-4 col-xl-2" key={c.chave}>
                    <div className="border rounded overflow-hidden h-100">
                      {/* A cor em uso é dado: por CSSOM (style), que a CSP permite. */}
                      <div className="portal-amostra-cor" style={{ background: c.cor, color: c.textoSobre }}>
                        <div className="fw-semibold small">{c.rotulo}</div>
                        <div className="small font-monospace">{c.cor}</div>
                      </div>
                      <div className="p-2 small">
                        <div>
                          texto sobre ela: <Selo r={c.sobreEla} />
                        </div>
                        <div className="mt-1">
                          ela sobre o fundo: <Selo r={c.noFundo} />
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="col-12 col-xl-6">
          <div className="card h-100">
            <div role="heading" aria-level={2} className="card-header">
              Botões, selos e alertas
            </div>
            <div className="card-body d-flex flex-column gap-3">
              <div className="d-flex flex-wrap gap-2">
                {VARIANTES.map((v) => (
                  <button key={v} type="button" className={`btn btn-${v} btn-sm`}>
                    {v}
                  </button>
                ))}
              </div>
              <div className="d-flex flex-wrap gap-2">
                {VARIANTES.map((v) => (
                  <button key={v} type="button" className={`btn btn-outline-${v} btn-sm`}>
                    outline
                  </button>
                ))}
              </div>
              <div className="d-flex flex-wrap gap-2">
                {[...VARIANTES, 'light', 'dark'].map((v) => (
                  <span key={v} className={`badge text-bg-${v}`}>
                    {v}
                  </span>
                ))}
              </div>
              {(
                [
                  ['success', 'Documento aprovado.'],
                  ['warning', 'Vence em 3 dias.'],
                  ['danger', 'Documento vencido.'],
                  ['info', 'Revisão agendada.'],
                ] as const
              ).map(([v, t]) => (
                <div key={v} className={`alert alert-${v} py-2 mb-0 small`}>
                  {t}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="col-12 col-xl-6">
          <div className="card h-100">
            <div role="heading" aria-level={2} className="card-header">
              Formulário e tabela
            </div>
            <div className="card-body">
              <div className="row g-2 mb-3">
                <div className="col-md-6">
                  <label className="form-label small" htmlFor="gsTexto">
                    Campo de texto
                  </label>
                  <input
                    className="form-control form-control-sm"
                    id="gsTexto"
                    defaultValue="Conteúdo de exemplo"
                  />
                </div>
                <div className="col-md-6">
                  <label className="form-label small" htmlFor="gsSel">
                    Seleção
                  </label>
                  <select className="form-select form-select-sm" id="gsSel">
                    <option>Todos os setores</option>
                  </select>
                </div>
                <div className="col-12">
                  <div className="form-check">
                    <input className="form-check-input" type="checkbox" id="gsChk" defaultChecked />
                    <label className="form-check-label small" htmlFor="gsChk">
                      Somente controlados
                    </label>
                  </div>
                  <div className="form-text">Texto de ajuda, no tom secundário.</div>
                </div>
              </div>
              <div className="table-responsive">
                <table className="table table-sm mb-0">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Título</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>POP-014</td>
                      <td>Higienização de mãos</td>
                      <td>
                        <span className="badge text-bg-success">Aprovado</span>
                      </td>
                    </tr>
                    <tr className="table-warning">
                      <td>PRO-008</td>
                      <td>Admissão de paciente</td>
                      <td>
                        <span className="badge text-bg-warning">Vencendo</span>
                      </td>
                    </tr>
                    <tr className="table-danger">
                      <td>IT-031</td>
                      <td>Calibração de bombas</td>
                      <td>
                        <span className="badge text-bg-danger">Vencido</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div className="col-12">
          <div className="card">
            <div role="heading" aria-level={2} className="card-header">
              <i className="bi bi-braces me-1" aria-hidden="true" />
              Contrato do CSS livre
            </div>
            <div className="card-body">
              <p className="small text-muted">
                Estas classes são <strong>estáveis</strong>: o CSS que o hospital escrever em Aparência
                &rsaquo; CSS livre pode se apoiar nelas, e elas não mudam de nome em atualizações. Qualquer
                outra classe pode mudar sem aviso — inclusive as do Bootstrap.
              </p>
              <div className="row g-2">
                {Object.entries(A.CLASSES_ESTAVEIS).map(([classe, desc]) => (
                  <div className="col-12 col-md-6 col-xl-3" key={classe}>
                    <div className="border rounded p-2 h-100">
                      <code className="small">{classe}</code>
                      <div className="small text-muted">{desc}</div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="small text-muted mt-3 mb-0">
                Prefira as variáveis a cores fixas: <code>var(--portal-primary)</code>,{' '}
                <code>var(--portal-border)</code>, <code>var(--portal-radius)</code>. Assim o seu CSS
                acompanha o tema, inclusive no modo escuro.
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
