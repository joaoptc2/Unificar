/**
 * Busca por código — M/pages/equipment.php, ação lookup (MA47): o leitor USB
 * (ou QR) digita o código e confirma; os 12 dígitos procuram o código de
 * identificação na unidade (com o aviso do dígito verificador), depois o
 * código patrimonial ou o número de série exatos. Achou → o histórico.
 *
 * O texto vai na URL (?codigo=), como o `code` do PHP: o endereço antigo
 * impresso nas etiquetas (page=equipment&action=lookup&code=...) chega aqui
 * pelo tradutor (MA101) e abre o histórico direto.
 */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Manutencao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { useTituloDaTela } from '../../titulo';
import { CHAVE, SemPermissao, useManutencao } from './comum';

/**
 * O formato visual enquanto se digita (até 12 dígitos em blocos de 4, como o
 * script do PHP) — só quando o texto é feito de dígitos e espaços (web1-05):
 * o script do PHP tirava as letras de qualquer texto com até 12 dígitos, e o
 * código patrimonial ou o número de série com letras ("PAT-0042") virava
 * "0042" e não era achado. O endereço do QR colado também fica como veio.
 */
export function emBlocos(valor: string): string {
  if (!/^[\d\s]*$/.test(valor)) return valor;
  const d = valor.replace(/\D+/g, '');
  if (d.length === 0 || d.length > 12) return valor;
  return d.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function BuscaPorCodigo() {
  const { pode } = useManutencao();
  useTituloDaTela('Buscar por código');
  const [params] = useSearchParams();
  const codigo = params.get('codigo') ?? '';
  const navegar = useNavigate();
  const campo = useRef<HTMLInputElement>(null);
  const [texto, setTexto] = useState(codigo);

  const busca = useQuery({
    queryKey: [...CHAVE.equipamentos, 'buscar', codigo],
    queryFn: () =>
      api.get(
        `/manutencao/equipamentos/buscar?${new URLSearchParams({ codigo }).toString()}`,
        Manutencao.BuscaPorCodigoResposta,
      ),
    enabled: pode('equipment.view') && codigo.trim() !== '',
    staleTime: 0,
    gcTime: 0,
  });

  // Outra busca (voltar, colar outro endereço): o campo mostra o texto dela.
  useEffect(() => setTexto(codigo), [codigo]);
  useEffect(() => {
    campo.current?.focus();
    campo.current?.select();
  }, [codigo]);
  const achado = busca.data?.id;
  useEffect(() => {
    if (achado) void navegar(`/manutencao/equipamentos/${achado}`, { replace: true });
  }, [achado, navegar]);

  if (!pode('equipment.view')) return <SemPermissao />;

  function buscar(e: FormEvent) {
    e.preventDefault();
    void navegar(`/manutencao/equipamentos/buscar?${new URLSearchParams({ codigo: texto }).toString()}`);
  }

  const aviso =
    busca.data?.aviso ??
    (busca.isError
      ? busca.error instanceof ErroDaApi
        ? busca.error.message
        : 'Não foi possível buscar.'
      : null);

  return (
    <>
      <div className="page-header">
        <h1>
          <i className="bi bi-upc-scan me-2" aria-hidden="true" />
          Buscar equipamento por código
        </h1>
        <Link to="/manutencao/equipamentos" className="btn btn-outline-secondary btn-sm">
          <i className="bi bi-list-ul me-1" aria-hidden="true" /> Lista de equipamentos
        </Link>
      </div>

      <div className="row justify-content-center">
        <div className="col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-body p-4">
              {aviso && (
                <div className="alert alert-warning" role="alert">
                  <i className="bi bi-exclamation-triangle me-1" aria-hidden="true" /> {aviso}
                </div>
              )}
              {busca.isFetching && (
                <div className="text-muted small mb-2" role="status">
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                  Buscando…
                </div>
              )}
              <form className="man-lookup-form" onSubmit={buscar} role="search">
                <label className="form-label fw-semibold" htmlFor="lookupCode">
                  Código de identificação (12 dígitos)
                </label>
                <div className="input-group input-group-lg">
                  <span className="input-group-text" aria-hidden="true">
                    <i className="bi bi-upc" />
                  </span>
                  <input
                    ref={campo}
                    type="text"
                    id="lookupCode"
                    name="codigo"
                    className="form-control font-monospace"
                    value={texto}
                    onChange={(e) => setTexto(emBlocos(e.target.value))}
                    placeholder="0000 0000 0000"
                    inputMode="numeric"
                    autoComplete="off"
                    aria-describedby="lookupAjuda"
                  />
                  <button className="btn btn-primary" type="submit">
                    <i className="bi bi-search me-1" aria-hidden="true" /> Buscar
                  </button>
                </div>
                <div className="form-text mt-2" id="lookupAjuda">
                  Aponte o leitor de código de barras ou QR para a etiqueta (o leitor digita o código e
                  confirma automaticamente), ou digite os 12 dígitos com ou sem espaços. Também aceita o
                  código patrimonial ou o número de série exatos.
                </div>
              </form>
            </div>
          </div>
          <div className="text-center text-muted small mt-3">
            <i className="bi bi-phone me-1" aria-hidden="true" /> Pelo celular, basta escanear o QR code da
            etiqueta — a página de histórico abre diretamente.
          </div>
        </div>
      </div>
    </>
  );
}
