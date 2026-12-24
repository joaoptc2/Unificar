/**
 * Página inicial — o portal do PHP (core_auth_render_portal, auth.php:476-575;
 * docs/porte-aparencia.md AP26–AP31) com as opções de Administração ›
 * Aparência › Página inicial: saudação (com {nome}/{primeiro_nome}, já
 * resolvida pelo servidor), linha de apoio, mural (HTML do administrador,
 * filtrado ao gravar e de novo ao ler — XA13), os três formatos (cartões,
 * lista, mosaico), as colunas, ícones e descrição, e o cartão do Moodle.
 * Só os módulos que existem no app (docs/migracao-total.md, §6, item 2).
 */
import type { ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router';
import { Aparencia } from '@unificar/shared';
import type { ContextoShell } from '../componentes/Shell';

const M = Aparencia.MENSAGENS_APARENCIA;

interface Item {
  chave: string;
  nome: string;
  icone: string;
  descricao: string;
  /** Rota do app (módulo) ou endereço externo (o Moodle, em outra aba). */
  destino: { rota: string } | { url: string };
}

/** Um item do portal nos três formatos (o $cartao de auth.php:505-535). */
function Cartao({
  item,
  formato,
  comIcone,
  comDescricao,
}: {
  item: Item;
  formato: Aparencia.InicioDaMarca['formato'];
  comIcone: boolean;
  comDescricao: boolean;
}) {
  const externo = 'url' in item.destino;
  const icone = comIcone ? (
    <div className="module-icon">
      <i className={`bi ${item.icone}`} aria-hidden="true" />
    </div>
  ) : null;
  const fora = externo ? (
    <>
      {' '}
      <i className="bi bi-box-arrow-up-right small" aria-hidden="true" />
      <span className="visually-hidden">(abre em outra aba)</span>
    </>
  ) : null;
  const descricao = comDescricao && item.descricao !== '' ? item.descricao : '';

  let classe: string;
  let corpo: ReactNode;
  if (formato === 'mosaico') {
    classe = 'card portal-module-card portal-home-mosaico h-100';
    corpo = (
      <div className="card-body text-center d-flex flex-column gap-2 align-items-center justify-content-center">
        {icone}
        <div className="fw-semibold text-body small">
          {item.nome}
          {fora}
        </div>
      </div>
    );
  } else if (formato === 'lista') {
    classe = 'card portal-module-card portal-home-lista';
    corpo = (
      <div className="card-body d-flex align-items-center gap-3 py-2">
        {icone}
        <div className="flex-grow-1 min-w-0">
          <div className="fw-semibold text-body">
            {item.nome}
            {fora}
          </div>
          {descricao !== '' && <div className="small text-muted text-truncate">{descricao}</div>}
        </div>
        <i className="bi bi-chevron-right text-muted small" aria-hidden="true" />
      </div>
    );
  } else {
    classe = 'card portal-module-card h-100';
    corpo = (
      <div className="card-body d-flex flex-column gap-3">
        {icone}
        <div>
          <div className="fw-semibold text-body">
            {item.nome}
            {fora}
          </div>
          {descricao !== '' && <div className="small text-muted">{descricao}</div>}
        </div>
      </div>
    );
  }
  if ('url' in item.destino) {
    return (
      <a className={classe} href={item.destino.url} target="_blank" rel="noopener noreferrer">
        {corpo}
      </a>
    );
  }
  return (
    <Link className={classe} to={item.destino.rota}>
      {corpo}
    </Link>
  );
}

export function Inicio() {
  const { me } = useOutletContext<ContextoShell>();
  const inicio = me.inicio;
  // 12 / colunas fecha certo: as colunas só aceitam divisores de 12 (auth.php:495-497).
  const colunas = 12 / Math.max(1, Number(inicio.colunas));
  const classeDaColuna = inicio.formato === 'lista' ? 'col-12' : `col-12 col-sm-6 col-lg-${colunas}`;

  const itens: Item[] = me.modulos.map((m) => ({
    chave: m.slug,
    nome: m.nome,
    icone: m.icone,
    descricao: m.descricao ?? '',
    destino: { rota: `/${m.slug}` },
  }));
  if (me.moodle) {
    itens.push({
      chave: '__moodle',
      nome: me.moodle.rotulo,
      icone: 'bi-mortarboard',
      descricao: M.moodleDescricao,
      destino: { url: me.moodle.url },
    });
  }

  return (
    <>
      {inicio.saudacao ? (
        <div className="mb-4">
          <h1 className="h4 mb-1">{inicio.titulo}</h1>
          <p className="text-muted mb-0">{inicio.subtitulo}</p>
        </div>
      ) : (
        // Sem saudação, a página continua com um título para o leitor de tela (WCAG 2.4.6).
        <h1 className="visually-hidden">Início</h1>
      )}

      {inicio.mural !== '' && (
        <div
          className={`alert ${Aparencia.CLASSES_TOM[inicio.tom] ?? 'alert-info'} portal-home-mural`}
          // O mural é o HTML do administrador, filtrado pelo HtmlSanitizer ao
          // gravar e de novo pelo servidor ao ler (XA13): o mesmo do PHP.
          dangerouslySetInnerHTML={{ __html: inicio.mural }}
        />
      )}

      {me.modulos.length === 0 && <div className="alert alert-warning">{M.semModulos}</div>}

      <div className={`row g-3 portal-home portal-home-${inicio.formato}`}>
        {itens.map((item) => (
          <div className={classeDaColuna} key={item.chave}>
            <Cartao
              item={item}
              formato={inicio.formato}
              comIcone={inicio.icones}
              comDescricao={inicio.descricao}
            />
          </div>
        ))}
      </div>
    </>
  );
}
