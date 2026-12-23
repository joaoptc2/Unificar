/**
 * Árvore de micropermissões (admin_perm_tree, C/admin.php:118-197;
 * docs/porte-administracao.md AD37): um cartão por módulo com catálogo, um
 * botão por preset (marca exatamente as chaves do preset expandido e
 * desmarca as outras do módulo), "Marcar tudo" e "Limpar"; um bloco por
 * recurso (rótulo em caixa alta e "todas", que marca as ações do recurso) e
 * uma caixa por ação. Na ficha do usuário, as herdadas de grupo levam o
 * ícone "Herdada de grupo" e a legenda embaixo.
 *
 * Só desenha e devolve as marcadas por módulo: o diff do que a tela mostrou
 * (perms_mostradas, AD38) é de quem grava.
 */
import { CATALOGO, ehSlug, expandir, presetsDoModulo, Administracao } from '@unificar/shared';
import type { ModuloDaArvore } from './comum';

const M = Administracao.MENSAGENS_ADMINISTRACAO;

export type MarcadasPorModulo = Record<string, ReadonlySet<string>>;

interface DefRecurso {
  rotulo: string;
  acoes: Record<string, string>;
}

function recursosDe(slug: string): [string, DefRecurso][] {
  if (!ehSlug(slug)) return [];
  return Object.entries(CATALOGO[slug].permissoes as Record<string, DefRecurso>);
}

export function ArvoreDePermissoes({
  modulos,
  marcadas,
  herdadas,
  mudar,
}: {
  modulos: ModuloDaArvore[];
  marcadas: MarcadasPorModulo;
  /** Só na ficha do usuário: as herdadas de grupo, com o ícone e a legenda. */
  herdadas?: MarcadasPorModulo;
  mudar: (slug: string, chaves: Set<string>) => void;
}) {
  return (
    <>
      {modulos.map((m) => {
        const recursos = recursosDe(m.slug);
        if (recursos.length === 0) return null;
        const atuais = marcadas[m.slug] ?? new Set<string>();
        const herdadasDoModulo = herdadas?.[m.slug];
        const todas = recursos.flatMap(([r, def]) => Object.keys(def.acoes).map((a) => `${r}.${a}`));
        const trocar = (chave: string, ligar: boolean) => {
          const nova = new Set(atuais);
          if (ligar) nova.add(chave);
          else nova.delete(chave);
          mudar(m.slug, nova);
        };
        return (
          <section className="card mb-3 perm-module" data-module={m.slug} key={m.slug} aria-label={m.nome}>
            <div className="card-header d-flex flex-wrap align-items-center gap-2">
              <strong className="me-auto">
                <i className={`bi ${m.icone} me-1`} aria-hidden="true" />
                {m.nome}
              </strong>
              {Object.entries(presetsDoModulo(m.slug)).map(([chave, preset]) => (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary preset-btn"
                  key={chave}
                  onClick={() => mudar(m.slug, new Set(expandir(m.slug, preset.chaves)))}
                >
                  <i className="bi bi-magic me-1" aria-hidden="true" />
                  {preset.rotulo || chave}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-sm btn-outline-primary"
                onClick={() => mudar(m.slug, new Set(todas))}
              >
                {M.marcarTudo}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => mudar(m.slug, new Set())}
              >
                {M.limpar}
              </button>
            </div>
            <div className="card-body py-2">
              <div className="row">
                {recursos.map(([recurso, def]) => (
                  <fieldset className="col-12 col-md-6 col-xl-4 py-2 perm-resource" key={recurso}>
                    <legend className="fw-semibold small text-uppercase text-muted mb-1 d-flex align-items-center fs-6">
                      <span className="small">{def.rotulo || recurso}</span>
                      <button
                        type="button"
                        className="btn btn-link p-0 ms-2 small fw-normal text-decoration-none"
                        aria-label={`Marcar todas: ${def.rotulo || recurso}`}
                        onClick={() => {
                          const nova = new Set(atuais);
                          for (const a of Object.keys(def.acoes)) nova.add(`${recurso}.${a}`);
                          mudar(m.slug, nova);
                        }}
                      >
                        {M.todas}
                      </button>
                    </legend>
                    {Object.entries(def.acoes).map(([acao, rotulo]) => {
                      const chave = `${recurso}.${acao}`;
                      const id = `p_${m.slug}_${recurso}_${acao}`;
                      const herdada = herdadasDoModulo?.has(chave) ?? false;
                      return (
                        <div className="form-check form-check-inline me-3" key={acao}>
                          <input
                            className="form-check-input"
                            type="checkbox"
                            id={id}
                            value={chave}
                            checked={atuais.has(chave)}
                            data-inherited={herdada ? '1' : undefined}
                            onChange={(e) => trocar(chave, e.target.checked)}
                          />
                          <label className="form-check-label" htmlFor={id}>
                            {rotulo}
                            {herdada && (
                              <>
                                {' '}
                                <i
                                  className="bi bi-diagram-3 text-info"
                                  title={M.herdadaDeGrupo}
                                  aria-hidden="true"
                                />
                                <span className="visually-hidden"> ({M.herdadaDeGrupo})</span>
                              </>
                            )}
                          </label>
                        </div>
                      );
                    })}
                  </fieldset>
                ))}
              </div>
            </div>
          </section>
        );
      })}
      {herdadas && (
        <p className="small text-muted">
          <i className="bi bi-diagram-3 text-info" aria-hidden="true" /> {M.legendaHerdada}
        </p>
      )}
    </>
  );
}

/** As chaves do catálogo do módulo, na ordem dele, que estão no conjunto (array_intersect(allKeys, ...)). */
export function naOrdemDoCatalogo(slug: string, chaves: ReadonlySet<string>): string[] {
  return recursosDe(slug)
    .flatMap(([r, def]) => Object.keys(def.acoes).map((a) => `${r}.${a}`))
    .filter((k) => chaves.has(k));
}
