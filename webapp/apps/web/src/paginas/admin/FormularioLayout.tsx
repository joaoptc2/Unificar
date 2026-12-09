/**
 * Formulário de layout de documento — core_admin_layouts_form (R91-R95):
 * identificação, página (tamanho, orientação, margens, imagens de fundo),
 * fontes e tamanhos permitidos, cabeçalho e rodapé, modelo de capa e CSS
 * adicional. Vai como multipart (as imagens junto, como no PHP), com os
 * campos de texto crus: a normalização com a semântica do PHP ((int),
 * !empty(), limites) é do servidor.
 *
 * Os campos não são controlados pelo React: o FormData sai do próprio
 * formulário, com os nomes do contrato SalvarLayoutCampos.
 */
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  FONTES_PADRAO,
  LIMITES_LAYOUT,
  LayoutParaEdicao,
  MENSAGENS_LAYOUTS,
  OPCOES_USO_LAYOUT,
  SalvarLayoutResposta,
  TAMANHOS_FONTE_PADRAO,
  TAMANHOS_PAGINA,
  VARIAVEIS_LAYOUT,
} from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar, PaginaDeErro } from '../../componentes/Estados';
import type { ContextoShell } from '../../componentes/Shell';
import { podeLayouts } from '../../permissoes';
import { TITULOS, useTituloDaTela } from '../../titulo';

/** (float) do PHP: o número do começo do texto ("10.5pt" → 10.5; "x" → 0). */
function floatPhp(v: string): number {
  const m = /^[ \t\n\r\v\f]*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(v);
  return m ? Number(m[1]) : 0;
}

const unicos = (lista: readonly string[]) => [...new Set(lista)];

export function FormularioLayout() {
  const { me } = useOutletContext<ContextoShell>();
  const { id: param } = useParams();
  const id = param === undefined ? null : Number(param);
  useTituloDaTela(id === null ? TITULOS.novoLayout : TITULOS.editarLayout);
  const pode = podeLayouts(me, id === null ? 'create' : 'edit');
  const consulta = useQuery({
    queryKey: ['layouts', 'formulario', id],
    queryFn: () => api.get(`/layouts/${id}`, LayoutParaEdicao),
    enabled: pode && id !== null,
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (!pode) return <PaginaDeErro status={403} mensagem={MENSAGENS_LAYOUTS.semPermissao} />;
  if (id === null) return <Formulario layout={null} />;
  if (consulta.isError) return <FalhaAoCarregar erro={consulta.error} />;
  if (consulta.isPending) return <Carregando />;
  return <Formulario key={consulta.dataUpdatedAt} layout={consulta.data} />;
}

function Formulario({ layout }: { layout: LayoutParaEdicao | null }) {
  const navegar = useNavigate();
  const cliente = useQueryClient();
  const formulario = useRef<HTMLFormElement>(null);
  const [salvando, setSalvando] = useState(false);

  // core_admin_layouts_form: caixas = padrão ∪ marcadas; em novo, todas marcadas.
  const fontesMarcadas = layout ? layout.fontes : [...FONTES_PADRAO];
  const tamanhosMarcados = layout ? layout.tamanhosFonte : [...TAMANHOS_FONTE_PADRAO];
  const todasFontes = unicos([...FONTES_PADRAO, ...fontesMarcadas]);
  const todosTamanhos = unicos([...TAMANHOS_FONTE_PADRAO, ...tamanhosMarcados]).sort(
    (a, b) => floatPhp(a) - floatPhp(b),
  );
  const fontesExtras = fontesMarcadas.filter((f) => !(FONTES_PADRAO as readonly string[]).includes(f));
  const m = LIMITES_LAYOUT.margensPadrao;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!formulario.current || salvando) return;
    setSalvando(true);
    try {
      const dados = new FormData(formulario.current);
      const r = layout
        ? await api.formulario('PUT', `/layouts/${layout.id}`, SalvarLayoutResposta, dados)
        : await api.formulario('POST', '/layouts', SalvarLayoutResposta, dados);
      const destino = `/admin/layouts/${r.id}`;
      avisar(r.cssFiltrado || r.avisosDeFaixa.length > 0 ? 'aviso' : 'sucesso', r.mensagem, destino);
      await cliente.invalidateQueries({ queryKey: ['layouts'] });
      window.scrollTo(0, 0);
      // Volta ao formulário do layout gravado (R95): na edição, a consulta
      // invalidada recarrega e o formulário remonta com o que foi gravado.
      if (!layout) await navegar(destino);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o layout.');
      window.scrollTo(0, 0);
      setSalvando(false);
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-layout-text-window-reverse me-2" aria-hidden="true" />
          {layout ? 'Editar layout' : 'Novo layout'}
        </h1>
        <div className="d-flex gap-2">
          {layout && (
            <Link
              className="btn btn-outline-secondary btn-sm"
              target="_blank"
              to={`/admin/layouts/${layout.id}/previa`}
            >
              <i className="bi bi-eye me-1" aria-hidden="true" />
              Pré-visualizar
            </Link>
          )}
          <Link className="btn btn-outline-secondary btn-sm" to="/admin/layouts">
            Voltar
          </Link>
        </div>
      </div>

      <form
        ref={formulario}
        encType="multipart/form-data"
        onSubmit={(e) => void salvar(e)}
        aria-label={layout ? 'Editar layout' : 'Novo layout'}
      >
        <div className="row g-3">
          <div className="col-12 col-lg-5">
            <div className="card mb-3">
              <div className="card-header">Identificação</div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="lay-nome">
                    Nome *
                  </label>
                  <input
                    id="lay-nome"
                    className="form-control"
                    name="nome"
                    defaultValue={layout?.nome ?? ''}
                    required
                    placeholder="ex.: Timbrado oficial A4"
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="lay-descricao">
                    Descrição
                  </label>
                  <input
                    id="lay-descricao"
                    className="form-control"
                    name="descricao"
                    defaultValue={layout?.descricao ?? ''}
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="lay-uso">
                    Uso do layout
                  </label>
                  <select
                    id="lay-uso"
                    className="form-select"
                    name="uso"
                    defaultValue={layout?.uso ?? 'both'}
                    aria-describedby="lay-uso-ajuda"
                  >
                    {Object.entries(OPCOES_USO_LAYOUT).map(([valor, rotulo]) => (
                      <option key={valor} value={valor}>
                        {rotulo}
                      </option>
                    ))}
                  </select>
                  <div id="lay-uso-ajuda" className="form-text">
                    Um documento pode usar um layout para a capa e outro para as páginas.
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="lay-logo">
                    Logo (PNG/JPG/WEBP, máx. 2 MB)
                  </label>
                  <input
                    id="lay-logo"
                    type="file"
                    className="form-control"
                    name="logo"
                    accept="image/png,image/jpeg,image/webp"
                  />
                  {layout?.logoUrl && (
                    <div className="mt-2 d-flex align-items-center gap-2">
                      <img
                        src={layout.logoUrl}
                        alt="Logo atual"
                        className="border rounded p-1 miniatura-logo"
                      />
                      <label className="small">
                        <input type="checkbox" name="removerLogo" value="1" /> remover
                      </label>
                    </div>
                  )}
                  <div className="form-text">
                    Use <code>{'{{logo}}'}</code> no cabeçalho/rodapé/capa para posicioná-lo.
                  </div>
                </div>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    name="padrao"
                    id="lay-padrao"
                    value="1"
                    defaultChecked={layout?.padrao ?? false}
                  />
                  <label className="form-check-label" htmlFor="lay-padrao">
                    Layout padrão (pré-selecionado em novos documentos)
                  </label>
                </div>
                <div className="form-check form-switch">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    name="ativo"
                    id="lay-ativo"
                    value="1"
                    defaultChecked={layout?.ativo ?? true}
                  />
                  <label className="form-check-label" htmlFor="lay-ativo">
                    Ativo
                  </label>
                </div>
              </div>
            </div>

            <div className="card mb-3">
              <div className="card-header">Página</div>
              <div className="card-body">
                <div className="row g-2 mb-2">
                  <div className="col-7">
                    <label className="form-label" htmlFor="lay-tamanho">
                      Tamanho
                    </label>
                    <select
                      id="lay-tamanho"
                      className="form-select"
                      name="tamanhoPagina"
                      defaultValue={layout?.tamanhoPagina ?? 'A4'}
                    >
                      {Object.entries(TAMANHOS_PAGINA).map(([chave, t]) => (
                        <option key={chave} value={chave}>
                          {t.rotulo}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-5">
                    <label className="form-label" htmlFor="lay-orientacao">
                      Orientação
                    </label>
                    <select
                      id="lay-orientacao"
                      className="form-select"
                      name="orientacao"
                      defaultValue={layout?.orientacao ?? 'portrait'}
                    >
                      <option value="portrait">Retrato</option>
                      <option value="landscape">Paisagem</option>
                    </select>
                  </div>
                </div>
                <fieldset>
                  <legend className="form-label fs-6">Margens (mm)</legend>
                  <div className="row g-2 mb-3">
                    {(
                      [
                        ['margemSuperior', 'Sup.', 'Margem superior', layout?.margemSuperior ?? m.superior],
                        ['margemDireita', 'Dir.', 'Margem direita', layout?.margemDireita ?? m.direita],
                        ['margemInferior', 'Inf.', 'Margem inferior', layout?.margemInferior ?? m.inferior],
                        ['margemEsquerda', 'Esq.', 'Margem esquerda', layout?.margemEsquerda ?? m.esquerda],
                      ] as const
                    ).map(([nome, curto, longo, valor]) => (
                      <div className="col-6 col-sm-3" key={nome}>
                        <div className="input-group input-group-sm">
                          <label className="input-group-text" htmlFor={`lay-${nome}`} title={longo}>
                            {curto}
                          </label>
                          <input
                            id={`lay-${nome}`}
                            type="number"
                            className="form-control"
                            name={nome}
                            min={0}
                            max={LIMITES_LAYOUT.margemMaxMm}
                            defaultValue={valor}
                            aria-label={`${longo} (mm)`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </fieldset>
                <div className="mb-3">
                  <label className="form-label" htmlFor="lay-fundo">
                    Imagem de fundo das páginas (PNG/JPG, máx. 5 MB)
                  </label>
                  <input
                    id="lay-fundo"
                    type="file"
                    className="form-control"
                    name="fundo"
                    accept="image/png,image/jpeg"
                  />
                  {layout?.fundoUrl && (
                    <div className="mt-2 d-flex align-items-center gap-2">
                      <img
                        src={layout.fundoUrl}
                        alt="Fundo atual"
                        className="border rounded p-1 miniatura-fundo"
                      />
                      <label className="small">
                        <input type="checkbox" name="removerFundo" value="1" /> remover
                      </label>
                    </div>
                  )}
                  <div className="form-text">
                    A imagem é esticada para o tamanho exato da página e repetida em todas as páginas (por
                    trás do texto). Prefira a mesma proporção da página, ex.: 2480 × 3508 px para A4.
                  </div>
                </div>
                <div className="mb-0">
                  <label className="form-label" htmlFor="lay-fundo-capa">
                    Imagem de fundo da capa (PNG/JPG, máx. 5 MB)
                  </label>
                  <input
                    id="lay-fundo-capa"
                    type="file"
                    className="form-control"
                    name="fundoCapa"
                    accept="image/png,image/jpeg"
                  />
                  {layout?.fundoCapaUrl && (
                    <div className="mt-2 d-flex align-items-center gap-2">
                      <img
                        src={layout.fundoCapaUrl}
                        alt="Fundo da capa"
                        className="border rounded p-1 miniatura-fundo"
                      />
                      <label className="small">
                        <input type="checkbox" name="removerFundoCapa" value="1" /> remover
                      </label>
                    </div>
                  )}
                  <div className="form-text">Se vazio, a capa usa a imagem de fundo das páginas.</div>
                </div>
              </div>
            </div>

            <div className="card mb-3">
              <div className="card-header">Fontes permitidas no editor</div>
              <div className="card-body">
                <fieldset>
                  <legend className="visually-hidden">Fontes permitidas</legend>
                  <div className="row">
                    {todasFontes.map((f, i) => (
                      <div className="col-6" key={f}>
                        <div className="form-check small">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            name="fontes"
                            id={`lay-fonte-${i}`}
                            value={f}
                            defaultChecked={fontesMarcadas.includes(f)}
                          />
                          <label
                            className="form-check-label"
                            htmlFor={`lay-fonte-${i}`}
                            style={{ fontFamily: `'${f}'` }}
                          >
                            {f}
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </fieldset>
                <div className="mt-2">
                  <label className="form-label small" htmlFor="lay-fontes-extras">
                    Outras fontes (separadas por vírgula; precisam estar instaladas nos computadores que
                    imprimem)
                  </label>
                  <input
                    id="lay-fontes-extras"
                    className="form-control form-control-sm"
                    name="fontesExtras"
                    defaultValue={fontesExtras.join(', ')}
                    placeholder="ex.: Montserrat, Open Sans"
                  />
                </div>
                <fieldset className="mt-3">
                  <legend className="form-label fs-6">Tamanhos permitidos</legend>
                  <div className="d-flex flex-wrap gap-2">
                    {todosTamanhos.map((t, i) => (
                      <div className="form-check small me-1" key={t}>
                        <input
                          className="form-check-input"
                          type="checkbox"
                          name="tamanhosFonte"
                          id={`lay-tamanho-${i}`}
                          value={t}
                          defaultChecked={tamanhosMarcados.includes(t)}
                        />
                        <label className="form-check-label" htmlFor={`lay-tamanho-${i}`}>
                          {t}
                        </label>
                      </div>
                    ))}
                  </div>
                </fieldset>
                <div className="row g-2 mt-2">
                  <div className="col-7">
                    <label className="form-label small" htmlFor="lay-fonte-padrao">
                      Fonte padrão do texto
                    </label>
                    <select
                      id="lay-fonte-padrao"
                      className="form-select form-select-sm"
                      name="fontePadrao"
                      defaultValue={layout?.fontePadrao ?? ''}
                    >
                      <option value="">(do navegador)</option>
                      {todasFontes.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="col-5">
                    <label className="form-label small" htmlFor="lay-tamanho-padrao">
                      Tamanho padrão
                    </label>
                    <select
                      id="lay-tamanho-padrao"
                      className="form-select form-select-sm"
                      name="tamanhoFontePadrao"
                      defaultValue={layout?.tamanhoFontePadrao ?? ''}
                    >
                      <option value="">(11pt)</option>
                      {todosTamanhos.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="form-text">
                  Deixe todas desmarcadas para permitir todas as fontes/tamanhos padrão.
                </div>
              </div>
            </div>
          </div>

          <div className="col-12 col-lg-7">
            <div className="card mb-3">
              <div className="card-header">Cabeçalho e rodapé (HTML)</div>
              <div className="card-body">
                <p className="form-text mt-0">
                  Variáveis:{' '}
                  {VARIAVEIS_LAYOUT.map((v) => (
                    <code key={v} className="me-1">
                      {v}
                    </code>
                  ))}
                </p>
                <div className="mb-3">
                  <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                    <label className="form-label mb-0" htmlFor="lay-cabecalho">
                      Cabeçalho
                    </label>
                    <div className="input-group input-group-sm ms-auto campo-altura">
                      <label className="input-group-text" htmlFor="lay-altura-cabecalho">
                        Repetir em toda página: altura
                      </label>
                      <input
                        id="lay-altura-cabecalho"
                        type="number"
                        className="form-control"
                        name="alturaCabecalho"
                        min={0}
                        max={LIMITES_LAYOUT.alturaCabecalhoRodapeMaxMm}
                        defaultValue={layout?.alturaCabecalho ?? 0}
                      />
                      <span className="input-group-text">mm</span>
                    </div>
                  </div>
                  <textarea
                    id="lay-cabecalho"
                    className="form-control font-monospace"
                    name="cabecalhoHtml"
                    rows={5}
                    defaultValue={layout?.cabecalhoHtml ?? ''}
                    aria-describedby="lay-cabecalho-ajuda"
                  />
                  <div id="lay-cabecalho-ajuda" className="form-text">
                    Altura 0 = aparece apenas na primeira página (fluxo normal).
                  </div>
                </div>
                <div className="mb-0">
                  <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                    <label className="form-label mb-0" htmlFor="lay-rodape">
                      Rodapé
                    </label>
                    <div className="input-group input-group-sm ms-auto campo-altura">
                      <label className="input-group-text" htmlFor="lay-altura-rodape">
                        Repetir em toda página: altura
                      </label>
                      <input
                        id="lay-altura-rodape"
                        type="number"
                        className="form-control"
                        name="alturaRodape"
                        min={0}
                        max={LIMITES_LAYOUT.alturaCabecalhoRodapeMaxMm}
                        defaultValue={layout?.alturaRodape ?? 0}
                      />
                      <span className="input-group-text">mm</span>
                    </div>
                  </div>
                  <textarea
                    id="lay-rodape"
                    className="form-control font-monospace"
                    name="rodapeHtml"
                    rows={4}
                    defaultValue={layout?.rodapeHtml ?? ''}
                  />
                </div>
              </div>
            </div>
            <div className="card mb-3">
              <div className="card-header">
                <label htmlFor="lay-capa" className="mb-0">
                  Modelo de capa (HTML, opcional)
                </label>
              </div>
              <div className="card-body">
                <textarea
                  id="lay-capa"
                  className="form-control font-monospace"
                  name="modeloCapaHtml"
                  rows={8}
                  defaultValue={layout?.modeloCapaHtml ?? ''}
                  aria-describedby="lay-capa-ajuda"
                  placeholder={
                    '<div style="margin-top:80mm;text-align:center"><h1>{{titulo}}</h1><p>{{codigo}} — v{{versao}}</p><p>{{org}}</p></div>'
                  }
                />
                <div id="lay-capa-ajuda" className="form-text">
                  Usado como capa padrão quando o documento escolhe este layout para a capa. O documento pode
                  sobrescrever o conteúdo da capa no editor. Aceita as mesmas variáveis do cabeçalho.
                </div>
              </div>
            </div>
            <div className="card mb-3">
              <div className="card-header">
                <label htmlFor="lay-css" className="mb-0">
                  CSS adicional (opcional)
                </label>
              </div>
              <div className="card-body">
                <textarea
                  id="lay-css"
                  className="form-control font-monospace"
                  name="cssAdicional"
                  rows={4}
                  defaultValue={layout?.cssAdicional ?? ''}
                  placeholder=".doc-content h1 { color: #0d5c8f; }"
                />
                {layout?.cssSeraFiltrado && (
                  <div className="alert alert-warning small mt-2 mb-0">
                    <i className="bi bi-shield-exclamation me-1" aria-hidden="true" />
                    {MENSAGENS_LAYOUTS.cssSeraFiltrado}
                  </div>
                )}
              </div>
            </div>
            {(layout?.avisosDeFaixa ?? []).map((a) => (
              <div key={a} className="alert alert-warning small" data-teste="aviso-faixa">
                <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                {a}
              </div>
            ))}
            <button className="btn btn-primary" disabled={salvando}>
              {salvando ? (
                <span className="spinner-border spinner-border-sm me-1" aria-hidden="true" />
              ) : (
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
              )}
              Salvar layout
            </button>
          </div>
        </div>
      </form>
    </>
  );
}
