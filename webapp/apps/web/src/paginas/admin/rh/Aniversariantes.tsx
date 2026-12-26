/**
 * Aba "Aniversariantes (A4)" da Administração do RH (docs/porte-rh-parte-c.md
 * RHC80, RHC81; V/admin/birthdays.php): o modo visual (opções simples, o
 * HTML e o CSS gerados) e o avançado (o HTML e o CSS gravados), com a
 * pré-visualização que recarrega ao mexer.
 *
 * A prévia não grava nada: os valores do formulário vão por POST, a API
 * devolve um código curto (10 min, preso a quem pediu) e o papel abre no
 * <iframe> por GET com ele — o papel tem CSP própria e o GET do quadro não
 * leva o token CSRF (o PHP postava o formulário direto no quadro).
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RH } from '@unificar/shared';
import { api, PREFIXO_API } from '../../../api';
import { PaginaDeErro, SEM_PERMISSAO } from '../../../componentes/Estados';
import { SeloDeContraste } from '../../../componentes/SeloDeContraste';
import { useTituloDaTela } from '../../../titulo';
import { avisarRh, CarregandoNoCartao, ErrosDoFormulario, FalhaNoCartao, textoDoErro } from '../../rh/comum';
import { useContextoPainel } from '../paineis';
import '../../../estilos/rh-parte-c.css';

const CHAVE = ['rh', 'configuracao', 'aniversariantes'] as const;
const ESPERA_PREVIA_MS = 500;

type Visual = RH.VisualCartaz;

function hojeSp(): { mes: number; ano: number } {
  const [a, m] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' })
    .format(new Date())
    .split('-')
    .map(Number);
  return { mes: m!, ano: a! };
}

/** A cor de destaque que o cartaz usa quando o campo está vazio (a da marca), tirada do CSS gerado. */
function destaqueDoCss(css: string): string {
  return /\.bd-title \{[^}]*color:(#[0-9a-fA-F]{6})/.exec(css)?.[1] ?? '#0d6efd';
}

export function AbaAniversariantes() {
  const { pode } = useContextoPainel<'rh'>();
  useTituloDaTela('Aniversariantes — cartaz A4');
  const consulta = useQuery({
    queryKey: CHAVE,
    queryFn: () => api.get('/rh/config/aniversariantes', RH.TelaConfigCartaz),
    enabled: pode('birthdays.configure'),
    refetchOnWindowFocus: false,
  });
  if (!pode('birthdays.configure')) return <PaginaDeErro status={403} mensagem={SEM_PERMISSAO} />;
  if (consulta.isPending) return <CarregandoNoCartao />;
  if (!consulta.data)
    return <FalhaNoCartao mensagem={textoDoErro(consulta.error)} tentar={() => void consulta.refetch()} />;
  // A chave remonta o formulário quando a API devolve outra configuração (gerar avançado, restaurar).
  return <Formulario key={consulta.dataUpdatedAt} tela={consulta.data} />;
}

function Formulario({ tela }: { tela: RH.TelaConfigCartaz }) {
  const cliente = useQueryClient();
  const base = useId();
  const hoje = useMemo(hojeSp, []);
  const inicial = tela.config;
  const visualInicial = RH.normalizarVisualCartaz(inicial.visual);
  const [modo, setModo] = useState<'visual' | 'avancado'>(inicial.modo);
  const [v, setV] = useState({
    titulo: inicial.titulo,
    introHtml: inicial.introHtml,
    layoutId: String(inicial.layoutId),
    ordem: String(inicial.ordem),
    itemHtml: inicial.itemHtml,
    css: inicial.css,
    mostrarFoto: inicial.mostrarFoto,
  });
  const [vis, setVis] = useState<Visual>({
    ...visualInicial,
    accent: visualInicial.accent || destaqueDoCss(tela.gerado.css),
  });
  const [mesPrevia, setMesPrevia] = useState(String(hoje.mes));
  const [anoPrevia, setAnoPrevia] = useState(String(hoje.ano));
  const [previa, setPrevia] = useState<string | null>(null);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const pedido = useRef(0);

  const corpo = (m: 'visual' | 'avancado' = modo): RH.ConfiguracaoCartaz => ({
    modo: m,
    layoutId: Number(v.layoutId) || 0,
    titulo: v.titulo,
    introHtml: v.introHtml,
    itemHtml: v.itemHtml,
    css: v.css,
    mostrarFoto: v.mostrarFoto,
    ordem: v.ordem === 'name' ? 'name' : 'day',
    visual: { ...vis },
  });

  // A prévia recarrega sozinha ao mexer (com uma espera curta, como o PortalPreview do PHP).
  const assinatura = JSON.stringify([corpo(), mesPrevia, anoPrevia]);
  async function atualizarPrevia() {
    const meu = ++pedido.current;
    setErroPrevia(null);
    try {
      const r = await api.post('/rh/config/aniversariantes/previa', RH.PreviaCartaz, {
        ...corpo(),
        mes: Number(mesPrevia) || hoje.mes,
        ano: Number(anoPrevia) || hoje.ano,
      });
      if (meu === pedido.current) setPrevia(r.previa);
    } catch (falha) {
      if (meu === pedido.current)
        setErroPrevia(textoDoErro(falha, 'Não foi possível atualizar a pré-visualização.'));
    }
  }
  useEffect(() => {
    const t = window.setTimeout(() => void atualizarPrevia(), ESPERA_PREVIA_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);
  const srcPrevia = previa ? `${PREFIXO_API}/rh/config/aniversariantes/previa/${previa}` : '';

  async function executar(fazer: () => Promise<{ mensagem: string }>, recarregar: boolean) {
    if (ocupado) return;
    setErro(null);
    setOcupado(true);
    try {
      const r = await fazer();
      avisarRh('sucesso', r.mensagem);
      if (recarregar) await cliente.invalidateQueries({ queryKey: CHAVE });
    } catch (falha) {
      setErro(textoDoErro(falha));
    } finally {
      setOcupado(false);
    }
  }

  const salvar = (m: 'visual' | 'avancado') => (e?: FormEvent) => {
    e?.preventDefault();
    setModo(m);
    void executar(() => api.put('/rh/config/aniversariantes', RH.GravacaoParteC, corpo(m)), true);
  };
  const restaurarVisual = (pergunta: string | null) => {
    if (pergunta && !window.confirm(pergunta)) return;
    void executar(() => api.post('/rh/config/aniversariantes/restaurar-visual', RH.GravacaoParteC), true);
  };
  const gerarAvancado = () => {
    if (
      !window.confirm(
        'Gerar o HTML e o CSS a partir destas opções e passar para o modo avançado? O cartaz passa a usar o código gerado.',
      )
    )
      return;
    void executar(
      () => api.post('/rh/config/aniversariantes/avancado', RH.GravacaoParteC, corpo('visual')),
      true,
    );
  };
  const restaurarExemplo = () => {
    if (!window.confirm('Substituir o template e o CSS pelos de exemplo do sistema?')) return;
    setV((a) => ({ ...a, itemHtml: tela.exemplo.itemHtml, css: tela.exemplo.css }));
  };

  const texto = (k: keyof typeof v) => (e: { target: { value: string } }) =>
    setV((a) => ({ ...a, [k]: e.target.value }));
  const visTexto =
    <K extends keyof Visual>(k: K, conv: (s: string) => Visual[K]) =>
    (e: { target: { value: string } }) =>
      setVis((a) => ({ ...a, [k]: conv(e.target.value) }));
  const visMarca = (k: keyof Visual) => (e: { target: { checked: boolean } }) =>
    setVis((a) => ({ ...a, [k]: e.target.checked }));

  const abas: { chave: 'visual' | 'avancado'; rotulo: string; icone: string }[] = [
    { chave: 'visual', rotulo: 'Visual', icone: 'bi-sliders' },
    { chave: 'avancado', rotulo: 'Avançado (HTML/CSS)', icone: 'bi-code-slash' },
  ];

  return (
    <>
      <div className="page-header d-flex flex-wrap gap-2 align-items-center">
        <h1 className="h5 mb-0">
          <i className="bi bi-gift me-2" aria-hidden="true" />
          Aniversariantes — cartaz A4
        </h1>
        <Link
          to={`/rh/aniversariantes/cartaz?mes=${hoje.mes}&ano=${hoje.ano}`}
          target="_blank"
          className="btn btn-outline-primary btn-sm ms-auto"
        >
          <i className="bi bi-printer me-1" aria-hidden="true" /> Abrir cartaz do mês (configuração salva)
        </Link>
      </div>
      <ErrosDoFormulario erro={erro} />
      <form onSubmit={salvar(modo)} aria-label="Layout do cartaz de aniversariantes">
        <div className="row g-3">
          <div className="col-xl-6">
            <div className="nav nav-pills mb-3" role="tablist" aria-label="Modo do cartaz">
              {abas.map((a) => (
                <button
                  key={a.chave}
                  type="button"
                  role="tab"
                  id={`${base}-aba-${a.chave}`}
                  aria-selected={modo === a.chave}
                  aria-controls={`${base}-painel-${a.chave}`}
                  className={`nav-link${modo === a.chave ? ' active' : ''}`}
                  onClick={() => setModo(a.chave)}
                >
                  <i className={`bi ${a.icone} me-1`} aria-hidden="true" />
                  {a.rotulo}
                </button>
              ))}
            </div>

            <div className="card border-0 shadow-sm mb-3">
              <div className="card-header bg-white fw-semibold">
                <i className="bi bi-type me-1" aria-hidden="true" /> Texto e papel
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="bdTitle">
                    Título
                  </label>
                  <input
                    type="text"
                    id="bdTitle"
                    className="form-control"
                    maxLength={200}
                    aria-describedby="bdTitleDica"
                    value={v.titulo}
                    onChange={texto('titulo')}
                  />
                  <div className="form-text" id="bdTitleDica">
                    Aceita <code>{'{{mes}}'}</code>, <code>{'{{ano}}'}</code>, <code>{'{{org}}'}</code> e{' '}
                    <code>{'{{total}}'}</code>.
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="bdIntro">
                    Texto de introdução
                  </label>
                  <textarea
                    id="bdIntro"
                    className="form-control"
                    rows={3}
                    value={v.introHtml}
                    onChange={texto('introHtml')}
                  />
                </div>
                <div className="row g-3">
                  <div className="col-md-7">
                    <label className="form-label" htmlFor="bdLayout">
                      Papel timbrado
                    </label>
                    <select
                      id="bdLayout"
                      className="form-select"
                      aria-describedby="bdLayoutDica"
                      value={v.layoutId}
                      onChange={texto('layoutId')}
                    >
                      <option value="0">Padrão (sem layout)</option>
                      {tela.layouts.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.rotulo}
                        </option>
                      ))}
                    </select>
                    <div className="form-text" id="bdLayoutDica">
                      Cadastre em Administração › Layouts de documentos.
                    </div>
                  </div>
                  <div className="col-md-5">
                    <label className="form-label" htmlFor="bdOrder">
                      Ordenação
                    </label>
                    <select id="bdOrder" className="form-select" value={v.ordem} onChange={texto('ordem')}>
                      <option value="day">Por dia do mês</option>
                      <option value="name">Por nome</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {modo === 'visual' ? (
              <div role="tabpanel" id={`${base}-painel-visual`} aria-labelledby={`${base}-aba-visual`}>
                <div className="card border-0 shadow-sm mb-3">
                  <div className="card-header bg-white fw-semibold">
                    <i className="bi bi-grid-3x3-gap me-1" aria-hidden="true" /> Modelo
                  </div>
                  <div className="card-body">
                    <div className="row g-2 mb-3" role="radiogroup" aria-label="Modelo do cartaz">
                      {(Object.keys(RH.MODELOS_CARTAZ) as RH.ModeloCartaz[]).map((k) => (
                        <div className="col-6" key={k}>
                          <input
                            type="radio"
                            className="btn-check"
                            name="model"
                            id={`bdModel${k}`}
                            value={k}
                            checked={vis.model === k}
                            onChange={() => setVis((a) => ({ ...a, model: k }))}
                          />
                          <label className="btn btn-outline-primary w-100 text-start" htmlFor={`bdModel${k}`}>
                            {RH.MODELOS_CARTAZ[k]}
                          </label>
                        </div>
                      ))}
                    </div>
                    <div className="row g-3">
                      <div className="col-md-6">
                        <label className="form-label" htmlFor="bdColumns">
                          Colunas <span className="text-muted small">(cartões)</span>
                        </label>
                        <select
                          id="bdColumns"
                          className="form-select"
                          value={vis.columns}
                          onChange={visTexto('columns', Number)}
                        >
                          {[1, 2, 3, 4].map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-md-6 d-flex align-items-end">
                        <div className="form-check form-switch">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id="bdBorder"
                            checked={vis.border}
                            onChange={visMarca('border')}
                          />
                          <label className="form-check-label" htmlFor="bdBorder">
                            Borda no cartão
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card border-0 shadow-sm mb-3">
                  <div className="card-header bg-white fw-semibold">
                    <i className="bi bi-palette me-1" aria-hidden="true" /> Cores e tamanhos
                  </div>
                  <div className="card-body">
                    <div className="row g-3">
                      <div className="col-md-4">
                        <label className="form-label d-flex align-items-center gap-2" htmlFor="bdAccent">
                          <span>Cor de destaque</span>
                          <SeloDeContraste frente={vis.accent} fundo={vis.card_bg} />
                        </label>
                        <input
                          type="color"
                          id="bdAccent"
                          className="form-control form-control-color w-100"
                          aria-describedby="bdAccentDica"
                          value={vis.accent}
                          onChange={visTexto('accent', String)}
                        />
                        <div className="form-text" id="bdAccentDica">
                          Padrão: a cor da marca.
                        </div>
                      </div>
                      <div className="col-md-4">
                        <label className="form-label" htmlFor="bdCardBg">
                          Fundo do cartão
                        </label>
                        <input
                          type="color"
                          id="bdCardBg"
                          className="form-control form-control-color w-100"
                          value={vis.card_bg}
                          onChange={visTexto('card_bg', String)}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="form-label d-flex align-items-center gap-2" htmlFor="bdTextColor">
                          <span>Cor do texto</span>
                          <SeloDeContraste frente={vis.text_color} fundo={vis.card_bg} />
                        </label>
                        <input
                          type="color"
                          id="bdTextColor"
                          className="form-control form-control-color w-100"
                          value={vis.text_color}
                          onChange={visTexto('text_color', String)}
                        />
                      </div>
                      <div className="col-md-6">
                        <label className="form-label" htmlFor="bdTitleSize">
                          Tamanho do título: <span>{vis.title_size}</span> pt
                        </label>
                        <input
                          type="range"
                          id="bdTitleSize"
                          className="form-range"
                          min={8}
                          max={48}
                          value={vis.title_size}
                          onChange={visTexto('title_size', Number)}
                        />
                      </div>
                      <div className="col-md-6">
                        <label className="form-label" htmlFor="bdFontSize">
                          Tamanho do nome: <span>{vis.font_size}</span> pt
                        </label>
                        <input
                          type="range"
                          id="bdFontSize"
                          className="form-range"
                          min={6}
                          max={24}
                          value={vis.font_size}
                          onChange={visTexto('font_size', Number)}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="card border-0 shadow-sm mb-3">
                  <div className="card-header bg-white fw-semibold">
                    <i className="bi bi-person-badge me-1" aria-hidden="true" /> Foto e informações
                  </div>
                  <div className="card-body">
                    <div className="form-check form-switch mb-3">
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id="bdShowPhoto"
                        checked={v.mostrarFoto}
                        onChange={(e) => setV((a) => ({ ...a, mostrarFoto: e.target.checked }))}
                      />
                      <label className="form-check-label" htmlFor="bdShowPhoto">
                        Incluir a foto do funcionário
                      </label>
                    </div>
                    <div className="row g-3 mb-3">
                      <div className="col-md-6">
                        <label className="form-label" htmlFor="bdPhotoShape">
                          Formato da foto
                        </label>
                        <select
                          id="bdPhotoShape"
                          className="form-select"
                          value={vis.photo_shape}
                          onChange={visTexto('photo_shape', (s) => s as RH.FormaFoto)}
                        >
                          {(Object.keys(RH.FORMAS_FOTO) as RH.FormaFoto[]).map((k) => (
                            <option key={k} value={k}>
                              {RH.FORMAS_FOTO[k]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-md-6">
                        <label className="form-label" htmlFor="bdPhotoSize">
                          Tamanho: <span>{vis.photo_size}</span> mm
                        </label>
                        <input
                          type="range"
                          id="bdPhotoSize"
                          className="form-range"
                          min={8}
                          max={60}
                          value={vis.photo_size}
                          onChange={visTexto('photo_size', Number)}
                        />
                      </div>
                    </div>
                    <fieldset>
                      <legend className="form-label fs-6">Mostrar em cada aniversariante</legend>
                      <div className="d-flex flex-wrap gap-3">
                        {(
                          [
                            ['show_day', 'Dia'],
                            ['show_date', 'Data (dia/mês)'],
                            ['show_position', 'Cargo'],
                            ['show_department', 'Departamento'],
                            ['show_age', 'Idade'],
                            ['show_emoji', 'Emoji 🎂'],
                          ] as const
                        ).map(([k, rotulo]) => (
                          <div className="form-check" key={k}>
                            <input
                              className="form-check-input"
                              type="checkbox"
                              id={`bd_${k}`}
                              checked={vis[k]}
                              onChange={visMarca(k)}
                            />
                            <label className="form-check-label" htmlFor={`bd_${k}`}>
                              {rotulo}
                            </label>
                          </div>
                        ))}
                      </div>
                    </fieldset>
                  </div>
                </div>

                <div className="d-flex flex-wrap gap-2 mb-3">
                  <button type="submit" className="btn btn-primary" disabled={ocupado}>
                    <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar layout
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary"
                    disabled={ocupado}
                    onClick={() => restaurarVisual(null)}
                  >
                    <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" /> Restaurar padrão
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-secondary ms-auto"
                    disabled={ocupado}
                    onClick={gerarAvancado}
                  >
                    <i className="bi bi-code-slash me-1" aria-hidden="true" /> Gerar HTML/CSS e editar à mão
                  </button>
                </div>
              </div>
            ) : (
              <div role="tabpanel" id={`${base}-painel-avancado`} aria-labelledby={`${base}-aba-avancado`}>
                <div className="card border-0 shadow-sm mb-3">
                  <div className="card-header bg-white fw-semibold">
                    <i className="bi bi-code-slash me-1" aria-hidden="true" /> HTML e CSS
                  </div>
                  <div className="card-body">
                    <div className="alert alert-warning py-2 small">
                      <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" />
                      No modo avançado o cartaz usa exatamente o código abaixo — as opções visuais deixam de
                      valer.
                    </div>
                    <div className="mb-3">
                      <label className="form-label" htmlFor="bdItemHtml">
                        Template HTML do corpo
                      </label>
                      <textarea
                        id="bdItemHtml"
                        className="form-control font-monospace"
                        rows={12}
                        aria-describedby="bdItemHtmlDica"
                        value={v.itemHtml}
                        onChange={texto('itemHtml')}
                      />
                      <div className="form-text" id="bdItemHtmlDica">
                        <code>{'{{lista}}'}</code> insere a tabela pronta. O bloco{' '}
                        <code>{'{{#cada}}…{{/cada}}'}</code> se repete por aniversariante com{' '}
                        <code>{'{{nome}}'}</code>, <code>{'{{dia}}'}</code>, <code>{'{{data}}'}</code>,{' '}
                        <code>{'{{cargo}}'}</code>, <code>{'{{departamento}}'}</code>,{' '}
                        <code>{'{{foto}}'}</code>, <code>{'{{idade}}'}</code>.
                      </div>
                    </div>
                    <div className="mb-3">
                      <label className="form-label" htmlFor="bdCss">
                        CSS
                      </label>
                      <textarea
                        id="bdCss"
                        className="form-control font-monospace"
                        rows={10}
                        value={v.css}
                        onChange={texto('css')}
                      />
                    </div>
                    <div className="d-flex flex-wrap gap-2">
                      <button type="submit" className="btn btn-primary" disabled={ocupado}>
                        <i className="bi bi-check-lg me-1" aria-hidden="true" /> Salvar (modo avançado)
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline-secondary"
                        disabled={ocupado}
                        onClick={() =>
                          restaurarVisual(
                            'Voltar ao modo visual com as opções padrão? O HTML e o CSS continuam guardados.',
                          )
                        }
                      >
                        <i className="bi bi-sliders me-1" aria-hidden="true" /> Voltar ao modo visual
                      </button>
                      <button type="button" className="btn btn-outline-secondary" onClick={restaurarExemplo}>
                        <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" /> Restaurar
                        template de exemplo
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="col-xl-6">
            <section className="card border-0 shadow-sm rh-previa-fixa" aria-labelledby={`${base}-previa`}>
              <div className="card-header bg-white d-flex flex-wrap gap-2 align-items-center">
                <h2 className="h6 fw-semibold mb-0" id={`${base}-previa`}>
                  <i className="bi bi-eye me-1" aria-hidden="true" /> Pré-visualização
                </h2>
                <div className="ms-auto d-flex gap-1">
                  <label className="visually-hidden" htmlFor={`${base}-mes`}>
                    Mês da pré-visualização
                  </label>
                  <select
                    id={`${base}-mes`}
                    className="form-select form-select-sm w-auto"
                    value={mesPrevia}
                    onChange={(e) => setMesPrevia(e.target.value)}
                  >
                    {RH.MESES_RH.slice(1).map((nome, i) => (
                      <option key={nome} value={i + 1}>
                        {nome}
                      </option>
                    ))}
                  </select>
                  <label className="visually-hidden" htmlFor={`${base}-ano`}>
                    Ano da pré-visualização
                  </label>
                  <input
                    id={`${base}-ano`}
                    type="number"
                    className="form-control form-control-sm rh-campo-ano"
                    min={2000}
                    max={2100}
                    value={anoPrevia}
                    onChange={(e) => setAnoPrevia(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-primary"
                    title="Atualizar"
                    aria-label="Atualizar a pré-visualização"
                    onClick={() => void atualizarPrevia()}
                  >
                    <i className="bi bi-arrow-clockwise" aria-hidden="true" />
                  </button>
                  <a
                    className={`btn btn-sm btn-outline-secondary${srcPrevia ? '' : ' disabled'}`}
                    href={srcPrevia || undefined}
                    target="_blank"
                    rel="noopener"
                    title="Abrir em nova aba"
                    aria-label="Abrir a pré-visualização em nova aba"
                    aria-disabled={!srcPrevia}
                  >
                    <i className="bi bi-box-arrow-up-right" aria-hidden="true" />
                  </a>
                </div>
              </div>
              <div className="card-body p-0 bg-body-tertiary">
                {erroPrevia && (
                  <div className="alert alert-warning m-2 py-2 small" role="alert">
                    {erroPrevia}
                  </div>
                )}
                {srcPrevia ? (
                  <iframe
                    src={srcPrevia}
                    title="Pré-visualização do cartaz"
                    className="rh-quadro-cartaz border-0"
                  />
                ) : (
                  <div
                    className="rh-quadro-cartaz d-flex align-items-center justify-content-center text-muted"
                    role="status"
                  >
                    <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                    Gerando a pré-visualização…
                  </div>
                )}
              </div>
              <div className="card-footer bg-white small text-muted">
                Mostra os valores <strong>atuais do formulário</strong>, ainda não salvos. Sem aniversariantes
                no mês escolhido o cartaz sai vazio — troque o mês acima.
              </div>
            </section>
          </div>
        </div>
      </form>
    </>
  );
}
