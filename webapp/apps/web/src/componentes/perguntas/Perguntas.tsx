/**
 * Questionário reutilizável — os 8 tipos de pergunta (docs/porte-rh-parte-c.md
 * RHC38, RHC40, RHC48, RHC51, RHC52): o construtor (V/surveys/form.php), o
 * formulário de resposta (V/surveys/_answer_form.php) e as estatísticas
 * (V/surveys/show.php). Sem nada do RH nos nomes: o Meu espaço (etapa 8,
 * MEU2) usa as mesmas peças, com os contratos de `perguntas.ts`.
 *
 * O servidor confere tudo de novo (conferirResposta, normalizarPerguntas);
 * aqui, como no PHP, só a obrigatória em branco é barrada no navegador
 * ("Esta pergunta é obrigatória.") e a escolha com menos de 2 opções no
 * construtor. As barras das estatísticas são as do PHP (dist-row), em CSS.
 */
import { Fragment, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { RH } from '@unificar/shared';
import './perguntas.css';

type Tipo = RH.TipoPergunta;
const TIPOS_NA_TELA: Tipo[] = ['rating', 'scale', 'yes_no', 'choice', 'multiple', 'text', 'number', 'date'];

// Meu espaço e Assistente (etapa 8): início — o construtor e o formulário de
// resposta recebem, por propriedade, o conjunto de tipos, os rótulos, os
// textos de apoio e os tetos de cada uso (docs/porte-meu-espaco.md DMS9). Sem
// as propriedades, tudo continua como nas pesquisas do RH.
/** Textos e tetos do construtor que mudam de um uso para outro. */
export interface TextosDoConstrutor {
  pergunta?: string;
  apoio?: string;
  opcoes?: string;
  /** O aviso de perguntas travadas. */
  congeladas?: ReactNode;
  caracteresPergunta?: number;
  caracteresApoio?: number;
  /** O texto da pergunta é obrigatório no navegador (o Meu espaço ignora a linha sem texto, MS75). */
  exigirTexto?: boolean;
}
// Meu espaço e Assistente (etapa 8): fim

// ---------------------------------------------------------------------------
// Construtor

/** Uma pergunta como o construtor a edita (os campos do questions[i][...] do PHP). */
export interface PerguntaEditada<T extends string = Tipo> {
  chave: string;
  id: number;
  question: string;
  type: T;
  help_text: string;
  required: boolean;
  options: string;
  min: string;
  max: string;
  min_label: string;
  max_label: string;
}

let sequencia = 0;
export function novaPergunta<T extends string = Tipo>(tipo: T = 'rating' as T): PerguntaEditada<T> {
  sequencia += 1;
  return {
    chave: `n${sequencia}`,
    id: 0,
    question: '',
    type: tipo,
    help_text: '',
    required: false,
    options: '',
    min: '0',
    max: '10',
    min_label: '',
    max_label: '',
  };
}

/** A pergunta gravada (PerguntaDaPesquisa) no formato do construtor. */
export function paraEdicao(p: RH.PerguntaDaPesquisa): PerguntaEditada {
  const o = p.opcoes;
  return {
    chave: `p${p.id}`,
    id: p.id,
    question: p.pergunta,
    type: p.tipo,
    help_text: p.apoio ?? '',
    required: p.obrigatoria,
    options: o && 'options' in o ? o.options.join('\n') : '',
    min: o && 'min' in o ? String(o.min) : '0',
    max: o && 'max' in o ? String(o.max) : '10',
    min_label: o && 'min_label' in o ? o.min_label : '',
    max_label: o && 'max_label' in o ? o.max_label : '',
  };
}

/** O que vai ao servidor (RH.PerguntaDoConstrutor). */
export function paraEnvio(p: PerguntaEditada): RH.PerguntaDoConstrutor {
  return {
    ...(p.id > 0 ? { id: p.id } : {}),
    question: p.question,
    type: p.type,
    help_text: p.help_text,
    required: p.required ? '1' : '',
    options: p.options,
    min: p.min,
    max: p.max,
    min_label: p.min_label,
    max_label: p.max_label,
  };
}

/** A escolha precisa de 2 opções (o submit do construtor, RHC40). */
export function escolhasIncompletas(lista: readonly PerguntaEditada<string>[]): boolean {
  return lista.some(
    (p) =>
      (p.type === 'choice' || p.type === 'multiple') &&
      p.options.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '').length < 2,
  );
}

export function ConstrutorDePerguntas<T extends string = Tipo>({
  perguntas,
  aoMudar,
  congeladas,
  tipos = TIPOS_NA_TELA as unknown as readonly T[],
  rotulos = RH.ROTULOS_TIPO_PERGUNTA as unknown as Record<T, string>,
  textos = {},
}: {
  perguntas: PerguntaEditada<T>[];
  aoMudar: (lista: PerguntaEditada<T>[]) => void;
  congeladas: boolean;
  /** Os tipos oferecidos, na ordem da tela (padrão: os das pesquisas do RH). */
  tipos?: readonly T[];
  rotulos?: Record<T, string>;
  textos?: TextosDoConstrutor;
}) {
  const [tipoNovo, setTipoNovo] = useState<T>(tipos[0]!);
  const base = useId();
  const exigirTexto = textos.exigirTexto ?? true;
  const mudar = (i: number, campo: Partial<PerguntaEditada<T>>) =>
    aoMudar(perguntas.map((p, j) => (j === i ? { ...p, ...campo } : p)));
  const mover = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= perguntas.length) return;
    const nova = [...perguntas];
    [nova[i], nova[j]] = [nova[j]!, nova[i]!];
    aoMudar(nova);
  };
  return (
    <div className="card border-0 shadow-sm">
      <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center flex-wrap gap-2">
        <span>
          <i className="bi bi-list-check me-1" aria-hidden="true" /> Perguntas{' '}
          <span className="badge bg-secondary" aria-label={`${perguntas.length} pergunta(s)`}>
            {perguntas.length}
          </span>
        </span>
        {!congeladas && (
          <div className="d-flex gap-1 align-items-center">
            <label className="visually-hidden" htmlFor={`${base}-tipo`}>
              Tipo da nova pergunta
            </label>
            <select
              id={`${base}-tipo`}
              className="form-select form-select-sm w-auto"
              value={tipoNovo}
              onChange={(e) => setTipoNovo(e.target.value as T)}
            >
              {tipos.map((t) => (
                <option key={t} value={t}>
                  {rotulos[t]}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-outline-primary btn-sm"
              onClick={() => aoMudar([...perguntas, novaPergunta(tipoNovo)])}
            >
              <i className="bi bi-plus-lg me-1" aria-hidden="true" /> Adicionar
            </button>
          </div>
        )}
      </div>
      <div className="card-body">
        {congeladas && (
          <div className="alert alert-warning small py-2">
            <i className="bi bi-lock me-1" aria-hidden="true" />{' '}
            {textos.congeladas ??
              'Esta pesquisa já possui respostas: as perguntas estão congeladas para preservar os resultados.'}
          </div>
        )}
        <ol className="list-unstyled mb-0">
          {perguntas.map((p, i) => {
            const id = `${base}-q${i}`;
            return (
              <li key={p.chave} className="q-card" aria-label={`Pergunta ${i + 1}`}>
                <div className="d-flex align-items-start gap-2">
                  <div className="text-center q-lado">
                    <div className="q-num" aria-hidden="true">
                      {i + 1}
                    </div>
                    {!congeladas && (
                      <div className="btn-group-vertical btn-group-sm mt-1">
                        <button
                          type="button"
                          className="btn btn-light btn-sm"
                          title="Mover para cima"
                          aria-label={`Mover a pergunta ${i + 1} para cima`}
                          disabled={i === 0}
                          onClick={() => mover(i, -1)}
                        >
                          <i className="bi bi-chevron-up" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-light btn-sm"
                          title="Mover para baixo"
                          aria-label={`Mover a pergunta ${i + 1} para baixo`}
                          disabled={i === perguntas.length - 1}
                          onClick={() => mover(i, 1)}
                        >
                          <i className="bi bi-chevron-down" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                  <fieldset className="flex-grow-1" disabled={congeladas}>
                    <legend className="visually-hidden">Pergunta {i + 1}</legend>
                    <div className="row g-2">
                      <div className="col-md-8">
                        <label className="visually-hidden" htmlFor={`${id}-texto`}>
                          Texto da pergunta {i + 1}
                        </label>
                        <input
                          id={`${id}-texto`}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder={textos.pergunta ?? 'Texto da pergunta'}
                          required={exigirTexto}
                          maxLength={textos.caracteresPergunta ?? RH.LIMITES_PERGUNTAS.caracteresPergunta}
                          value={p.question}
                          onChange={(e) => mudar(i, { question: e.target.value })}
                        />
                      </div>
                      <div className="col-md-4">
                        <label className="visually-hidden" htmlFor={`${id}-tipo`}>
                          Tipo da pergunta {i + 1}
                        </label>
                        <select
                          id={`${id}-tipo`}
                          className="form-select form-select-sm"
                          value={p.type}
                          onChange={(e) => mudar(i, { type: e.target.value as T })}
                        >
                          {tipos.map((t) => (
                            <option key={t} value={t}>
                              {rotulos[t]}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="col-md-8">
                        <label className="visually-hidden" htmlFor={`${id}-apoio`}>
                          Texto de apoio da pergunta {i + 1}
                        </label>
                        <input
                          id={`${id}-apoio`}
                          type="text"
                          className="form-control form-control-sm"
                          placeholder={textos.apoio ?? 'Texto de apoio (opcional)'}
                          maxLength={textos.caracteresApoio ?? RH.LIMITES_PERGUNTAS.caracteresApoio}
                          value={p.help_text}
                          onChange={(e) => mudar(i, { help_text: e.target.value })}
                        />
                      </div>
                      <div className="col-md-4 d-flex align-items-center justify-content-between">
                        <div className="form-check form-switch mb-0">
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id={`${id}-obrigatoria`}
                            checked={p.required}
                            onChange={(e) => mudar(i, { required: e.target.checked })}
                          />
                          <label className="form-check-label small" htmlFor={`${id}-obrigatoria`}>
                            Obrigatória
                          </label>
                        </div>
                        {!congeladas && (
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm"
                            title="Remover"
                            aria-label={`Remover a pergunta ${i + 1}`}
                            onClick={() => {
                              if (window.confirm('Remover esta pergunta?'))
                                aoMudar(perguntas.filter((_, j) => j !== i));
                            }}
                          >
                            <i className="bi bi-trash" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {(p.type === 'choice' || p.type === 'multiple') && (
                        <div className="col-12">
                          <label className="visually-hidden" htmlFor={`${id}-opcoes`}>
                            Opções da pergunta {i + 1}
                          </label>
                          <textarea
                            id={`${id}-opcoes`}
                            className="form-control form-control-sm"
                            rows={3}
                            placeholder={textos.opcoes ?? 'Uma opção por linha (mínimo 2)'}
                            value={p.options}
                            onChange={(e) => mudar(i, { options: e.target.value })}
                          />
                        </div>
                      )}
                      {p.type === 'scale' && (
                        <div className="col-12">
                          <div className="row g-2">
                            {(
                              [
                                ['min', 'Mín.', 'number'],
                                ['max', 'Máx.', 'number'],
                                ['min_label', 'Rótulo mín. (ex.: Discordo)', 'text'],
                                ['max_label', 'Rótulo máx. (ex.: Concordo)', 'text'],
                              ] as const
                            ).map(([campo, dica, tipo]) => (
                              <div className="col-6 col-md-3" key={campo}>
                                <label className="visually-hidden" htmlFor={`${id}-${campo}`}>
                                  {dica} da pergunta {i + 1}
                                </label>
                                <input
                                  id={`${id}-${campo}`}
                                  type={tipo}
                                  className="form-control form-control-sm"
                                  placeholder={dica}
                                  maxLength={
                                    tipo === 'text' ? RH.LIMITES_PERGUNTAS.caracteresRotulo : undefined
                                  }
                                  value={p[campo]}
                                  onChange={(e) => mudar(i, { [campo]: e.target.value })}
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </fieldset>
                </div>
              </li>
            );
          })}
        </ol>
        {perguntas.length === 0 && (
          <p className="text-muted small text-center py-3 mb-0">
            Nenhuma pergunta ainda. Escolha um tipo e clique em <strong>Adicionar</strong>.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Responder

export type Respostas = Record<string, string | string[]>;

function preenchida(v: string | string[] | undefined): boolean {
  if (v === undefined) return false;
  return Array.isArray(v) ? v.length > 0 : v.trim() !== '';
}

// Meu espaço e Assistente (etapa 8): início — a pergunta como o formulário
// de resposta a lê (a das pesquisas do RH e o campo do Meu espaço, DMS9).
export interface PerguntaParaResponder {
  id: number;
  pergunta: string;
  tipo: string;
  apoio: string | null;
  obrigatoria: boolean;
  opcoes: RH.OpcoesPergunta | null;
}
// Meu espaço e Assistente (etapa 8): fim

export function FormularioDeRespostas({
  perguntas,
  anonima,
  enviando,
  aoEnviar,
  rotulo = 'Responder pesquisa',
  textoEnviar = 'Enviar respostas',
  antes,
  depois,
  textoCurtoEmLinha = false,
  caracteresTexto = RH.LIMITES_PERGUNTAS.caracteresTexto,
}: {
  perguntas: readonly PerguntaParaResponder[];
  /** Pesquisa anônima ou identificada (o aviso do RH); ausente, sem aviso. */
  anonima?: boolean;
  enviando: boolean;
  aoEnviar: (r: Respostas) => void;
  /** Meu espaço (etapa 8): o nome do formulário, o botão e os campos antes e depois das perguntas. */
  rotulo?: string;
  textoEnviar?: string;
  antes?: ReactNode;
  depois?: ReactNode;
  /** "Texto curto" numa linha (o 'text' do Meu espaço) e "Texto longo" ('textarea') na caixa. */
  textoCurtoEmLinha?: boolean;
  caracteresTexto?: number;
}) {
  const [r, setR] = useState<Respostas>({});
  const [faltando, setFaltando] = useState<Set<number>>(new Set());
  const blocos = useRef<Map<number, HTMLFieldSetElement>>(new Map());
  const base = useId();
  const valor = (id: number) => r[String(id)];
  const por = (id: number, v: string | string[]) => {
    setR((a) => ({ ...a, [String(id)]: v }));
    setFaltando((f) => {
      if (!f.has(id)) return f;
      const n = new Set(f);
      n.delete(id);
      return n;
    });
  };

  function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sem = new Set(perguntas.filter((q) => q.obrigatoria && !preenchida(valor(q.id))).map((q) => q.id));
    setFaltando(sem);
    if (sem.size > 0) {
      const primeira = perguntas.find((q) => sem.has(q.id));
      const el = primeira ? blocos.current.get(primeira.id) : undefined;
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.querySelector<HTMLElement>('input, textarea')?.focus();
      return;
    }
    aoEnviar(r);
  }

  return (
    <form onSubmit={enviar} noValidate aria-label={rotulo}>
      {antes}
      {perguntas.map((q, n) => {
        const id = `${base}-${q.id}`;
        const erro = faltando.has(q.id);
        const o = q.opcoes;
        const escolhas = o && 'options' in o ? o.options : [];
        let escala = o && 'min' in o ? { min: o.min, max: o.max } : { min: 0, max: 10 };
        if (escala.max <= escala.min) escala = { min: 0, max: 10 };
        const v = valor(q.id);
        return (
          <fieldset
            key={q.id}
            ref={(el) => {
              if (el) blocos.current.set(q.id, el);
              else blocos.current.delete(q.id);
            }}
            className="mb-4 pb-3 border-bottom survey-q"
            aria-describedby={
              `${q.apoio ? `${id}-apoio ` : ''}${erro ? `${id}-erro` : ''}`.trim() || undefined
            }
            aria-invalid={erro || undefined}
          >
            <legend className="form-label fw-semibold d-block fs-6" id={`${id}-titulo`}>
              <span className="text-muted me-1">{n + 1}.</span>
              {q.pergunta}
              {q.obrigatoria && (
                <span className="text-danger" title="Obrigatória">
                  {' '}
                  *<span className="visually-hidden"> (obrigatória)</span>
                </span>
              )}
            </legend>
            {q.apoio && (
              <div className="form-text mb-2" id={`${id}-apoio`}>
                {q.apoio}
              </div>
            )}
            {q.tipo === 'rating' ? (
              // Revisão 1 (web1-04): as estrelas na ordem do DOM de 1 a 5 (a seta
              // para a direita sobe a nota, como o leitor de tela anuncia); o
              // destaque das escolhidas vem da classe, não da ordem invertida.
              // Revisão 2 (web2-06): os grupos levam o nome da pergunta (o legend).
              <div
                className="estrelas"
                role="radiogroup"
                aria-labelledby={`${id}-titulo ${id}-nota`}
                title="1 a 5 estrelas"
              >
                <span className="visually-hidden" id={`${id}-nota`}>
                  Nota de 1 a 5
                </span>
                {[1, 2, 3, 4, 5].map((i) => (
                  <Fragment key={i}>
                    <input
                      type="radio"
                      name={id}
                      id={`${id}-${i}`}
                      value={i}
                      checked={v === String(i)}
                      onChange={() => por(q.id, String(i))}
                    />
                    <label
                      htmlFor={`${id}-${i}`}
                      title={`${i} estrela(s)`}
                      className={Number(v) >= i ? 'acesa' : undefined}
                    >
                      <i className="bi bi-star-fill" aria-hidden="true" />
                      <span className="visually-hidden">{i} estrela(s)</span>
                    </label>
                  </Fragment>
                ))}
              </div>
            ) : q.tipo === 'scale' ? (
              <div className="d-flex align-items-center flex-wrap gap-2">
                {o && 'min_label' in o && o.min_label && <small className="text-muted">{o.min_label}</small>}
                <div
                  className="scale-options btn-group flex-wrap"
                  role="radiogroup"
                  aria-labelledby={`${id}-titulo`}
                >
                  {Array.from({ length: escala.max - escala.min + 1 }, (_, k) => escala.min + k).map((i) => (
                    <Fragment key={i}>
                      <input
                        type="radio"
                        className="btn-check"
                        name={id}
                        id={`${id}-s${i}`}
                        value={i}
                        checked={v === String(i)}
                        onChange={() => por(q.id, String(i))}
                      />
                      <label className="btn btn-outline-primary btn-sm" htmlFor={`${id}-s${i}`}>
                        {i}
                      </label>
                    </Fragment>
                  ))}
                </div>
                {o && 'max_label' in o && o.max_label && <small className="text-muted">{o.max_label}</small>}
              </div>
            ) : q.tipo === 'yes_no' ? (
              <div className="btn-group" role="radiogroup" aria-labelledby={`${id}-titulo`}>
                <input
                  type="radio"
                  className="btn-check"
                  name={id}
                  id={`${id}-sim`}
                  value="sim"
                  checked={v === 'sim'}
                  onChange={() => por(q.id, 'sim')}
                />
                <label className="btn btn-outline-success" htmlFor={`${id}-sim`}>
                  <i className="bi bi-hand-thumbs-up me-1" aria-hidden="true" />
                  Sim
                </label>
                <input
                  type="radio"
                  className="btn-check"
                  name={id}
                  id={`${id}-nao`}
                  value="nao"
                  checked={v === 'nao'}
                  onChange={() => por(q.id, 'nao')}
                />
                <label className="btn btn-outline-danger" htmlFor={`${id}-nao`}>
                  <i className="bi bi-hand-thumbs-down me-1" aria-hidden="true" />
                  Não
                </label>
              </div>
            ) : q.tipo === 'choice' ? (
              escolhas.map((op, k) => (
                <div className="form-check" key={k}>
                  <input
                    className="form-check-input"
                    type="radio"
                    name={id}
                    id={`${id}-c${k}`}
                    value={op}
                    checked={v === op}
                    onChange={() => por(q.id, op)}
                  />
                  <label className="form-check-label" htmlFor={`${id}-c${k}`}>
                    {op}
                  </label>
                </div>
              ))
            ) : q.tipo === 'multiple' ? (
              <>
                {escolhas.map((op, k) => {
                  const lista = Array.isArray(v) ? v : [];
                  return (
                    <div className="form-check" key={k}>
                      <input
                        className="form-check-input"
                        type="checkbox"
                        id={`${id}-m${k}`}
                        value={op}
                        checked={lista.includes(op)}
                        onChange={(e) =>
                          por(q.id, e.target.checked ? [...lista, op] : lista.filter((x) => x !== op))
                        }
                      />
                      <label className="form-check-label" htmlFor={`${id}-m${k}`}>
                        {op}
                      </label>
                    </div>
                  );
                })}
                <div className="form-text">Marque todas as opções que se aplicam.</div>
              </>
            ) : q.tipo === 'number' ? (
              <input
                type="number"
                step="any"
                className="form-control campo-curto"
                aria-label={q.pergunta}
                value={typeof v === 'string' ? v : ''}
                onChange={(e) => por(q.id, e.target.value)}
              />
            ) : q.tipo === 'date' ? (
              <input
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                className="form-control campo-curto"
                aria-label={q.pergunta}
                value={typeof v === 'string' ? v : ''}
                onChange={(e) => por(q.id, e.target.value)}
              />
            ) : q.tipo === 'text' && textoCurtoEmLinha ? (
              <input
                type="text"
                className="form-control"
                maxLength={caracteresTexto}
                aria-label={q.pergunta}
                value={typeof v === 'string' ? v : ''}
                onChange={(e) => por(q.id, e.target.value)}
              />
            ) : (
              <textarea
                className="form-control"
                rows={3}
                maxLength={caracteresTexto}
                aria-label={q.pergunta}
                value={typeof v === 'string' ? v : ''}
                onChange={(e) => por(q.id, e.target.value)}
              />
            )}
            {erro && (
              <div className="invalid-feedback d-block small" id={`${id}-erro`} role="alert">
                Esta pergunta é obrigatória.
              </div>
            )}
          </fieldset>
        );
      })}
      {depois}
      {anonima === undefined ? null : anonima ? (
        <p className="small text-muted">
          <i className="bi bi-incognito me-1" aria-hidden="true" />
          Pesquisa anônima: suas respostas não são vinculadas ao seu nome — apenas registramos que você
          participou.
        </p>
      ) : (
        <p className="small text-muted">
          <i className="bi bi-person-check me-1" aria-hidden="true" />
          Pesquisa identificada: suas respostas ficam associadas ao seu usuário.
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={enviando}>
        <i className="bi bi-send me-1" aria-hidden="true" /> {enviando ? 'Enviando…' : textoEnviar}
      </button>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Estatísticas

function cor(pct: number): string {
  return pct >= 70 ? 'success' : pct >= 40 ? 'warning' : 'danger';
}

/** mb_strimwidth($opt, 0, 22, '…'). */
function cortar(t: string): string {
  const c = Array.from(t);
  return c.length > 22 ? `${c.slice(0, 21).join('')}…` : t;
}

/** Linhas que passam do teto do servidor ficam atrás de "Mostrar mais" (XR223). */
const LINHAS_VISIVEIS = 50;

function ListaDeTextos({ itens, datas }: { itens: string[]; datas: boolean }) {
  const [todos, setTodos] = useState(false);
  const mostrar = todos ? itens : itens.slice(0, LINHAS_VISIVEIS);
  return (
    <>
      <ul className="list-group list-group-flush small lista-respostas" tabIndex={0} aria-label="Respostas">
        {mostrar.map((t, i) => (
          <li key={i} className="list-group-item px-0 py-1 resposta-livre">
            <i
              className={`bi ${datas ? 'bi-calendar' : 'bi-chat-left-text'} text-muted me-1`}
              aria-hidden="true"
            />
            {t}
          </li>
        ))}
      </ul>
      {!todos && itens.length > LINHAS_VISIVEIS && (
        <button type="button" className="btn btn-link btn-sm px-0" onClick={() => setTodos(true)}>
          Mostrar mais ({itens.length - LINHAS_VISIVEIS})
        </button>
      )}
    </>
  );
}

export function EstatisticasDasPerguntas({
  itens,
}: {
  itens: readonly { pergunta: RH.PerguntaDaPesquisa; estatistica: RH.EstatisticaDaPergunta }[];
}) {
  if (itens.length === 0)
    return <p className="text-muted text-center py-3 mb-0">Nenhuma pergunta cadastrada.</p>;
  return (
    <>
      {itens.map(({ pergunta: q, estatistica: st }, n) => {
        const total = st.respostas;
        const o = q.opcoes;
        let min = q.tipo === 'rating' ? 1 : o && 'min' in o ? o.min : 0;
        let max = q.tipo === 'rating' ? 5 : o && 'max' in o ? o.max : 10;
        if (max <= min) [min, max] = [0, 10];
        const pct = st.media !== null ? Math.round(((st.media - min) * 100) / Math.max(1, max - min)) : 0;
        return (
          <section key={q.id} className="mb-4 pb-3 border-bottom" aria-labelledby={`est-${q.id}`}>
            <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
              <h3 className="h6 fw-semibold mb-1" id={`est-${q.id}`}>
                <span className="text-muted me-1">{n + 1}.</span>
                {q.pergunta} {q.obrigatoria && <span className="text-danger">*</span>}
              </h3>
              <small className="text-muted">
                <span className="badge bg-light text-dark border">{RH.ROTULOS_TIPO_PERGUNTA[q.tipo]}</span>{' '}
                {total} resposta(s)
              </small>
            </div>
            {q.apoio && <small className="text-muted d-block mb-2">{q.apoio}</small>}
            {total === 0 ? (
              <p className="text-muted small mb-0">Sem respostas.</p>
            ) : q.tipo === 'rating' || q.tipo === 'scale' ? (
              <>
                <div className="d-flex align-items-center gap-3 mb-2">
                  <div className={`fs-3 fw-bold text-${cor(pct)}`}>
                    {st.media?.toFixed(2).replace(/\.?0+$/, '') ?? '—'}
                    {q.tipo === 'rating' && (
                      <i className="bi bi-star-fill text-warning fs-6 ms-1" aria-hidden="true" />
                    )}
                  </div>
                  <div className="flex-grow-1">
                    <div
                      className="progress barra-media"
                      role="progressbar"
                      aria-label="Média na escala"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div className={`progress-bar bg-${cor(pct)}`} style={{ width: `${pct}%` }} />
                    </div>
                    <small className="text-muted">
                      média (escala {min}–{max})
                      {q.tipo === 'scale' && o && 'min_label' in o && (o.min_label || o.max_label)
                        ? `: ${o.min_label} … ${o.max_label}`
                        : ''}
                    </small>
                  </div>
                </div>
                {st.distribuicao.map((d) => (
                  <div className="dist-row" key={d.rotulo}>
                    <span className="lbl">
                      {d.rotulo}
                      {q.tipo === 'rating' ? ' ★' : ''}
                    </span>
                    <div className="bar" aria-hidden="true">
                      <div style={{ width: `${Math.round(d.percentual)}%` }} />
                    </div>
                    <span className="val">
                      {d.total} ({Math.round(d.percentual)}%)
                    </span>
                  </div>
                ))}
              </>
            ) : q.tipo === 'number' ? (
              <div className="d-flex gap-4">
                <div>
                  <small className="text-muted d-block">Média</small>
                  <strong className="fs-5">{st.media ?? '—'}</strong>
                </div>
                <div>
                  <small className="text-muted d-block">Mínimo</small>
                  <strong className="fs-5">{st.minimo ?? '—'}</strong>
                </div>
                <div>
                  <small className="text-muted d-block">Máximo</small>
                  <strong className="fs-5">{st.maximo ?? '—'}</strong>
                </div>
              </div>
            ) : q.tipo === 'yes_no' || q.tipo === 'choice' || q.tipo === 'multiple' ? (
              <>
                {st.distribuicao.map((d) => (
                  <div className="dist-row" key={d.rotulo}>
                    <span className="lbl" title={d.rotulo}>
                      {cortar(d.rotulo)}
                    </span>
                    <div className="bar" aria-hidden="true">
                      <div
                        className={d.rotulo === 'Não' ? 'bg-danger' : d.rotulo === 'Sim' ? 'bg-success' : ''}
                        style={{ width: `${Math.round(d.percentual)}%` }}
                      />
                    </div>
                    <span className="val">
                      {d.total} ({Math.round(d.percentual)}%)
                    </span>
                  </div>
                ))}
                {q.tipo === 'multiple' && (
                  <small className="text-muted">
                    Percentual sobre o total de respondentes (cada um pode marcar várias opções).
                  </small>
                )}
              </>
            ) : (
              <ListaDeTextos itens={st.lista} datas={q.tipo === 'date'} />
            )}
          </section>
        );
      })}
    </>
  );
}
