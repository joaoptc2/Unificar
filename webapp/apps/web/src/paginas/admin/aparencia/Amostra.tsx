/**
 * Página de amostra da Administração › Aparência (core/views/appearance_preview.php;
 * docs/porte-aparencia.md AP38, AP54, XA6, XA11, XA18): topo, menu lateral
 * com selo, quatro números, tabela, formulário, os quatro alertas, abas,
 * barra de progresso e um gráfico com a paleta — montados com as regras
 * REAIS do app (o portal.css) e as variáveis do módulo único dos Tokens.
 *
 * Duas portas, fora do shell e só para o administrador global:
 *  - `/admin/aparencia/amostra`, dentro do <iframe> da tela: recebe os
 *    valores do formulário por postMessage (PreVisualizacao), a cada pausa;
 *  - `/admin/aparencia/temas/:id/amostra`, em outra aba ("Ver antes de
 *    aplicar"): os valores normalizados de um tema salvo (XA11).
 *
 * As folhas da marca em uso são desligadas: a amostra aplica as próprias por
 * folha construída (adoptedStyleSheets, permitida pela CSP sem estilo
 * inline) — o bloco de variáveis (`cssDaMarca`), os ajustes da amostra e,
 * por último, o CSS livre filtrado de novo pelo `sanitizarCss`, como o PHP.
 * O nome curto é o do formulário, e o topo segue a mesma `topoEscuro` do
 * shell (XA18; no PHP, o nome era o salvo e o topo tinha regra própria).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { sanitizarCss } from '@unificar/documentos/css';
import { Aparencia, Nucleo, type MeResposta } from '@unificar/shared';
import { api, BASE } from '../../../api';
import { ComSessao, TelaSimples } from '../../../componentes/ComSessao';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../../componentes/Estados';
import { MENSAGEM_CONTEUDO, MENSAGEM_PRONTA } from '../../../componentes/PreVisualizacao';
import { classeDoCorpo, desligarFolhasDaMarca } from '../../../marca';

const A = Aparencia;

/** O que a tela manda para a amostra a cada pausa. */
export interface ConteudoDaAmostra {
  /** Valores já normalizados (normalizarTudo, AP42). */
  valores: Aparencia.ValoresMarca;
  esquema: 'claro' | 'escuro';
  nomeCurto: string;
  /** Onde o navegador busca os uploads (para o url('uploads/…') do CSS livre). */
  baseUploads: string;
}

/**
 * Os ajustes da amostra (appearance_preview.php:27-35): o topo e o menu
 * presos ao quadro, não à janela. Entram DEPOIS do bloco de variáveis e
 * ANTES do CSS livre, com a mesma especificidade do PHP — o CSS do
 * administrador vence, como na página real. E o gráfico em SVG com a paleta
 * (no PHP, Chart.js do CDN; aqui, desenho próprio com as mesmas cores).
 */
const AJUSTES = `
body.portal-body { padding-top: 0; }
.portal-topbar { position: static !important; }
.portal-shell { min-height: 0; }
.portal-sidebar { position: static !important; }
.portal-main { margin-left: 0 !important; }
.portal-content { padding: 1rem; }
.amostra-grafico { width: 100%; height: auto; display: block; font-family: var(--portal-font); }
.amostra-grafico .grade { stroke: var(--portal-border); stroke-width: 1; }
.amostra-grafico .rotulo { fill: var(--portal-muted); font-size: 12px; }
.amostra-grafico .serie-0 { fill: var(--portal-primary); }
.amostra-grafico .serie-1 { fill: var(--portal-accent); }
.amostra-barra-progresso { height: 10px; }
.amostra-barra-progresso .progress-bar { width: 72%; }
`;

/**
 * As três folhas da amostra, construídas uma vez e trocadas por replaceSync.
 * O url('uploads/…') do CSS livre aponta para a base dos uploads, como o
 * css-livre.css do servidor (XA2).
 */
function aplicarFolhas(c: ConteudoDaAmostra, folhas: CSSStyleSheet[]): void {
  const v = { ...c.valores };
  if (c.esquema === 'escuro') v.theme_mode = 'escuro';
  else if (v.theme_mode === 'auto') v.theme_mode = 'claro';
  const [marca, ajustes, livre] = folhas as [CSSStyleSheet, CSSStyleSheet, CSSStyleSheet];
  // O fundo da entrada não entra: a amostra é uma página do shell (body.portal-body).
  marca.replaceSync(A.fontesDaFolha(BASE, v.font) + A.cssDaMarca(v, null) + A.cssDoAppDaMarca(v));
  ajustes.replaceSync(AJUSTES);
  const base = c.baseUploads.replace(/\/+$/, '');
  livre.replaceSync(
    A.cssLivreParaServir(sanitizarCss(v.custom_css)).replace(
      /url\('uploads\/([^']*)'\)/g,
      (_m, resto: string) => `url('${base}/${resto}')`,
    ),
  );
}

/** As folhas da amostra no documento, depois de desligar as da marca em uso. */
function useFolhasDaAmostra(conteudo: ConteudoDaAmostra | null): void {
  const folhas = useRef<CSSStyleSheet[] | null>(null);
  useEffect(() => {
    classeDoCorpo('portal-body');
    desligarFolhasDaMarca();
    document.title = 'Pré-visualização';
    const criadas = [new CSSStyleSheet(), new CSSStyleSheet(), new CSSStyleSheet()];
    folhas.current = criadas;
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, ...criadas];
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((f) => !criadas.includes(f));
    };
  }, []);
  useEffect(() => {
    if (conteudo && folhas.current) aplicarFolhas(conteudo, folhas.current);
  }, [conteudo]);
}

/** O gráfico de barras da amostra: Publicados × Revisados, Jan a Jun (a mesma série do PHP). */
function Grafico() {
  const meses = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun'];
  const series = [
    { nome: 'Publicados', dados: [12, 19, 9, 17, 14, 21] },
    { nome: 'Revisados', dados: [7, 11, 6, 9, 12, 8] },
  ];
  const largura = 1000;
  const altura = 360;
  const esq = 40;
  const topo = 10;
  const baixo = 300;
  const maximo = 22;
  const y = (n: number) => baixo - ((baixo - topo) * n) / maximo;
  const grupo = (largura - esq) / meses.length;
  const barra = grupo * 0.32;
  return (
    <svg
      className="amostra-grafico"
      viewBox={`0 0 ${largura} ${altura}`}
      role="img"
      aria-label="Gráfico de barras: documentos publicados e revisados por mês"
    >
      {[0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22].map((n) => (
        <g key={n}>
          <line className="grade" x1={esq} x2={largura} y1={y(n)} y2={y(n)} />
          <text className="rotulo" x={esq - 8} y={y(n) + 4} textAnchor="end">
            {n}
          </text>
        </g>
      ))}
      {meses.map((m, i) => {
        const x0 = esq + i * grupo + grupo / 2 - barra;
        return (
          <g key={m}>
            {series.map((s, j) => (
              <rect
                key={s.nome}
                className={`serie-${j}`}
                x={x0 + j * barra}
                y={y(s.dados[i]!)}
                width={barra - 2}
                height={baixo - y(s.dados[i]!)}
              />
            ))}
            <text className="rotulo" x={esq + i * grupo + grupo / 2} y={baixo + 18} textAnchor="middle">
              {m}
            </text>
          </g>
        );
      })}
      {series.map((s, j) => (
        <g key={s.nome} transform={`translate(${largura / 2 - 110 + j * 130}, ${altura - 20})`}>
          <rect className={`serie-${j}`} width="34" height="12" y="-10" />
          <text className="rotulo" x="40">
            {s.nome}
          </text>
        </g>
      ))}
    </svg>
  );
}

/** O conteúdo da amostra (appearance_preview.php:58-195). Nada é interativo: é só para ver. */
function Pagina({ conteudo }: { conteudo: ConteudoDaAmostra }) {
  const v = conteudo.valores;
  const nada = (e: { preventDefault(): void }) => e.preventDefault();
  return (
    <div inert data-teste="amostra">
      <nav
        className="navbar navbar-expand portal-topbar"
        data-bs-theme={A.topoEscuro(v) ? 'dark' : 'light'}
        aria-label="Topo da amostra"
      >
        <div className="container-fluid">
          <a className="navbar-brand" href="#" onClick={nada}>
            {conteudo.nomeCurto}
          </a>
          <ul className="navbar-nav portal-module-nav">
            <li className="nav-item">
              <a className="nav-link active" href="#" onClick={nada}>
                Documentos
              </a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="#" onClick={nada}>
                RH
              </a>
            </li>
            <li className="nav-item">
              <a className="nav-link" href="#" onClick={nada}>
                Manutenção
              </a>
            </li>
          </ul>
          <ul className="navbar-nav ms-auto">
            <li className="nav-item">
              <a className="nav-link" href="#" onClick={nada}>
                <i className="bi bi-bell" aria-hidden="true" />
              </a>
            </li>
            <li className="nav-item d-flex align-items-center gap-2 ps-2">
              <span className="portal-avatar">A</span>
            </li>
          </ul>
        </div>
      </nav>

      <div className="portal-shell has-sidebar">
        <aside className="portal-sidebar">
          <div className="portal-sidebar-brand d-flex">
            <i className="bi bi-folder2-open me-2" aria-hidden="true" />
            <span>Documentos</span>
          </div>
          <nav className="portal-sidebar-nav">
            <div className="portal-sidebar-heading">Principal</div>
            <ul className="nav flex-column">
              <li className="nav-item">
                <a className="nav-link active" href="#" onClick={nada}>
                  <i className="bi bi-speedometer2" aria-hidden="true" />
                  <span className="portal-sidebar-label">Dashboard</span>
                </a>
              </li>
              <li className="nav-item">
                <a className="nav-link" href="#" onClick={nada}>
                  <i className="bi bi-file-earmark-text" aria-hidden="true" />
                  <span className="portal-sidebar-label">Documentos</span>
                </a>
              </li>
              <li className="nav-item">
                <a className="nav-link" href="#" onClick={nada}>
                  <i className="bi bi-graph-up" aria-hidden="true" />
                  <span className="portal-sidebar-label">Indicadores</span>
                  <span className="badge text-bg-danger ms-auto">3</span>
                </a>
              </li>
            </ul>
          </nav>
        </aside>

        <main className="portal-main">
          <div className="portal-content">
            <h1 className="h5 mb-3">Amostra da aparência</h1>

            <div className="row g-3 mb-3">
              {[
                ['128', '', 'Documentos'],
                ['96%', 'text-success', 'Conformidade'],
                ['7', 'text-warning', 'Vencendo'],
                ['2', 'text-danger', 'Vencidos'],
              ].map(([n, cor, rotulo]) => (
                <div className="col-6 col-lg-3" key={rotulo}>
                  <div className="card h-100">
                    <div className="card-body py-3">
                      <div className={`fs-4 fw-semibold ${cor}`.trim()}>{n}</div>
                      <div className="small text-muted">{rotulo}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="card mb-3">
              <div className="card-header d-flex align-items-center">
                <span>Documentos vencendo</span>
                <a className="ms-auto small" href="#" onClick={nada}>
                  ver todos
                </a>
              </div>
              <div className="table-responsive">
                <table className="table table-hover align-middle mb-0">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Título</th>
                      <th>Setor</th>
                      <th>Situação</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>POP-014</td>
                      <td>Higienização de mãos</td>
                      <td>CCIH</td>
                      <td>
                        <span className="badge text-bg-success">Vigente</span>
                      </td>
                    </tr>
                    <tr>
                      <td>PRO-008</td>
                      <td>Admissão de paciente</td>
                      <td>Recepção</td>
                      <td>
                        <span className="badge text-bg-warning">Vence em 12 dias</span>
                      </td>
                    </tr>
                    <tr>
                      <td>IT-031</td>
                      <td>Calibração de bombas</td>
                      <td>Engenharia</td>
                      <td>
                        <span className="badge text-bg-danger">Vencido</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="row g-3">
              <div className="col-12 col-lg-6">
                <div className="card h-100">
                  <div className="card-body">
                    <div className="mb-3">
                      <label className="form-label" htmlFor="amostra-setor">
                        Setor
                      </label>
                      <select className="form-select" id="amostra-setor">
                        <option>Todos os setores</option>
                      </select>
                    </div>
                    <div className="mb-3">
                      <label className="form-label" htmlFor="amostra-busca">
                        Buscar
                      </label>
                      <input className="form-control" id="amostra-busca" placeholder="código ou título" />
                    </div>
                    <div className="form-check mb-3">
                      <input className="form-check-input" type="checkbox" defaultChecked id="pv1" />
                      <label className="form-check-label" htmlFor="pv1">
                        Somente controlados
                      </label>
                    </div>
                    <button type="button" className="btn btn-primary">
                      Filtrar
                    </button>{' '}
                    <button type="button" className="btn btn-outline-secondary">
                      Limpar
                    </button>{' '}
                    <button type="button" className="btn btn-outline-danger">
                      Excluir
                    </button>
                  </div>
                </div>
              </div>
              <div className="col-12 col-lg-6">
                <div className="alert alert-success py-2">Documento aprovado e publicado.</div>
                <div className="alert alert-warning py-2">Três documentos vencem nesta semana.</div>
                <div className="alert alert-danger py-2">Um documento está vencido.</div>
                <div className="alert alert-info py-2 mb-3">A próxima revisão começa em 10 dias.</div>
                <ul className="nav nav-tabs">
                  <li className="nav-item">
                    <a className="nav-link active" href="#" onClick={nada}>
                      Ativos
                    </a>
                  </li>
                  <li className="nav-item">
                    <a className="nav-link" href="#" onClick={nada}>
                      Arquivados
                    </a>
                  </li>
                </ul>
                <div className="progress mt-3 amostra-barra-progresso">
                  <div className="progress-bar" />
                </div>
              </div>
            </div>

            <div className="card mt-3">
              <div className="card-body">
                <Grafico />
                <div className="small text-muted mt-2">Os gráficos também seguem as cores escolhidas.</div>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Só o administrador global (requireGlobalAdmin, AP32). */
function SoAdmin({ children }: { children: (me: MeResposta) => ReactNode }) {
  return (
    <ComSessao semMarca titulo="Pré-visualização">
      {(me) =>
        me.usuario.admin ? (
          children(me)
        ) : (
          <TelaSimples>
            <PaginaDeErro status={403} mensagem={Nucleo.MENSAGENS_NUCLEO.acessoRestritoAdmin} />
          </TelaSimples>
        )
      }
    </ComSessao>
  );
}

/** A amostra dentro do <iframe> da tela: espera os valores do formulário. */
function AmostraDoFormulario() {
  const [conteudo, setConteudo] = useState<ConteudoDaAmostra | null>(null);
  useFolhasDaAmostra(conteudo);
  useEffect(() => {
    function ouvir(e: MessageEvent) {
      // Só a tela que abriu esta amostra (mesma origem, a janela-mãe).
      if (e.origin !== window.location.origin || e.source !== window.parent) return;
      const dados = e.data as { tipo?: unknown; conteudo?: ConteudoDaAmostra } | null;
      if (dados?.tipo === MENSAGEM_CONTEUDO && dados.conteudo) setConteudo(dados.conteudo);
    }
    window.addEventListener('message', ouvir);
    if (window.parent !== window)
      window.parent.postMessage({ tipo: MENSAGEM_PRONTA }, window.location.origin);
    return () => window.removeEventListener('message', ouvir);
  }, []);
  if (!conteudo) return <Carregando />;
  return <Pagina conteudo={conteudo} />;
}

/** A amostra de um tema salvo, em outra aba (AP54, XA11): `auto` vira `claro`. */
function AmostraDoTema({ id }: { id: number }) {
  const tema = useQuery({
    queryKey: ['aparencia', 'tema', id, 'valores'],
    queryFn: () => api.get(`/aparencia/temas/${id}/valores`, A.ValoresTema),
  });
  const tela = useQuery({
    queryKey: ['aparencia', 'tela'],
    queryFn: () => api.get('/aparencia', A.TelaAparencia),
  });
  const conteudo: ConteudoDaAmostra | null =
    tema.data && tela.data
      ? {
          valores: tema.data.valores,
          esquema: 'claro',
          nomeCurto: tema.data.valores.short_name || tema.data.valores.name || tela.data.nomeResolvido,
          baseUploads: tela.data.baseUploads,
        }
      : null;
  useFolhasDaAmostra(conteudo);
  if (tema.error || tela.error)
    return (
      <TelaSimples>
        <FalhaAoCarregar erro={tema.error ?? tela.error} />
      </TelaSimples>
    );
  if (!conteudo) return <Carregando />;
  return <Pagina conteudo={conteudo} />;
}

export function AmostraDaAparencia() {
  return <SoAdmin>{() => <AmostraDoFormulario />}</SoAdmin>;
}

export function AmostraDeTema() {
  const { id } = useParams();
  const n = Number(id);
  return (
    <SoAdmin>
      {() =>
        Number.isInteger(n) && n > 0 ? (
          <AmostraDoTema id={n} />
        ) : (
          <TelaSimples>
            <PaginaDeErro status={404} mensagem={A.MENSAGENS_APARENCIA.temaNaoEncontrado} />
          </TelaSimples>
        )
      }
    </SoAdmin>
  );
}
