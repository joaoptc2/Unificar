/**
 * "Identidade por unidade" (admin_appearance.php:383-456; docs/porte-aparencia.md
 * AP60, AP61): só com mais de uma unidade ativa. Acordeão com as unidades
 * por nome, o selo de personalizações e o formulário de nome, primária e
 * destaque (em branco = herda do portal, cujo valor aparece como sugestão).
 *
 * Divergência (XA19): sai a frase "O logotipo por unidade é enviado pela tela
 * de cada unidade." — essa tela não existe (PDA8).
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Aparencia, OkResposta } from '@unificar/shared';
import { api, ErroDaApi } from '../../../api';
import { avisar } from '../../../avisos';
import { Carregando } from '../../../componentes/Estados';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const PADRAO_COR_OU_VAZIO = '^(#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}))?$';

function Unidade({
  u,
  portal,
  aberta,
  alternar,
}: {
  u: Aparencia.UnidadeNaLista;
  portal: Aparencia.ListaUnidades['portal'];
  aberta: boolean;
  alternar: () => void;
}) {
  const cliente = useQueryClient();
  const [name, setName] = useState(u.name);
  const [primary, setPrimary] = useState(u.primary);
  const [accent, setAccent] = useState(u.accent);
  const [ocupado, setOcupado] = useState(false);
  const idCorpo = `un${u.id}`;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setOcupado(true);
    try {
      await api.put(`/aparencia/unidades/${u.id}`, OkResposta, { name, primary, accent });
      avisar('sucesso', M.unidadeSalva);
      await Promise.all([
        cliente.invalidateQueries({ queryKey: ['aparencia', 'unidades'] }),
        cliente.invalidateQueries({ queryKey: ['me'] }),
      ]);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : M.unidadeInvalida);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="accordion-item">
      <h3 className="accordion-header">
        <button
          className={`accordion-button${aberta ? '' : ' collapsed'}`}
          type="button"
          aria-expanded={aberta}
          aria-controls={idCorpo}
          onClick={alternar}
        >
          {u.nome}
          {u.personalizacoes > 0 ? (
            <span className="badge text-bg-info ms-2">{u.personalizacoes} personalização(ões)</span>
          ) : (
            <span className="badge text-bg-light border ms-2">herda tudo do portal</span>
          )}
        </button>
      </h3>
      <div id={idCorpo} className={`accordion-collapse collapse${aberta ? ' show' : ''}`}>
        <div className="accordion-body">
          <form className="row g-2 align-items-end" onSubmit={(e) => void salvar(e)}>
            <div className="col-12 col-md-4">
              <label className="form-label small" htmlFor={`${idCorpo}-nome`}>
                Nome exibido
              </label>
              <input
                className="form-control form-control-sm"
                id={`${idCorpo}-nome`}
                name="name"
                maxLength={120}
                value={name}
                placeholder={portal.name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-3">
              <label className="form-label small" htmlFor={`${idCorpo}-primaria`}>
                Cor primária
              </label>
              <input
                type="text"
                className="form-control form-control-sm"
                id={`${idCorpo}-primaria`}
                name="primary"
                value={primary}
                placeholder={portal.primary}
                pattern={PADRAO_COR_OU_VAZIO}
                maxLength={7}
                onChange={(e) => setPrimary(e.target.value)}
              />
            </div>
            <div className="col-6 col-md-3">
              <label className="form-label small" htmlFor={`${idCorpo}-destaque`}>
                Cor de destaque
              </label>
              <input
                type="text"
                className="form-control form-control-sm"
                id={`${idCorpo}-destaque`}
                name="accent"
                value={accent}
                placeholder={portal.accent}
                pattern={PADRAO_COR_OU_VAZIO}
                maxLength={7}
                onChange={(e) => setAccent(e.target.value)}
              />
            </div>
            <div className="col-12 col-md-2">
              <button className="btn btn-sm btn-primary w-100" disabled={ocupado}>
                Salvar<span className="visually-hidden"> a identidade de {u.nome}</span>
              </button>
            </div>
            <div className="col-12">
              <div className="form-text">
                Em branco = usa o valor do portal (mostrado como sugestão no campo).
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

export function IdentidadePorUnidade() {
  const consulta = useQuery({
    queryKey: ['aparencia', 'unidades'],
    queryFn: () => api.get('/aparencia/unidades', A.ListaUnidades),
  });
  const [aberta, setAberta] = useState<number | null>(null);
  const lista = consulta.data;
  return (
    <div className="card mb-3">
      <div className="card-header d-flex flex-wrap align-items-center gap-2">
        <span role="heading" aria-level={2}>
          <i className="bi bi-buildings me-1" aria-hidden="true" />
          Identidade por unidade
        </span>
        <span className="small text-muted">
          O que ficar em branco herda do portal. São poucas chaves de propósito: quem circula entre as
          unidades precisa reconhecer o mesmo sistema.
        </span>
      </div>
      <div className="card-body">
        {consulta.isPending ? (
          <Carregando texto="Carregando as unidades…" />
        ) : consulta.error || !lista ? (
          <div className="alert alert-danger small mb-0" role="alert">
            {consulta.error instanceof ErroDaApi
              ? consulta.error.message
              : 'Não foi possível carregar as unidades.'}
          </div>
        ) : (
          <div className="accordion" id="accUnidades">
            {lista.unidades.map((u) => (
              <Unidade
                // Depois de salvar, a lista volta do servidor: o formulário recomeça com o gravado.
                key={`${u.id}:${u.name}:${u.primary}:${u.accent}`}
                u={u}
                portal={lista.portal}
                aberta={aberta === u.id}
                alternar={() => setAberta((a) => (a === u.id ? null : u.id))}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
