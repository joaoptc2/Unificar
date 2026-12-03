/**
 * Ponto de entrada do processo da API (systemd no VPS; `pnpm dev` local).
 */
import { carregarConfig } from './config';
import { criarDependencias, encerrarDependencias } from './dependencias';
import { MODULOS } from './modulos';
import { construirApp } from './servidor';

const config = carregarConfig();
const deps = criarDependencias(config);
const app = await construirApp(deps, { modulos: MODULOS });

let encerrando = false;
async function encerrar(sinal: string): Promise<void> {
  if (encerrando) return;
  encerrando = true;
  app.log.info({ sinal }, 'encerrando');
  await app.close();
  await encerrarDependencias(deps);
  process.exit(0);
}
process.on('SIGTERM', () => void encerrar('SIGTERM'));
process.on('SIGINT', () => void encerrar('SIGINT'));

await app.listen({ host: config.HOST, port: config.PORT });
