/**
 * Administração > Módulos (docs/porte-administracao.md AD48–AD50;
 * C/admin.php:1076-1158): a tabela com o nome e o ícone do hospital, a
 * ordem, "No topo" e "Ativo", e o selo "arquivos ausentes" para o slug no
 * banco sem módulo no catálogo. Abrir a tela só lê (XA14; o PHP gravava);
 * a linha que falta é criada ao salvar. Desativar um módulo vale na hora
 * (o /me é relido: topo e menus mudam).
 */
import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { CHAVES_ADMIN, OPCOES_DE_FORMULARIO } from './comum';

interface Linha {
  slug: string;
  rotulo: string;
  icone: string;
  ordem: string;
  noTopo: boolean;
  ativo: boolean;
}

export function Modulos() {
  useTituloDaTela('Módulos');
  // Chave própria (o prefixo é o da lista usada nas fichas e nos grupos, e
  // gravar invalida as duas): a cópia em cache das outras telas não serve de
  // ponto de partida para o formulário.
  const lista = useQuery({
    queryKey: [...CHAVES_ADMIN.modulos, 'formulario'],
    queryFn: () => api.get('/admin/modulos', Administracao.ListaModulosAdmin),
    ...OPCOES_DE_FORMULARIO,
  });
  if (lista.isPending) return <Carregando />;
  if (lista.isError) return <FalhaAoCarregar erro={lista.error} />;
  return <TabelaModulos key={lista.dataUpdatedAt} modulos={lista.data.modulos} />;
}

function TabelaModulos({ modulos }: { modulos: Administracao.LinhaModuloAdmin[] }) {
  const cliente = useQueryClient();
  const [linhas, setLinhas] = useState<Linha[]>(() =>
    modulos.map((m) => ({
      slug: m.slug,
      rotulo: m.rotulo ?? '',
      icone: m.iconeProprio ?? '',
      ordem: String(m.ordem),
      noTopo: m.noTopo,
      ativo: m.ativo,
    })),
  );
  const [enviando, setEnviando] = useState(false);
  const mudar = (i: number, campo: Partial<Linha>) =>
    setLinhas((atual) => atual.map((l, n) => (n === i ? { ...l, ...campo } : l)));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    try {
      const r = await api.put('/admin/modulos', Administracao.RespostaComAviso, { modulos: linhas });
      avisar('sucesso', r.mensagem);
      await Promise.all([
        cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.modulos }),
        cliente.invalidateQueries({ queryKey: ['me'] }),
      ]);
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível salvar os módulos.');
    } finally {
      setEnviando(false);
      window.scrollTo(0, 0);
    }
  }

  return (
    <>
      <h1 className="h4 mb-3">
        <i className="bi bi-grid me-2" aria-hidden="true" />
        Módulos
      </h1>
      <form onSubmit={(e) => void salvar(e)}>
        <div className="card">
          <div className="table-responsive">
            <table
              className="table mb-0 align-middle tabela-empilhada tabela-modulos"
              data-teste="tabela-modulos"
            >
              <thead>
                <tr>
                  <th scope="col">Módulo</th>
                  <th scope="col" className="col-nome">
                    Nome no sistema
                  </th>
                  <th scope="col" className="col-icone">
                    Ícone
                  </th>
                  <th scope="col" className="col-ordem">
                    Ordem
                  </th>
                  <th scope="col" className="text-center col-caixa">
                    No topo
                  </th>
                  <th scope="col" className="text-center col-caixa">
                    Ativo
                  </th>
                </tr>
              </thead>
              <tbody>
                {modulos.map((m, i) => {
                  const l = linhas[i]!;
                  const nome = m.rotulo ?? m.nome;
                  return (
                    <tr key={m.slug} data-slug={m.slug}>
                      <td>
                        <i className={`bi ${m.iconeProprio ?? m.icone} me-2`} aria-hidden="true" />
                        {nome}{' '}
                        {m.semCatalogo && (
                          <span className="badge text-bg-warning">
                            {Administracao.MENSAGENS_ADMINISTRACAO.arquivosAusentes}
                          </span>
                        )}
                        {!m.semCatalogo && m.descricao && (
                          <div className="small text-muted">{m.descricao}</div>
                        )}
                      </td>
                      <td data-rotulo="Nome no sistema">
                        <input
                          className="form-control form-control-sm"
                          aria-label={`Nome no sistema: ${m.nome}`}
                          maxLength={100}
                          placeholder={m.nome}
                          value={l.rotulo}
                          onChange={(e) => mudar(i, { rotulo: e.target.value })}
                        />
                      </td>
                      <td data-rotulo="Ícone">
                        <input
                          className="form-control form-control-sm"
                          aria-label={`Ícone: ${m.nome}`}
                          maxLength={60}
                          placeholder={m.icone || 'bi-app'}
                          value={l.icone}
                          onChange={(e) => mudar(i, { icone: e.target.value })}
                        />
                      </td>
                      <td data-rotulo="Ordem">
                        <input
                          type="number"
                          className="form-control form-control-sm"
                          aria-label={`Ordem: ${m.nome}`}
                          min={0}
                          max={9999}
                          value={l.ordem}
                          onChange={(e) => mudar(i, { ordem: e.target.value })}
                        />
                      </td>
                      <td className="text-center" data-rotulo="No topo">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          aria-label={`No topo: ${m.nome}`}
                          checked={l.noTopo}
                          onChange={(e) => mudar(i, { noTopo: e.target.checked })}
                        />
                      </td>
                      <td className="text-center" data-rotulo="Ativo">
                        <input
                          type="checkbox"
                          className="form-check-input"
                          aria-label={`Ativo: ${m.nome}`}
                          checked={l.ativo}
                          onChange={(e) => mudar(i, { ativo: e.target.checked })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <button className="btn btn-primary mt-3" disabled={enviando}>
          Salvar
        </button>
      </form>
    </>
  );
}
