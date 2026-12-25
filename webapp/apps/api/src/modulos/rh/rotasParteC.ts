/**
 * Rotas autenticadas da parte (c) do RH — {BASE_PATH}/api/rh (docs/porte-rh-parte-c.md
 * §3.1): canal de denúncias (comissão e bilhete), comunicados, pesquisas,
 * recrutamento e banco de talentos, onboarding e aniversariantes. Registradas
 * por uma linha no rotas.ts comum (§12).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { rotasDoCanal } from './rotasCanal';
import { rotasDosComunicados } from './rotasComunicados';
import { rotasDasPesquisas } from './rotasPesquisas';
import { rotasDoRecrutamento } from './rotasRecrutamento';
import { rotasDoOnboarding } from './rotasOnboarding';
import { rotasDosAniversariantes } from './rotasAniversariantes';

export const rotasDaParteC: FastifyPluginAsyncZod = async (app) => {
  await app.register(rotasDoCanal);
  await app.register(rotasDosComunicados);
  await app.register(rotasDasPesquisas);
  await app.register(rotasDoRecrutamento);
  await app.register(rotasDoOnboarding);
  await app.register(rotasDosAniversariantes);
};
