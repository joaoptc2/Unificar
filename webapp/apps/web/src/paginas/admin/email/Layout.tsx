/**
 * Aba "Layout" do e-mail — a casca de todos os e-mails do portal
 * (docs/porte-administracao.md AD90–AD92; C/admin_mail.php:852-1026): os
 * cartões Cabeçalho, Corpo e Rodapé, os selos de contraste ao lado das
 * cores (a mesma conta da WCAG do assets/core/contrast.js e do
 * Tokens::contrastReport), "Salvar layout", "Restaurar padrão", "Enviar um
 * teste" e a pré-visualização ao lado.
 *
 * A pré-visualização mostra os valores do formulário, ainda não salvos: o
 * quadro abre a rota da prévia do servidor (GET, os valores no endereço) e
 * a resposta vem com a CSP dela — sandbox, sem a origem do app (XA23) —, em
 * vez do POST do formulário para o quadro que o PHP fazia.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao, Nucleo } from '@unificar/shared';
import { api, ErroDaApi, PREFIXO_API } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando, FalhaAoCarregar } from '../../../componentes/Estados';
import { useTituloDaTela } from '../../../titulo';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO, tipoDoAviso } from '../comum';

const CHAVE_LAYOUT = [...CHAVES_ADMIN.email, 'layout'] as const;

// ── Contraste (WCAG 2.1), a cópia do assets/core/contrast.js ────────────
function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, '');
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) h = '0d5c8f';
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function luminancia(hex: string): number {
  const canal = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = rgb(hex);
  return 0.2126 * canal(r) + 0.7152 * canal(g) + 0.0722 * canal(b);
}
function razao(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** A cor de texto (escura ou branca) com mais contraste sobre o fundo (Tokens / corDeTexto). */
function corDeTexto(fundo: string): string {
  return razao(Nucleo.CORES_MARCA.contrasteEscuro, fundo) > razao('#ffffff', fundo)
    ? Nucleo.CORES_MARCA.contrasteEscuro
    : Nucleo.CORES_MARCA.contrasteClaro;
}

function SeloDeContraste({ frente, fundo }: { frente: string; fundo: string }) {
  const r = razao(frente, fundo);
  const nivel = r >= 4.5 ? 'ok' : r >= 3 ? 'aviso' : 'erro';
  const texto = `${r.toFixed(1).replace('.', ',')}:1`;
  const resumo =
    nivel === 'ok' ? (r >= 7 ? 'AAA' : 'AA') : nivel === 'aviso' ? 'AA só em texto grande' : 'não legível';
  const classe =
    nivel === 'ok' ? 'text-bg-success' : nivel === 'aviso' ? 'text-bg-warning' : 'text-bg-danger';
  const icone = nivel === 'ok' ? 'bi-check-lg' : nivel === 'aviso' ? 'bi-exclamation-triangle' : 'bi-x-lg';
  const titulo =
    nivel === 'ok'
      ? 'Contraste suficiente para texto normal (WCAG AA exige 4,5:1).'
      : nivel === 'aviso'
        ? 'Passa só em texto grande (≥ 24px, ou 19px em negrito). Para texto normal, a WCAG AA exige 4,5:1.'
        : 'Combinação ilegível: a WCAG AA exige 4,5:1 para texto normal e 3:1 para texto grande.';
  return (
    <span className={`badge ${classe} portal-contraste`} title={titulo}>
      <i className={`bi ${icone} me-1`} aria-hidden="true" />
      {texto} · {resumo}
    </span>
  );
}

export function AbaLayout() {
  useTituloDaTela('E-mail — layout');
  const layout = useQuery({
    queryKey: CHAVE_LAYOUT,
    queryFn: () => api.get('/admin/email/layout', Administracao.LayoutEmailTela),
    ...OPCOES_DE_FORMULARIO,
  });
  if (layout.isPending) return <Carregando />;
  if (layout.isError) return <FalhaAoCarregar erro={layout.error} />;
  return <FormularioLayoutEmail key={layout.dataUpdatedAt} dados={layout.data} />;
}

function FormularioLayoutEmail({ dados }: { dados: Administracao.LayoutEmailTela }) {
  const cliente = useQueryClient();
  const inicial = useMemo(() => {
    const v: Record<string, string> = { ...Nucleo.PADROES_CASCA, ...dados.valores };
    // Os seletores de cor precisam de uma cor: vazio = a da marca (e o texto com mais contraste).
    if (!v.header_bg) v.header_bg = dados.corDaMarca;
    if (!v.header_text) v.header_text = corDeTexto(v.header_bg);
    if (!v.link_color) v.link_color = dados.corDaMarca;
    return v;
  }, [dados]);
  const [valores, setValores] = useState<Record<string, string>>(inicial);
  const [enviando, setEnviando] = useState(false);
  const v = (c: string) => valores[c] ?? '';
  const mudar = (c: string, valor: string) => setValores((atual) => ({ ...atual, [c]: valor }));
  const caixa = (c: string) => ({
    checked: v(c) === '1',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => mudar(c, e.target.checked ? '1' : '0'),
  });

  // A prévia acompanha o formulário, com uma pausa para não pedir a cada tecla.
  const [previa, setPrevia] = useState(() => enderecoDaPrevia(inicial));
  useEffect(() => {
    const t = window.setTimeout(() => setPrevia(enderecoDaPrevia(valores)), 600);
    return () => window.clearTimeout(t);
  }, [valores]);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.put('/admin/email/layout', Administracao.ResultadoLayoutEmail, { valores });
      avisar(tipoDoAviso(r.tipo), r.mensagem);
      await cliente.invalidateQueries({ queryKey: CHAVE_LAYOUT });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar o layout.');
    } finally {
      setEnviando(false);
      window.scrollTo(0, 0);
    }
  }

  async function restaurar() {
    if (!window.confirm('Restaurar o layout padrão dos e-mails?')) return;
    setEnviando(true);
    try {
      const r = await api.post('/admin/email/layout/restaurar', Administracao.RespostaComAviso);
      avisar('sucesso', r.mensagem);
      await cliente.invalidateQueries({ queryKey: CHAVE_LAYOUT });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível restaurar o layout.');
    } finally {
      setEnviando(false);
      window.scrollTo(0, 0);
    }
  }

  const cor = (campo: string, rotulo: string, contraste?: [string, string], ajuda?: string) => (
    <>
      <label className="form-label d-flex flex-wrap align-items-center gap-2" htmlFor={`ml-${campo}`}>
        <span>{rotulo}</span>
        {contraste && <SeloDeContraste frente={v(contraste[0])} fundo={v(contraste[1])} />}
      </label>
      <input
        type="color"
        className="form-control form-control-color w-100"
        id={`ml-${campo}`}
        value={v(campo)}
        aria-describedby={ajuda ? `ml-${campo}-ajuda` : undefined}
        onChange={(e) => mudar(campo, e.target.value)}
      />
      {ajuda && (
        <div className="form-text" id={`ml-${campo}-ajuda`}>
          {ajuda}
        </div>
      )}
    </>
  );

  return (
    <>
      <p className="text-muted">
        A casca de todos os e-mails do portal — comunicados, pesquisas, avisos de vencimento, redefinição de
        senha. Cada mensagem traz o seu texto; o cabeçalho, as cores e o rodapé vêm daqui. Vale também para o
        que já está na fila, porque a casca é aplicada no envio.
      </p>
      <form onSubmit={(e) => void salvar(e)}>
        <div className="row g-3">
          <div className="col-12 col-xl-5">
            <div className="card mb-3">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Cabeçalho</h2>
              </div>
              <div className="card-body">
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    role="switch"
                    id="ml-enabled"
                    aria-describedby="ml-enabled-ajuda"
                    {...caixa('enabled')}
                  />
                  <label className="form-check-label" htmlFor="ml-enabled">
                    Aplicar este layout aos e-mails
                  </label>
                  <div className="form-text" id="ml-enabled-ajuda">
                    Desligado, cada mensagem sai como o módulo a escreveu (comportamento antigo).
                  </div>
                </div>
                <div className="row g-3">
                  <div className="col-6">
                    {cor('header_bg', 'Cor do cabeçalho', undefined, 'Padrão: a cor da marca.')}
                  </div>
                  <div className="col-6">
                    {cor('header_text', 'Texto do cabeçalho', ['header_text', 'header_bg'])}
                  </div>
                </div>
                <div className="d-flex flex-wrap gap-3 mt-3">
                  <div className="form-check">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="ml-logo"
                      {...caixa('show_logo')}
                    />
                    <label className="form-check-label" htmlFor="ml-logo">
                      Mostrar o logotipo
                    </label>
                  </div>
                  <div className="form-check">
                    <input
                      className="form-check-input"
                      type="checkbox"
                      id="ml-nome"
                      {...caixa('show_name')}
                    />
                    <label className="form-check-label" htmlFor="ml-nome">
                      Mostrar o nome da organização
                    </label>
                  </div>
                </div>
              </div>
            </div>
            <div className="card mb-3">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Corpo</h2>
              </div>
              <div className="card-body">
                <div className="row g-3">
                  <div className="col-6 col-md-4">{cor('body_bg', 'Fundo da página')}</div>
                  <div className="col-6 col-md-4">{cor('card_bg', 'Fundo do cartão')}</div>
                  <div className="col-6 col-md-4">
                    {cor('text_color', 'Cor do texto', ['text_color', 'card_bg'])}
                  </div>
                  <div className="col-6 col-md-4">
                    {cor('link_color', 'Cor dos links', ['link_color', 'card_bg'])}
                  </div>
                  <div className="col-6 col-md-4">
                    <label className="form-label" htmlFor="ml-width">
                      Largura (px)
                    </label>
                    <input
                      type="number"
                      className="form-control"
                      id="ml-width"
                      min={320}
                      max={900}
                      step={10}
                      value={v('width')}
                      onChange={(e) => mudar('width', e.target.value)}
                    />
                  </div>
                  <div className="col-6 col-md-4">
                    <label className="form-label" htmlFor="ml-radius">
                      Cantos (px)
                    </label>
                    <input
                      type="number"
                      className="form-control"
                      id="ml-radius"
                      min={0}
                      max={24}
                      value={v('radius')}
                      onChange={(e) => mudar('radius', e.target.value)}
                    />
                  </div>
                  <div className="col-12">
                    <label className="form-label" htmlFor="ml-font">
                      Fonte
                    </label>
                    <select
                      className="form-select"
                      id="ml-font"
                      aria-describedby="ml-font-ajuda"
                      value={v('font')}
                      onChange={(e) => mudar('font', e.target.value)}
                    >
                      {Object.entries(Nucleo.FONTES_CASCA).map(([pilha, rotulo]) => (
                        <option value={pilha} key={pilha}>
                          {rotulo}
                        </option>
                      ))}
                    </select>
                    <div className="form-text" id="ml-font-ajuda">
                      Só fontes que existem nos clientes de e-mail — fonte da web não carrega no Outlook.
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div className="card mb-3">
              <div className="card-header">
                <h2 className="h6 mb-0 fw-normal">Rodapé</h2>
              </div>
              <div className="card-body">
                <div className="mb-3">
                  <label className="form-label" htmlFor="ml-signature">
                    Assinatura
                  </label>
                  <input
                    type="text"
                    className="form-control"
                    id="ml-signature"
                    maxLength={120}
                    placeholder={dados.nomeDaOrganizacao}
                    aria-describedby="ml-signature-ajuda"
                    value={v('signature')}
                    onChange={(e) => mudar('signature', e.target.value)}
                  />
                  <div className="form-text" id="ml-signature-ajuda">
                    Vazio usa o nome da organização.
                  </div>
                </div>
                <div className="mb-3">
                  <label className="form-label" htmlFor="ml-footer-note">
                    Aviso
                  </label>
                  <textarea
                    className="form-control"
                    id="ml-footer-note"
                    rows={2}
                    maxLength={500}
                    value={v('footer_note')}
                    onChange={(e) => mudar('footer_note', e.target.value)}
                  />
                </div>
                <div className="mb-0">
                  <label className="form-label" htmlFor="ml-footer-extra">
                    Texto adicional (HTML simples)
                  </label>
                  <textarea
                    className="form-control font-monospace"
                    id="ml-footer-extra"
                    rows={2}
                    maxLength={500}
                    placeholder="Endereço, telefone, aviso de confidencialidade…"
                    value={v('footer_extra')}
                    onChange={(e) => mudar('footer_extra', e.target.value)}
                  />
                </div>
              </div>
            </div>
            <div className="d-flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={enviando}>
                <i className="bi bi-check-lg me-1" aria-hidden="true" />
                Salvar layout
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary"
                disabled={enviando}
                onClick={() => void restaurar()}
              >
                <i className="bi bi-arrow-counterclockwise me-1" aria-hidden="true" />
                Restaurar padrão
              </button>
              <Link className="btn btn-outline-primary ms-auto" to="/admin/email/teste">
                <i className="bi bi-send-check me-1" aria-hidden="true" />
                Enviar um teste
              </Link>
            </div>
          </div>
          <div className="col-12 col-xl-7">
            <div className="card previa-email">
              <div className="card-header d-flex align-items-center gap-2">
                <h2 className="h6 mb-0 fw-normal">
                  <i className="bi bi-eye me-1" aria-hidden="true" />
                  Pré-visualização
                </h2>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary ms-auto"
                  title="Atualizar"
                  aria-label="Atualizar a pré-visualização"
                  onClick={() => setPrevia(enderecoDaPrevia(valores, true))}
                >
                  <i className="bi bi-arrow-clockwise" aria-hidden="true" />
                </button>
              </div>
              <div className="card-body p-0">
                {/* O Referer da própria origem é a prova de que o pedido parte da tela em
                    navegadores sem Sec-Fetch-Site (seg1-04); a página do app manda no-referrer. */}
                <iframe
                  title="Pré-visualização do e-mail"
                  className="quadro-previa-email"
                  src={previa}
                  referrerPolicy="same-origin"
                />
              </div>
              <div className="card-footer small text-muted">
                Mostra os valores atuais do formulário, ainda não salvos. O HTML usa tabelas e estilo embutido
                — é o que Outlook e Gmail renderizam de forma previsível.
              </div>
            </div>
          </div>
        </div>
      </form>
    </>
  );
}

let contadorDePrevias = 0;
/** O endereço da prévia com os valores do formulário (o servidor os normaliza como na gravação). */
function enderecoDaPrevia(valores: Record<string, string>, forcar = false): string {
  const p = new URLSearchParams({ valores: JSON.stringify(valores) });
  if (forcar) p.set('n', String(++contadorDePrevias));
  return `${PREFIXO_API}/admin/email/layout/previa?${p.toString()}`;
}
