/**
 * E2E contra um servidor que JÁ está no ar — o ensaio local do VPS
 * (deploy/vps/ensaio/ensaio-local.sh webapp-testar): o Nginx do ensaio na
 * frente, o Node da versão publicada em /app/ e o PHP de verdade no resto do
 * mesmo domínio. É o mesmo e2e, com as mesmas contas (preparar.ts, direto no
 * banco), só que nada é subido aqui.
 *
 *   E2E_URL=https://portal.ensaio.test:18443/app/  o app; a ORIGEM vale também
 *                                                   para o PHP (mesmo domínio)
 *   E2E_INSEGURO=1                                  aceita o certificado
 *                                                   autoassinado do ensaio
 *   E2E_RESOLVER=portal.ensaio.test:127.0.0.1        resolve o nome do ensaio
 *                                                   sem mexer no /etc/hosts
 *
 * Sem E2E_URL (o padrão), o playwright.config.ts sobe a própria API e o
 * php -S, como sempre.
 */
import dns from 'node:dns';

export const URL_EXTERNA = process.env.E2E_URL ?? '';
export const EXTERNO = URL_EXTERNA !== '';
export const ORIGEM_EXTERNA = EXTERNO ? new URL(URL_EXTERNA).origin : '';
export const INSEGURO = process.env.E2E_INSEGURO === '1';
/**
 * O ensaio do VPS no modo "sem PHP" da virada (etapa 11, webapp/docs/
 * virada.md V23): E2E_SEM_PHP=1 (o webapp-testar põe depois do subcomando
 * "virada"). O Node é o dono dos dados — os desvios de convivência (o que o
 * e2e pulava no ensaio porque a pasta era do PHP) saem — e o PHP está
 * desligado: o teste que entra no PHP é pulado.
 */
export const SEM_PHP = EXTERNO && process.env.E2E_SEM_PHP === '1';
/** Contra o ensaio COM o PHP no ar (a convivência): as pastas de envio são do PHP. */
export const CONVIVENCIA = EXTERNO && !SEM_PHP;

const [NOME, IP] = (process.env.E2E_RESOLVER ?? '').split(':');

/**
 * Argumentos do Chromium do e2e: o nome do ensaio apontado para o IP e, no
 * modo inseguro, o certificado do ensaio aceito também pelo service worker
 * (o ignoreHTTPSErrors do contexto não vale para o registro do SW, e o
 * shell.spec.ts espera o SW ativo).
 */
export const ARGS_NAVEGADOR = [
  ...(NOME && IP ? [`--host-resolver-rules=MAP ${NOME} ${IP}`] : []),
  ...(INSEGURO ? ['--ignore-certificate-errors'] : []),
];

/**
 * O page.request do Playwright (chamadas de API dos testes) sai do processo
 * do Node, não do Chromium: o mesmo nome precisa resolver aqui também. O
 * Playwright pergunta por família (6 e 4) com { all: true }.
 */
if (NOME && IP) {
  const original = dns.promises.lookup.bind(dns.promises);
  const resolver = (async (nome: string, opcoes?: dns.LookupOptions | number) => {
    if (nome !== NOME) return original(nome, opcoes as dns.LookupOptions);
    const familia = typeof opcoes === 'number' ? opcoes : opcoes?.family;
    const enderecos = familia === 6 ? [] : [{ address: IP, family: 4 }];
    return typeof opcoes === 'object' && opcoes.all ? enderecos : enderecos[0];
  }) as typeof dns.promises.lookup;
  dns.promises.lookup = resolver;
}
