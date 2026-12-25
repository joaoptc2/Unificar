/**
 * Busca do CEP pelo servidor do app (DR1, padrão a confirmar pelo dono): o
 * PHP chamava a ViaCEP direto do navegador (V/employees/form.php:332-380), o
 * que a CSP do app barra. Aqui a tela pede GET /api/rh/cep/:cep (rota
 * autenticada) e o servidor consulta RH_CEP_URL com:
 *  - só os 8 dígitos saindo (nada da pessoa, nenhum cabeçalho de sessão);
 *  - prazo (RH_CEP_TIMEOUT_MS) e teto por pessoa por minuto (RH_CEP_POR_MINUTO);
 *  - cache curto no Redis (rh:cep:<8 dígitos>, 1 hora);
 *  - nada do CEP no log.
 *
 * As alternativas registradas para o dono: liberar o host no connect-src da
 * CSP (o navegador fala direto, como no PHP) ou tirar a busca. Para trocar,
 * basta a tela deixar de chamar esta rota.
 */
import type { FastifyRequest } from 'fastify';
import { RH } from '@unificar/shared';
import { autenticado } from '../../contextos/autenticado';
import { PREFIXO_REDIS_RH } from './comum';

const M = RH.MENSAGENS_RH;
const SEGUNDOS_CACHE_CEP = 3600;

export interface EnderecoDoCep {
  cep: string;
  rua: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export type ResultadoCep =
  { ok: true; endereco: EnderecoDoCep } | { ok: false; status: number; mensagem: string };

function texto(v: unknown, max: number): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

export async function consultarCep(req: FastifyRequest, bruto: string): Promise<ResultadoCep> {
  const cep = bruto.replace(/\D+/g, '');
  if (cep.length !== 8) return { ok: false, status: 422, mensagem: M.cepInvalido };
  const { redis, config } = req.server.deps;
  const usuario = autenticado(req).usuario.id;

  const chaveLimite = `${PREFIXO_REDIS_RH}cep:limite:${usuario}`;
  try {
    const n = await redis.incr(chaveLimite);
    if (n === 1) await redis.expire(chaveLimite, 60);
    if (n > config.RH_CEP_POR_MINUTO) return { ok: false, status: 429, mensagem: M.cepMuitasConsultas };
  } catch {
    // Redis fora: segue sem o teto (o prazo da consulta continua valendo).
  }

  const chave = `${PREFIXO_REDIS_RH}cep:${cep}`;
  try {
    const guardado = await redis.get(chave);
    if (guardado) {
      const e = JSON.parse(guardado) as EnderecoDoCep | { naoEncontrado: true };
      return 'naoEncontrado' in e
        ? { ok: false, status: 404, mensagem: M.cepNaoEncontrado }
        : { ok: true, endereco: e };
    }
  } catch {
    // cache ilegível: consulta de novo
  }

  let corpo: Record<string, unknown>;
  try {
    const r = await fetch(`${config.RH_CEP_URL.replace(/\/+$/, '')}/${cep}/json/`, {
      signal: AbortSignal.timeout(config.RH_CEP_TIMEOUT_MS),
      headers: { accept: 'application/json' },
      redirect: 'error',
    });
    if (r.status === 400 || r.status === 404) {
      corpo = { erro: true };
    } else if (!r.ok) {
      return { ok: false, status: 503, mensagem: M.cepIndisponivel };
    } else {
      const t = await r.text();
      if (t.length > 16_384) return { ok: false, status: 503, mensagem: M.cepIndisponivel };
      corpo = JSON.parse(t) as Record<string, unknown>;
    }
  } catch (e) {
    // Só o tipo do erro: o CEP não vai para o log.
    req.log.warn({ tipo: (e as Error).name }, 'rh: consulta de CEP falhou');
    return { ok: false, status: 503, mensagem: M.cepIndisponivel };
  }

  if (corpo.erro === true || corpo.erro === 'true') {
    await redis.set(chave, JSON.stringify({ naoEncontrado: true }), 'EX', SEGUNDOS_CACHE_CEP).catch(() => {});
    return { ok: false, status: 404, mensagem: M.cepNaoEncontrado };
  }
  const endereco: EnderecoDoCep = {
    cep: `${cep.slice(0, 5)}-${cep.slice(5)}`,
    rua: texto(corpo.logradouro, 255),
    bairro: texto(corpo.bairro, 100),
    cidade: texto(corpo.localidade, 100),
    uf: texto(corpo.uf, 2)
      .toUpperCase()
      .replace(/[^A-Z]/g, ''),
  };
  await redis.set(chave, JSON.stringify(endereco), 'EX', SEGUNDOS_CACHE_CEP).catch(() => {});
  return { ok: true, endereco };
}
