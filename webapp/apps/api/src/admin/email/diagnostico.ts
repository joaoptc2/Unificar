/**
 * Administração > E-mail > Diagnóstico (docs/porte-administracao.md
 * AD79–AD83; XA21): "Este servidor" com os itens do Node, a fila e a rotina
 * automática pelo registro da tarefa fila-email, e, só sob clique, o DNS do
 * domínio do remetente (SPF, DMARC, DKIM, MX; 4 s por consulta) e as portas
 * de saída (4 s cada, só no servidor configurado, depois da trava de rede).
 * Textos do N/MailDiagnostics.php; os que falavam de mail() ou do
 * config.php dizem webapp.env e servidor SMTP.
 */
import { Resolver } from 'node:dns/promises';
import { isIP, connect as conectarTcp } from 'node:net';
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Administracao, Nucleo } from '@unificar/shared';
import type { Config } from '../../config';
import { agoraSaoPaulo } from '../../nucleo/datas';
import { configDoEmail } from '../../nucleo/email/config';
import { estatisticaDaFila } from '../../nucleo/email/fila';
import { conferidorDeDestino, DestinoRecusado } from '../../nucleo/email/redeSegura';
import { chaveDeExemplo } from '../../nucleo/email/segredo';
import { lerConfiguracao } from '../../nucleo/settings';
import { horasEntre } from '../backup';

const A = Administracao;
type Item = Administracao.ItemVerificacao;
const item = (nivel: Item['nivel'], titulo: string, detalhe: string): Item => ({ nivel, titulo, detalhe });

/** MailDiagnostics::domain: o que vem depois do último "@", em minúsculas. */
export function dominioDoEmail(email: string): string {
  const i = email.lastIndexOf('@');
  return i < 0 ? '' : email.slice(i + 1).toLowerCase();
}

/** MailDiagnostics::baseDomain (N/MailDiagnostics.php:289-302): reconhece com|org|net|gov|edu.br. */
export function dominioBase(host: string): string {
  const partes = host.trim().toLowerCase().split('.');
  if (partes.length <= 2) return partes.join('.');
  const cauda = partes.slice(-3);
  if (['com', 'org', 'net', 'gov', 'edu'].includes(cauda[1] ?? '') && cauda[2] === 'br')
    return cauda.join('.');
  return partes.slice(-2).join('.');
}

/** MailDiagnostics::humanAge. */
export function idadeHumana(segundos: number): string {
  if (segundos < 3600) return `há ${Math.max(1, Math.round(segundos / 60))} min`;
  if (segundos < 86400) return `há ${Math.round(segundos / 3600)} h`;
  return `há ${Math.round(segundos / 86400)} dia(s)`;
}

/** "Este servidor" (AD80) com os itens do Node (XA21). */
export async function itensDoServidor(db: Db, config: Config): Promise<Item[]> {
  const efetiva = await configDoEmail(db, config);
  const c = efetiva.campos;
  const itens: Item[] = [
    item('info', 'Node', `${process.version} (o envio é feito pelo próprio sistema, sem mail()).`),
  ];
  const from = efetiva.remetente;
  const host = c.host;
  const dFrom = dominioDoEmail(from);
  const porIp = host !== '' && isIP(host.replace(/^\[(.*)\]$/, '$1')) !== 0;
  const dHost = host !== '' && !porIp ? dominioBase(host) : '';
  if (from === '' || dFrom === '') {
    itens.push(item('erro', 'Endereço do remetente', 'Não configurado.'));
  } else if (dHost !== '' && !`.${dFrom}`.endsWith(`.${dHost}`) && dFrom !== dHost) {
    itens.push(
      item(
        'aviso',
        'Remetente e servidor em domínios diferentes',
        `O "De" usa ${dFrom} e o servidor de saída é ${dHost}. Muitos provedores recusam ` +
          'isso (ou marcam como spam). O ideal é que o remetente pertença ao domínio da conta SMTP.',
      ),
    );
  } else if (porIp) {
    itens.push(
      item(
        'info',
        'Servidor informado por IP',
        `A conferência de alinhamento de domínio não se aplica a ${host}.`,
      ),
    );
  } else {
    itens.push(
      item('ok', 'Remetente alinhado ao servidor', `${from} ↔ ${dHost || 'servidor não informado'}`),
    );
  }
  if (from.toLowerCase().includes('@localhost') || from.toLowerCase().includes('exemplo.com')) {
    itens.push(
      item(
        'erro',
        'Remetente de exemplo',
        `O endereço "${from}" é o valor de exemplo. Nenhum provedor sério aceita.`,
      ),
    );
  }
  if (c.encryption === '' && c.user !== '') {
    itens.push(
      item(
        'aviso',
        'Autenticação sem criptografia',
        'Usuário e senha trafegam em texto claro. Só use assim em rede interna.',
      ),
    );
  }
  const senhaGuardada = efetiva.senha !== '' || efetiva.senhaIlegivel;
  if (senhaGuardada && chaveDeExemplo(config.APP_KEY)) {
    itens.push(
      item(
        'aviso',
        'Chave do aplicativo padrão',
        'A senha do e-mail é guardada cifrada com o APP_KEY, que ainda é o valor de exemplo no webapp.env. Troque-o para a proteção valer.',
      ),
    );
  }
  if (efetiva.senhaIlegivel) {
    itens.push(
      item(
        'erro',
        'Senha ilegível',
        'A senha guardada não abre com o APP_KEY deste servidor: use o valor exato da app.key do PHP ou digite a senha de novo.',
      ),
    );
  }
  if (host !== '' && config.NODE_ENV === 'production') {
    itens.push(
      item(
        'info',
        'Saída de rede',
        'A conexão com o servidor passa pela trava contra endereço interno (EMAIL_REDES_PERMITIDAS).',
      ),
    );
  }
  return itens;
}

/** "Fila e rotina automática" (AD81), com a rotina pelo registro da tarefa fila-email (XA21). */
export async function itensDaFila(db: Db, agora = new Date()): Promise<Item[]> {
  const e = await estatisticaDaFila(db);
  const itens: Item[] = [
    item(
      e.pendentes > 0 ? 'aviso' : 'ok',
      'Fila',
      `${e.pendentes} pendente(s), ${e.retidos} retida(s) por configuração, ${e.falhas} falha(s), ${e.enviados} enviada(s).` +
        // XN31 (porte-nucleo.md §21.5, item 4): as que esperam a próxima tentativa.
        (e.esperando > 0 ? ` ${e.esperando} esperando a próxima tentativa.` : ''),
    ),
  ];
  const bruto = await lerConfiguracao(db, Nucleo.chaveExecucao('fila-email'));
  const r = bruto ? Nucleo.RegistroExecucao.safeParse(JSON.parse(bruto)) : null;
  if (!r || !r.success) {
    itens.push(
      item(
        'aviso',
        'Rotina automática (fila-email)',
        'Nunca registrada. Sem o timer da tarefa fila-email, tudo o que for enfileirado (comunicados, pesquisas, avisos) fica parado para sempre.',
      ),
    );
  } else {
    const segundos = horasEntre(r.data.fim, agoraSaoPaulo(agora)) * 3600;
    const quando = r.data.fim.replace(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2}).*$/, '$3/$2/$1 $4');
    itens.push(
      item(
        segundos > 7200 ? 'aviso' : 'ok',
        'Rotina automática (fila-email)',
        `Última execução em ${quando} (${idadeHumana(segundos)}).`,
      ),
    );
  }
  const [v] = (
    (await db.execute(
      sql`SELECT COUNT(*) AS n FROM mail_queue WHERE status = 'pending' AND created_at < (NOW() - INTERVAL 1 DAY)`,
    )) as unknown as [{ n: number }[]]
  )[0];
  const velhas = Number(v?.n ?? 0);
  if (velhas > 0) {
    itens.push(
      item(
        'erro',
        'Mensagens paradas há mais de um dia',
        `${velhas} mensagem(ns) pendente(s) com mais de 24 horas.`,
      ),
    );
  }
  return itens;
}

export async function diagnostico(db: Db, config: Config): Promise<Administracao.Diagnostico> {
  return {
    servidor: await itensDoServidor(db, config),
    fila: await itensDaFila(db),
    limites: [...A.LIMITES_DO_TESTE],
  };
}

function resolvedor(): Resolver {
  return new Resolver({ timeout: A.TEMPO_DNS_S * 1000, tries: 1 });
}

async function txt(r: Resolver, nome: string): Promise<string[]> {
  try {
    return (await r.resolveTxt(nome)).map((partes) => partes.join(''));
  } catch {
    return [];
  }
}

/** DNS do domínio do remetente (AD82), com tempo limite por consulta (XA21). */
export async function verificarDns(db: Db, config: Config): Promise<Item[]> {
  const efetiva = await configDoEmail(db, config);
  const dominio = dominioDoEmail(efetiva.remetente);
  if (dominio === '')
    return [item('erro', 'Domínio do remetente', 'Configure o endereço "De" antes de verificar o DNS.')];
  const r = resolvedor();
  const itens: Item[] = [item('info', 'Domínio verificado', dominio)];
  const spf = (await txt(r, dominio)).filter((t) => t.toLowerCase().startsWith('v=spf1'));
  if (spf.length === 0) {
    itens.push(
      item(
        'aviso',
        'SPF ausente',
        `Sem registro SPF em ${dominio}. Provedores tratam o e-mail com desconfiança. Peça ao responsável pelo domínio para publicar um SPF que inclua o servidor de saída do hospital.`,
      ),
    );
  } else if (spf.length > 1) {
    itens.push(
      item(
        'erro',
        'Mais de um SPF',
        `Há ${spf.length} registros v=spf1. A regra permite apenas um — com dois, a verificação falha e o e-mail é recusado.`,
      ),
    );
  } else {
    itens.push(item('ok', 'SPF encontrado', spf[0]!));
  }
  const dmarc = (await txt(r, `_dmarc.${dominio}`)).filter((t) => t.toLowerCase().startsWith('v=dmarc1'));
  itens.push(
    dmarc.length === 0
      ? item(
          'aviso',
          'DMARC ausente',
          `Sem política DMARC em _dmarc.${dominio}. Não impede o envio, mas reduz a confiança e deixa o domínio do hospital aberto para falsificação.`,
        )
      : item('ok', 'DMARC encontrado', dmarc[0]!),
  );
  const seletor = config.MAIL_DKIM_SELECTOR;
  if (seletor === '') {
    itens.push(
      item(
        'info',
        'DKIM',
        'Não verificável daqui: depende do seletor usado pelo provedor. Informe-o no webapp.env (MAIL_DKIM_SELECTOR) para checar.',
      ),
    );
  } else {
    const dk = await txt(r, `${seletor}._domainkey.${dominio}`);
    itens.push(
      dk.length === 0
        ? item('aviso', 'DKIM não encontrado', `Nada em ${seletor}._domainkey.${dominio}.`)
        : item('ok', 'DKIM encontrado', `${dk[0]!.slice(0, 120)}…`),
    );
  }
  let mx: { exchange: string; priority: number }[];
  try {
    mx = await r.resolveMx(dominio);
  } catch {
    mx = [];
  }
  itens.push(
    mx.length === 0
      ? item('aviso', 'Sem MX', `${dominio} não recebe e-mail.`)
      : item(
          'ok',
          'MX',
          mx
            .slice(0, 3)
            .map((m) => `${m.exchange} (${m.priority})`)
            .join(', '),
        ),
  );
  return itens;
}

/** As portas de saída (AD83): só o servidor configurado, no IP conferido pela trava. */
export async function verificarPortas(db: Db, config: Config): Promise<Item[]> {
  const efetiva = await configDoEmail(db, config);
  const host = efetiva.campos.host.replace(/^\[(.*)\]$/, '$1');
  if (host === '') return [item('info', 'Portas', 'Informe o servidor SMTP para testar as portas.')];
  let alvo = host;
  const conferir = conferidorDeDestino(config);
  try {
    if (conferir) alvo = await conferir(host);
    else if (isIP(host) === 0)
      alvo = (await new Resolver({ timeout: A.TEMPO_DNS_S * 1000, tries: 1 }).resolve4(host))[0] ?? host;
  } catch (e) {
    if (e instanceof DestinoRecusado && e.motivo === 'interno')
      return [item('erro', 'Servidor recusado', e.message)];
    return [
      item(
        'erro',
        'Nome do servidor não resolvido',
        `Não foi possível descobrir o endereço de "${host}". Confira o nome antes de testar as portas.`,
      ),
    ];
  }
  const itens: Item[] = [];
  for (const porta of A.PORTAS_DIAGNOSTICO) {
    const t0 = performance.now();
    const erro = await new Promise<string | null>((ok) => {
      const s = conectarTcp({ host: alvo, port: porta });
      const tempo = setTimeout(() => {
        s.destroy();
        ok('Connection timed out');
      }, A.TEMPO_PORTA_S * 1000);
      s.once('connect', () => {
        clearTimeout(tempo);
        s.destroy();
        ok(null);
      });
      s.once('error', (e: NodeJS.ErrnoException) => {
        clearTimeout(tempo);
        ok(e.code === 'ECONNREFUSED' ? 'Connection refused' : (e.message ?? 'sem resposta'));
      });
    });
    const ms = Math.round(performance.now() - t0);
    itens.push(
      erro === null
        ? item('ok', `Porta ${porta} aberta`, `Conexão aceita em ${ms} ms.`)
        : item('aviso', `Porta ${porta} bloqueada`, `${erro || 'sem resposta'} (${ms} ms).`),
    );
  }
  itens.push(
    item(
      'info',
      'Como ler',
      'Provedores costumam liberar 587 e 465 e bloquear a 25. Se todas estiverem bloqueadas, o SMTP externo não é possível daqui — peça a liberação da saída no servidor ou use o relay interno do hospital.',
    ),
  );
  return itens;
}
