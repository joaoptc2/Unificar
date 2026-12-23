/**
 * Vagas do trabalho pesado da Manutenção (carga1-02, carga1-03): as
 * etiquetas (até 500 QR e Code 128), o CSV e a impressão das OS (até
 * MAN_CSV_MAX_LINHAS linhas, montados inteiros na memória). Uma pessoa faz
 * um de cada vez (o segundo pedido recebe 429) e o processo faz poucos ao
 * mesmo tempo, com fila curta e espera máxima (o resto recebe 503), com os
 * mesmos Vagas e PorChave dos Documentos. O PHP-FPM pagava isso num processo
 * por pedido; aqui o laço de eventos e o heap são de todos.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Manutencao } from '@unificar/shared';
import type { Config } from '../../config';
import { autenticado } from '../../contextos/autenticado';
import { Lotado, PorChave, Vagas } from '../../nucleo/documentos/carga';

const M = Manutencao.MENSAGENS_MANUTENCAO;

export class CargaDaManutencao {
  private readonly vagas: Vagas;
  private readonly porPessoa: PorChave;

  constructor(
    config: Pick<Config, 'MAN_PESADOS_SIMULTANEOS' | 'MAN_PESADOS_FILA' | 'MAN_PESADOS_ESPERA_MS'>,
  ) {
    this.vagas = new Vagas(
      config.MAN_PESADOS_SIMULTANEOS,
      config.MAN_PESADOS_FILA,
      config.MAN_PESADOS_ESPERA_MS,
    );
    this.porPessoa = new PorChave(1);
  }

  /** Executa `trabalho` numa vaga; sem vaga, responde 429 (a pessoa) ou 503 (o processo). */
  async comVaga<T>(
    req: FastifyRequest,
    reply: FastifyReply,
    trabalho: () => Promise<T>,
  ): Promise<T | FastifyReply> {
    const soltarPessoa = this.porPessoa.tentar(String(autenticado(req).usuario.id));
    if (!soltarPessoa) {
      reply.header('retry-after', '5');
      return reply.code(429).send({ erro: 'muitas_requisicoes', mensagem: M.pesadoEmAndamento });
    }
    let soltarVaga: () => void;
    try {
      soltarVaga = await this.vagas.entrar();
    } catch (e) {
      soltarPessoa();
      if (e instanceof Lotado) {
        reply.header('retry-after', '10');
        return reply.code(503).send({ erro: 'ocupado', mensagem: M.pesadoLotado });
      }
      throw e;
    }
    try {
      return await trabalho();
    } finally {
      soltarVaga();
      soltarPessoa();
    }
  }
}

const porConfig = new WeakMap<object, CargaDaManutencao>();

/** As vagas da instância (uma por app: as rotas de equipamentos e de OS dividem as mesmas). */
export function cargaDaManutencao(config: Config): CargaDaManutencao {
  let c = porConfig.get(config);
  if (!c) porConfig.set(config, (c = new CargaDaManutencao(config)));
  return c;
}
