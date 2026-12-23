/**
 * Ficha de permissões do usuário (docs/porte-administracao.md AD36–AD43;
 * C/admin.php:762-894): "Permissões — <nome>", o alerta do administrador
 * global, os grupos e a árvore com o efetivo sem o papel de administrador e
 * as herdadas de grupo marcadas.
 *
 * A gravação manda as marcadas e, por módulo, o que ESTA tela mostrou
 * marcado (perms_mostradas, AD38): o servidor aplica só o que mudou aqui
 * sobre o efetivo de agora (AD39), então duas abas abertas na mesma ficha
 * não se apagam. Depois de gravar, a ficha volta do servidor (o novo
 * "mostrado") com os avisos do PHP (AD42).
 */
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Administracao } from '@unificar/shared';
import { api, ErroDaApi } from '../../api';
import { avisar, VoltarComAviso } from '../../avisos';
import { Carregando, FalhaAoCarregar } from '../../componentes/Estados';
import { useTituloDaTela } from '../../titulo';
import { ArvoreDePermissoes, naOrdemDoCatalogo, type MarcadasPorModulo } from './ArvoreDePermissoes';
import { CHAVES_ADMIN, modulosDaArvore, OPCOES_DE_FORMULARIO, tipoDoAviso, useModulosAdmin } from './comum';

export function FichaPermissoes() {
  const { id } = useParams();
  useTituloDaTela('Permissões do usuário');
  const ficha = useQuery({
    queryKey: [...CHAVES_ADMIN.usuarios, 'ficha', id],
    queryFn: () => api.get(`/admin/usuarios/${id}/permissoes`, Administracao.FichaPermissoes),
    // O que a pessoa marcou não pode ser trocado por uma nova busca sozinha.
    ...OPCOES_DE_FORMULARIO,
  });
  const modulos = useModulosAdmin();
  if (ficha.isPending) return <Carregando />;
  if (ficha.isError) {
    if (ficha.error instanceof ErroDaApi && ficha.error.status === 404) {
      return <VoltarComAviso tipo="erro" texto={ficha.error.message} para="/admin/usuarios" />;
    }
    return <FalhaAoCarregar erro={ficha.error} />;
  }
  // Uma ficha nova do servidor (depois de gravar) recomeça o formulário.
  return (
    <Ficha key={ficha.dataUpdatedAt} dados={ficha.data} ordem={modulosDaArvore(modulos.data?.modulos)} />
  );
}

function Ficha({
  dados,
  ordem,
}: {
  dados: Administracao.FichaPermissoes;
  ordem: ReturnType<typeof modulosDaArvore>;
}) {
  const cliente = useQueryClient();
  // O que a ficha mostrou marcado, por módulo, na ordem do catálogo (AD38).
  const mostradas = useMemo(() => {
    const saida: Record<string, string[]> = {};
    for (const m of dados.modulos) saida[m.slug] = naOrdemDoCatalogo(m.slug, new Set(m.marcadas));
    return saida;
  }, [dados]);
  const herdadas = useMemo(() => {
    const saida: Record<string, Set<string>> = {};
    for (const m of dados.modulos) saida[m.slug] = new Set(m.herdadas);
    return saida;
  }, [dados]);
  const [marcadas, setMarcadas] = useState<MarcadasPorModulo>(() => {
    const saida: Record<string, Set<string>> = {};
    for (const [slug, chaves] of Object.entries(mostradas)) saida[slug] = new Set(chaves);
    return saida;
  });
  const [enviando, setEnviando] = useState(false);
  // A árvore na ordem da Administração > Módulos, só com os módulos da ficha.
  const naFicha = new Set(dados.modulos.map((m) => m.slug));
  const modulos = ordem.filter((m) => naFicha.has(m.slug));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    const corpo: Administracao.GravacaoFicha = { marcadas: {}, mostradas };
    for (const m of modulos)
      corpo.marcadas[m.slug] = naOrdemDoCatalogo(m.slug, marcadas[m.slug] ?? new Set());
    try {
      const r = await api.put(
        `/admin/usuarios/${dados.usuario.id}/permissoes`,
        Administracao.ResultadoFicha,
        corpo,
      );
      for (const a of r.avisos) avisar(tipoDoAviso(a.tipo), a.texto);
      window.scrollTo(0, 0);
      await cliente.invalidateQueries({ queryKey: CHAVES_ADMIN.usuarios });
    } catch (falha) {
      avisar('erro', falha instanceof ErroDaApi ? falha.message : 'Não foi possível gravar as permissões.');
      window.scrollTo(0, 0);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h1 className="h4 mb-0">
          <i className="bi bi-shield-check me-2" aria-hidden="true" />
          Permissões — {dados.usuario.nome}
        </h1>
        <Link className="btn btn-outline-secondary btn-sm" to="/admin/usuarios">
          Voltar
        </Link>
      </div>
      {dados.usuario.admin && (
        <div className="alert alert-info">
          <i className="bi bi-info-circle me-1" aria-hidden="true" />
          Este usuário é <strong>administrador global</strong> e possui todas as permissões automaticamente —
          a matriz abaixo não se aplica enquanto essa opção estiver ativa.
        </div>
      )}
      {dados.grupos.length > 0 && (
        <p className="small text-muted">
          Grupos do usuário:{' '}
          {dados.grupos.map((g) => (
            <span className="badge text-bg-light border me-1" key={g}>
              {g}
            </span>
          ))}
        </p>
      )}
      <form onSubmit={(e) => void salvar(e)}>
        <ArvoreDePermissoes
          modulos={modulos}
          marcadas={marcadas}
          herdadas={herdadas}
          mudar={(slug, chaves) => setMarcadas((atual) => ({ ...atual, [slug]: chaves }))}
        />
        <div className="d-flex gap-2">
          <button className="btn btn-primary" disabled={enviando}>
            <i className="bi bi-check-lg me-1" aria-hidden="true" />
            Salvar permissões
          </button>
          <Link className="btn btn-outline-secondary" to="/admin/usuarios">
            Cancelar
          </Link>
        </div>
      </form>
    </>
  );
}
