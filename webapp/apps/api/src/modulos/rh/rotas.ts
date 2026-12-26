/**
 * Rotas autenticadas do RH — {BASE_PATH}/api/rh (docs/porte-rh.md §3.1 e,
 * da parte b, §21.1). Parte (a): funcionários (lista, CSV, cadastro, ficha, edição, exclusão,
 * anonimização, impressão, foto, acesso, CEP), as abas da ficha (documentos,
 * atestados, salários, pontos, elogios, treinamentos, advertências,
 * dependentes, assinaturas, downloads) e a configuração da Administração
 * (departamentos, cargos, acessos e reenvio de senhas) em /config.
 *
 * Toda rota declara config.perm (nega por padrão; o portão do roteador do
 * PHP somado ao da ação vira `{ todas: [...] }`). O CSRF é o do contexto
 * autenticado; a recusa NÃO grava auditoria (o Csrf::check do RH não
 * audita, diferente da Manutenção).
 */
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { rotasDaAgenda } from './agenda';
import { rotasDasEscalas } from './escalas';
import { rotasDasFerias } from './ferias';
import { rotasDaConfiguracao } from './rotasConfiguracao';
import { rotasDaFicha } from './rotasFicha';
import { rotasDosFuncionarios } from './rotasFuncionarios';
import { rotasDoCatalogoDeVacinas, rotasDasVacinas } from './vacinas/rotas';
import { rotasDosVencimentos } from './vencimentos';
// parte (c): início
import { rotasDaParteC } from './rotasParteC';
// parte (c): fim
// parte (d): início
import { rotasDaParteD } from './rotasParteD';
// parte (d): fim

export const rotasDoRh: FastifyPluginAsyncZod = async (app) => {
  await app.register(rotasDosFuncionarios);
  await app.register(rotasDaFicha);
  await app.register(rotasDaConfiguracao, { prefix: '/config' });
  // Parte (b): vencimentos, agenda, férias, escalas, vacinação e o catálogo de vacinas (aba da Administração).
  await app.register(rotasDosVencimentos);
  await app.register(rotasDaAgenda);
  await app.register(rotasDasFerias);
  await app.register(rotasDasEscalas);
  await app.register(rotasDasVacinas);
  await app.register(rotasDoCatalogoDeVacinas, { prefix: '/config' });
  // parte (c): início — docs/porte-rh-parte-c.md §3.1
  await app.register(rotasDaParteC);
  // parte (c): fim
  // parte (d): início — Minha Área, solicitações, brindes, painel e busca (docs/porte-rh-parte-d.md §3.1)
  await app.register(rotasDaParteD);
  // parte (d): fim
};
