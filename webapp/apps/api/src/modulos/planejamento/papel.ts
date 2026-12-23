/**
 * O plano no papel timbrado — porte de plans.php?action=print
 * (docs/porte-planejamento.md, PL64–PL68): o conteúdo (quadro do plano e a
 * tabela 5W2H) montado aqui com os mesmos textos e estilos do PHP, os
 * metadados, a capa (a do layout ou a padrão) e o CSS extra, pelo motor do
 * papel do núcleo (renderizarPapel, CSP com nonce) e o PDF pelo motor do PDF.
 *
 * Como nos Documentos (X12), a barra (PL68) e a impressão automática ficam
 * na tela: a página do papel vai sem elas.
 *
 * O conteúdo é gerado aqui, com tudo escapado (core_e) — não passa pelo
 * sanitizador. O modelo de capa do layout passa (D5 do piloto): o PHP o usava
 * cru quando o plano pede capa (defeito registrado no porte).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { Db } from '@unificar/db';
import { escaparHtml, scriptPromover, type OpcoesPapel } from '@unificar/documentos';
import { deJs, intPhp, numeroBr, trimPhp, vazio } from '@unificar/diagramas';
import { ParamId, Planejamento as P } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import {
  layoutComPartesDoBanco,
  liberarNaEntrega,
  liberarNoFim,
  type Liberar,
} from '../../nucleo/documentos/carga';
import { bytesDasPartes, layoutLeveOuPadrao, type LayoutLeve } from '../../nucleo/documentos/layouts';
import { ambienteDoPapel, enviarPapel, hojeBr, novoNonce } from '../../nucleo/documentos/pagina';
import { ErroPdf } from '../../nucleo/documentos/pdf/erros';
import {
  imagensCertasNoPapel,
  montarPapelDoPdf,
  tamanhosDasImagens,
} from '../../nucleo/documentos/pdf/papelDoPdf';
import { papelDaTela, reservarCarga } from '../intranet/papel';
import { M, Recusa, responderRecusa } from './comum';
import { acharPlano, emPreOrdem, itensDoPlano, type PlanoLinha } from './planos';

const e = (v: string | number | null | undefined): string => escaparHtml(String(v ?? ''));

/** `$v ?: $alt` do PHP ('' e '0' são falsos). */
const ou = (v: string | null | undefined, alt: string): string => (vazio(v ?? '') ? alt : (v as string));

/** nl2br(): "<br />" antes de cada quebra (\r\n, \n\r, \n, \r), a quebra fica. */
const nl2br = (s: string): string => s.replace(/(\r\n|\n\r|\n|\r)/g, '<br />$1');

/** plan_date_br: AAAA-MM-DD → dd/mm/aaaa ('' sem data). */
function dataBr(d: string | null | undefined): string {
  if (!d || d === '0000-00-00') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** trim(a . ' a ' . b, ' a') do PHP: tira espaços e as letras "a" das pontas. */
const periodo = (ini: string | null, fim: string | null): string =>
  trimPhp(`${dataBr(ini)} a ${dataBr(fim)}`, ' a');

/** O HTML do conteúdo, com os espaços do template do PHP (plans.php:155-194). */
export function conteudoDoPlano(plano: PlanoLinha, itens: Awaited<ReturnType<typeof itensDoPlano>>): string {
  const tipoPlano = P.ROTULOS_TIPO_PLANO[plano.kind] ?? plano.kind;
  const statusPlano = P.ROTULOS_STATUS_PLANO[plano.status] ?? plano.status;
  let h =
    `    <h1 style="margin:0 0 4px;font-size:1.6em">${e(plano.title)}</h1>\n` +
    `    <p style="margin:0 0 10px;color:#555">${e(tipoPlano)} · ${e(statusPlano)}</p>\n` +
    `    <table style="width:100%;border-collapse:collapse;margin-bottom:12px;font-size:.95em">\n` +
    `        <tr><th style="width:22%;text-align:left;background:#f1f3f5">Responsável geral</th><td>${e(ou(plano.ownerName, '—'))}</td>\n` +
    `            <th style="width:22%;text-align:left;background:#f1f3f5">Setor / área</th><td>${e(ou(plano.sector, '—'))}</td></tr>\n` +
    `        <tr><th style="text-align:left;background:#f1f3f5">Período</th><td>${e(ou(periodo(plano.startDate, plano.endDate), '—'))}</td>\n` +
    `            <th style="text-align:left;background:#f1f3f5">Progresso</th><td>${plano.progress}%</td></tr>\n` +
    '        ';
  if (!vazio(plano.description ?? '')) {
    h +=
      `        <tr><th style="text-align:left;background:#f1f3f5">Descrição</th><td colspan="3">${nl2br(e(plano.description))}</td></tr>\n` +
      '        ';
  }
  h +=
    '    </table>\n' +
    '    <h2 style="font-size:1.15em;margin:14px 0 6px">Plano de ação (5W2H)</h2>\n' +
    '    <table style="width:100%;border-collapse:collapse;font-size:.82em">\n' +
    '        <thead><tr style="background:#e9ecef">\n' +
    '            <th>O quê (What)</th><th>Por quê (Why)</th><th>Onde (Where)</th><th>Quando (When)</th><th>Quem (Who)</th><th>Como (How)</th><th>Quanto (How much)</th><th>Status</th>\n' +
    '        </tr></thead>\n' +
    '        <tbody>\n' +
    '        ';
  const ordenados = emPreOrdem(itens);
  if (ordenados.length === 0) {
    h += '<tr><td colspan="8" style="text-align:center;color:#777">Nenhum item cadastrado.</td></tr>';
  }
  h += '        ';
  for (const it of ordenados) {
    const container = it.kind === 'objective' || it.kind === 'goal';
    const resp = it.responsibleId ? (it.nomeUsuario ?? '') : (it.responsibleName ?? '');
    const quando = trimPhp(`${dataBr(it.startDate)} – ${dataBr(it.dueDate)}`, ' –');
    const custo = it.cost !== null ? `R$ ${numeroBr(Number(it.cost))}` : '';
    const prioridade = (P.ROTULOS_PRIORIDADE_ITEM as Record<string, string>)[it.priority] ?? '';
    h +=
      `            <tr style="${container ? 'background:#f8f9fa;font-weight:600' : ''}">\n` +
      `                <td style="padding-left:${6 + it.profundidade * 14}px">\n` +
      `                    <span style="font-size:.85em;color:#666">${e(P.ROTULOS_TIPO_ITEM[it.kind])}:</span> ${e(it.title)}\n` +
      '                    ' +
      (vazio(it.indicator ?? '')
        ? ''
        : `<div style="font-weight:400;font-size:.9em;color:#555">Indicador: ${e(it.indicator)}</div>`) +
      '                </td>\n' +
      `                <td>${nl2br(e(it.description ?? ''))}</td>\n` +
      `                <td>${e(it.whereText ?? '')}</td>\n` +
      `                <td style="white-space:nowrap">${e(quando)}</td>\n` +
      `                <td>${e(resp)}</td>\n` +
      `                <td>${nl2br(e(it.howText ?? ''))}</td>\n` +
      `                <td style="white-space:nowrap;text-align:right">${custo}</td>\n` +
      `                <td style="white-space:nowrap">${e(P.ROTULOS_STATUS_ITEM[it.status] ?? it.status)} (${it.progress}%)<br><small>${e(prioridade)}</small></td>\n` +
      '            </tr>\n' +
      '        ';
  }
  h += '        </tbody>\n    </table>\n    ';
  return h;
}

/** A capa padrão do plano (plans.php:207-213), quando o layout não tem modelo de capa. */
export function capaPadrao(plano: PlanoLinha, subtitulo: string, hoje: string): string {
  return (
    '<div style="text-align:center;margin-top:35%">' +
    `<div style="font-size:.9em;color:#666;letter-spacing:.2em;text-transform:uppercase">${e(subtitulo)}</div>` +
    `<h1 style="font-size:2.2em;margin:.4em 0">${e(plano.title)}</h1>` +
    (vazio(plano.sector ?? '') ? '' : `<p style="font-size:1.1em">${e(plano.sector)}</p>`) +
    (vazio(plano.ownerName ?? '') ? '' : `<p>Responsável: ${e(plano.ownerName)}</p>`) +
    `<p style="color:#666">${e(ou(periodo(plano.startDate, plano.endDate), hoje))}</p></div>`
  );
}

interface PapelDoPlano {
  plano: PlanoLinha;
  layout: LayoutLeve;
  capa: boolean;
  conteudo: string;
}

/** plans.php:138-153: plano (404), layout pelo (int) ?layout ou o padrão (500 sem nenhum), itens. */
async function resolverPapel(db: Db, id: number, consulta: P.ConsultaPapelPlano): Promise<PapelDoPlano> {
  const plano = await acharPlano(db, id);
  if (!plano) throw new Recusa(404, 'nao_encontrado', M.planoNaoEncontrado);
  const layout = await layoutLeveOuPadrao(db, intPhp(deJs(consulta.layout ?? '')));
  if (!layout) throw new Recusa(500, 'sem_layout', M.semLayout);
  const itens = await itensDoPlano(db, plano.id);
  return { plano, layout, capa: !vazio(deJs(consulta.capa ?? '')), conteudo: conteudoDoPlano(plano, itens) };
}

/** As opções do motor (PL66, PL67), com as partes do layout pelo cache. */
async function opcoesDoPapel(req: Parameters<typeof autenticado>[0], p: PapelDoPlano): Promise<OpcoesPapel> {
  const { db } = req.server.deps.banco;
  const layout = await layoutComPartesDoBanco(db, req.server.cargaDocumentos.cache, p.layout);
  const subtitulo = P.ROTULOS_TIPO_PLANO[p.plano.kind] ?? '';
  const hoje = hojeBr();
  let capa: OpcoesPapel['capa'] = null;
  if (p.capa) {
    // o modelo de capa do layout (trim não vazio), senão a capa padrão do plano
    capa =
      trimPhp(layout.partesSanitizadas.coverHtml) !== ''
        ? { layout, html: '' }
        : { layout: null, html: capaPadrao(p.plano, subtitulo, hoje) };
  }
  return {
    titulo: p.plano.title,
    layout,
    conteudoHtml: p.conteudo,
    meta: {
      title: p.plano.title,
      author: ou(p.plano.ownerName, p.plano.creatorName ?? ''),
      date: hoje,
      version: 1,
      sector: p.plano.sector ?? '',
      subtitle: subtitulo,
    },
    capa,
    cssExtra: '.doc-content th, .doc-content td { vertical-align: top; }',
  };
}

/** Content-Disposition do PDF: o nome em ASCII e o UTF-8 (RFC 5987). */
function disposicaoDoPdf(titulo: string): string {
  const base = titulo.trim() || 'plano';
  const ascii =
    base
      .normalize('NFKD')
      .replace(/[^\x20-\x7e]/g, '')
      .replace(/["\\]/g, '')
      .trim() || 'plano';
  return `attachment; filename="${ascii}.pdf"; filename*=UTF-8''${encodeURIComponent(base)}.pdf`;
}

export const rotasDoPapel: FastifyPluginAsyncZod = async (app) => {
  const { db } = app.deps.banco;
  const { config } = app.deps;

  app.get(
    '/planos/:id/papel',
    {
      config: { perm: 'planejamento:plans.export', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, querystring: P.ConsultaPapelPlano },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      try {
        const p = await resolverPapel(db, req.params.id, req.query);
        const chave = `pessoa:${ctx.usuario.id}`;
        const previsto = Buffer.byteLength(p.conteudo) + bytesDasPartes(p.layout);
        const reservado = await reservarCarga(req, reply, chave, previsto);
        const opcoes = await opcoesDoPapel(req, p);
        const nonce = novoNonce();
        const amb = await ambienteDoPapel(app.deps, ctx.sessao.hospitalId, { nonce });
        return enviarPapel(
          reply,
          config,
          await papelDaTela(req, reply, chave, opcoes, amb, reservado),
          nonce,
        );
      } catch (e) {
        return responderRecusa(reply, e);
      }
    },
  );

  app.get(
    '/planos/:id/pdf',
    {
      config: { perm: 'planejamento:plans.export', permPagina: 'planejamento:plans.view' },
      schema: { params: ParamId, querystring: P.ConsultaPapelPlano },
    },
    async (req, reply) => {
      const ctx = autenticado(req);
      const carga = app.cargaDocumentos;
      const daPessoa = carga.pdfPorPessoa.tentar(`pessoa:${ctx.usuario.id}`);
      const geracaoFeita = daPessoa ? liberarNoFim(reply.raw, daPessoa) : null;
      let soltarMontagem: Liberar = () => undefined;
      try {
        if (!daPessoa) throw new ErroPdf('ocupado');
        if (app.motorPdf.lotado()) throw new ErroPdf('ocupado');
        if (carga.pdfEntrega.lotado()) throw new ErroPdf('ocupado');
        let titulo = '';
        let plano = 0;
        const r = await app.motorPdf.gerar(
          async () => {
            const p = await resolverPapel(db, req.params.id, req.query);
            titulo = p.plano.title;
            plano = p.plano.id;
            const tamanhos = await tamanhosDasImagens(config, [p.layout]);
            const previsto =
              Buffer.byteLength(p.conteudo) +
              bytesDasPartes(p.layout) +
              imagensCertasNoPapel(p.layout, null, p.capa, tamanhos);
            const reserva = carga.reservarMontagemDePdf(previsto);
            if (reserva === 'grande' || reserva === 'ocupado') throw new ErroPdf(reserva);
            soltarMontagem = reserva;
            const opcoes = await opcoesDoPapel(req, p);
            const papel = await montarPapelDoPdf({
              deps: app.deps,
              carga,
              hospitalId: ctx.sessao.hospitalId,
              opcoes,
              tamanhos,
              reservado: previsto,
              aoReservar: (extra) => {
                const antes = soltarMontagem;
                soltarMontagem = () => {
                  antes();
                  extra();
                };
              },
            });
            return {
              html: papel.html,
              promover: scriptPromover(papel.geometria),
              titulo: p.plano.title,
              criador: papel.org,
              pagina: { larguraMm: papel.geometria.w, alturaMm: papel.geometria.h },
            };
          },
          { chave: `pessoa:${ctx.usuario.id}` },
        );
        soltarMontagem();
        liberarNaEntrega(reply.raw, carga.pdfEntrega.somar(r.pdf.byteLength));
        // Log de operação: só ids e números (o título pode ter dado pessoal).
        req.log.info({ plano, paginas: r.paginas, bytes: r.pdf.length, ms: r.ms }, 'pdf gerado');
        return reply
          .type('application/pdf')
          .header('content-disposition', disposicaoDoPdf(titulo))
          .send(Buffer.from(r.pdf.buffer, r.pdf.byteOffset, r.pdf.byteLength));
      } catch (e) {
        if (e instanceof ErroPdf) {
          if (e.motivo === 'ocupado') reply.header('retry-after', '5');
          return reply.code(e.status).send({ erro: `pdf_${e.motivo}`, mensagem: e.message });
        }
        return responderRecusa(reply, e);
      } finally {
        soltarMontagem();
        geracaoFeita?.();
      }
    },
  );
};
