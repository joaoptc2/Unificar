/**
 * Rotas autenticadas do RH, parte (a) — {BASE_PATH}/api/rh (docs/porte-rh.md
 * §3.1): funcionários (lista, CSV, cadastro, ficha, edição, exclusão,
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
import { rotasDaConfiguracao } from './rotasConfiguracao';
import { rotasDaFicha } from './rotasFicha';
import { rotasDosFuncionarios } from './rotasFuncionarios';
// parte (c): início
import { rotasDaParteC } from './rotasParteC';
// parte (c): fim

export const rotasDoRh: FastifyPluginAsyncZod = async (app) => {
  await app.register(rotasDosFuncionarios);
  await app.register(rotasDaFicha);
  await app.register(rotasDaConfiguracao, { prefix: '/config' });
  // parte (c): início — docs/porte-rh-parte-c.md §3.1
  await app.register(rotasDaParteC);
  // parte (c): fim
};
