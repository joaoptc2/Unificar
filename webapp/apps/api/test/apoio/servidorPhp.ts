/**
 * O PHP de verdade servindo HTTP, para os testes de fluxo e de
 * interoperação: `php -S` na raiz do repositório (o index.php do portal),
 * com o banco de testes (UNIFICAR_DB_NAME), e um cliente com cookie e token
 * CSRF que faz login, envia formulários e lê os avisos (flash) da página de
 * destino — o que uma pessoa veria no navegador.
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
/** Raiz do repositório (onde está o index.php do portal). */
export const RAIZ = resolve(aqui, '../../../../..');
/**
 * O config.php que o PHP dos testes lê (UNIFICAR_CONFIG): versionado, com o
 * banco de UNIFICAR_DB_NAME. Não é o config/config.php da máquina, que fica
 * fora do git e falta num clone novo (F1 da conferência final,
 * docs/porte-documentos.md §21.5). O vitest.config.ts o exporta para todo
 * subprocesso; os testes que precisam de outro config partem deste.
 */
export const CONFIG_PHP = resolve(aqui, 'config-teste.php');

/**
 * Falha cedo, com a causa, se o PHP com este config não leria o banco do
 * teste — sem isto, o PHP caía no config.example.php ('portal_unificado') e
 * os testes quebravam adiante com "Unknown database", sem dizer por quê.
 */
export function conferirConfigPhp(
  config: string,
  banco: string,
  ambiente: Record<string, string> = {},
): void {
  const receita = 'webapp/README.md, "Banco e Redis dos testes"';
  if (!existsSync(config)) {
    throw new Error(`O config do PHP dos testes não existe: ${config} (UNIFICAR_CONFIG; ${receita}).`);
  }
  const lido = execFileSync(
    process.env.PHP_BIN ?? 'php',
    ['-r', 'echo json_encode((require $argv[1])["db"]["name"] ?? null);', '--', config],
    { encoding: 'utf8', env: { ...process.env, UNIFICAR_DB_NAME: banco, ...ambiente } },
  );
  const nome = JSON.parse(lido) as unknown;
  if (nome !== banco) {
    throw new Error(
      `O config do PHP dos testes (${config}) lê o banco ${JSON.stringify(nome)}, não "${banco}": ` +
        `ele tem de ler o nome do banco de UNIFICAR_DB_NAME, como o test/apoio/config-teste.php (${receita}).`,
    );
  }
}

function ouvir(porta: number): Promise<number | null> {
  return new Promise((ok) => {
    const s = createServer();
    s.once('error', () => ok(null));
    s.listen(porta, '127.0.0.1', () => {
      const { port } = s.address() as { port: number };
      s.close(() => ok(port));
    });
  });
}

/**
 * Porta para o `php -S`: a que o sistema der ou, com FAIXA_PORTAS_PHP_TESTE
 * ("8903-8949"), a primeira livre da faixa — para máquinas em que cada frente
 * tem a sua faixa de portas.
 */
async function portaLivre(): Promise<number> {
  const faixa = /^(\d+)-(\d+)$/.exec(process.env.FAIXA_PORTAS_PHP_TESTE ?? '');
  if (faixa) {
    for (let p = Number(faixa[1]); p <= Number(faixa[2]); p++) {
      if ((await ouvir(p)) !== null) return p;
    }
    throw new Error(`Nenhuma porta livre em FAIXA_PORTAS_PHP_TESTE (${faixa[0]}).`);
  }
  const porta = await ouvir(0);
  if (porta === null) throw new Error('Sem porta livre para o php -S.');
  return porta;
}

/**
 * A porta fixa pedida pela variável de ambiente `variavel` (ex.:
 * MAN_PHP_PORTA), mais o deslocamento do arquivo; sem a variável, undefined —
 * e o iniciar() usa a primeira livre de FAIXA_PORTAS_PHP_TESTE (ou a que o
 * sistema der). Nenhum teste tem porta fixa por padrão: no branch principal
 * as frentes e as rodadas dividem a máquina, e cada uma tem a sua faixa.
 */
export function portaPedida(variavel: string, deslocamento = 0): number | undefined {
  const base = Number(process.env[variavel] ?? '');
  return Number.isInteger(base) && base > 0 ? base + deslocamento : undefined;
}

/** O php -S não conseguiu ouvir na porta (outro processo já está nela). */
class PortaOcupada extends Error {}

export class ServidorPhp {
  private constructor(
    private readonly processo: ChildProcess,
    /** Origem do PHP (o BASE_URL que ele detecta): http://127.0.0.1:<porta> */
    readonly url: string,
    private readonly saida: string[],
    /** Pasta das sessões deste php -S (opção `sessoesProprias`); null = a padrão do PHP. */
    readonly pastaSessoes: string | null = null,
  ) {}

  /**
   * `ambiente`: variáveis a mais para o PHP (ex.: UNIFICAR_CONFIG apontando
   * outro config.php; sem ela, o CONFIG_PHP). Recusa subir se o config não
   * ler o banco `banco` (conferirConfigPhp). `raizPublica`: outra pasta servida (a raiz de teste
   * dos Documentos, com a própria pasta de uploads — apoio/documentos.ts).
   * `sessoesProprias`: as sessões do PHP numa pasta temporária só deste
   * servidor, apagada no parar() — sem isso elas ficam na pasta padrão do PHP
   * (/var/lib/php/sessions), com o que o teste pôs nelas (ex.: o segredo do
   * 2FA em configuração). `porta`: uma porta fixa (a faixa reservada à
   * etapa); sem ela, a primeira livre de FAIXA_PORTAS_PHP_TESTE ou uma
   * sorteada pelo sistema.
   *
   * O servidor só conta como pronto quando é ESTE php que responde: a porta
   * fixa ocupada é recusada antes de subir, e o 200 do login só vale com o
   * processo vivo e o aviso "Development Server (<url>) started" no log dele
   * — sem isso, com a porta ocupada, o teste falava em silêncio com o php -S
   * de outra frente (e com o banco dela). Na porta tirada da faixa, se outro
   * processo a pegou entre a escolha e o php ouvir, tenta a próxima livre.
   */
  static async iniciar(
    banco: string,
    ambiente: Record<string, string> = {},
    opcoes: { raizPublica?: string; sessoesProprias?: boolean; porta?: number } = {},
  ): Promise<ServidorPhp> {
    const config = ambiente.UNIFICAR_CONFIG ?? CONFIG_PHP;
    conferirConfigPhp(config, banco, ambiente);
    if (opcoes.porta !== undefined) {
      if ((await ouvir(opcoes.porta)) === null) {
        throw new Error(
          `A porta ${opcoes.porta} pedida para o php -S já está em uso (outro servidor responderia no lugar ` +
            'deste): escolha outra ou deixe sem porta fixa, para usar a primeira livre de FAIXA_PORTAS_PHP_TESTE.',
        );
      }
      return ServidorPhp.subir(banco, config, ambiente, opcoes, opcoes.porta);
    }
    for (let tentativa = 1; ; tentativa++) {
      try {
        return await ServidorPhp.subir(banco, config, ambiente, opcoes, await portaLivre());
      } catch (e) {
        if (!(e instanceof PortaOcupada) || tentativa >= 5) throw e;
      }
    }
  }

  private static async subir(
    banco: string,
    config: string,
    ambiente: Record<string, string>,
    opcoes: { raizPublica?: string; sessoesProprias?: boolean },
    porta: number,
  ): Promise<ServidorPhp> {
    const saida: string[] = [];
    const servida = opcoes.raizPublica ?? RAIZ;
    const sessoes = opcoes.sessoesProprias ? mkdtempSync(join(tmpdir(), 'php-sessoes-')) : null;
    const argumentos = [
      ...(sessoes ? ['-d', `session.save_path=${sessoes}`] : []),
      '-S',
      `127.0.0.1:${porta}`,
      '-t',
      servida,
    ];
    const processo = spawn(process.env.PHP_BIN ?? 'php', argumentos, {
      cwd: servida,
      env: {
        ...process.env,
        UNIFICAR_DB_NAME: banco,
        PHP_CLI_SERVER_WORKERS: '4',
        ...ambiente,
        UNIFICAR_CONFIG: config,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Fecha (processo terminado e saídas lidas até o fim) em qualquer caso:
    // a promessa nasce antes de qualquer espera, para não perder o evento.
    const fechou = new Promise<void>((ok) => processo.once('close', () => ok()));
    const vivo = () => processo.exitCode === null && processo.signalCode === null;
    const url = `http://127.0.0.1:${porta}`;
    // O começo do log deste processo: o aviso de que ESTE php ouviu na porta,
    // ou o de que não conseguiu (porta ocupada).
    let inicio = '';
    const guardar = (b: Buffer) => {
      const texto = b.toString();
      saida.push(texto);
      if (saida.length > 200) saida.shift();
      if (inicio.length < 16_384) inicio += texto;
    };
    processo.stdout.on('data', guardar);
    processo.stderr.on('data', guardar);
    const ouviu = () => inicio.includes(`Development Server (${url}) started`);
    const recusou = () => /Failed to listen on .*Address already in use/.test(inicio);
    const desistir = async (): Promise<never> => {
      if (vivo()) processo.kill();
      await fechou;
      if (sessoes) rmSync(sessoes, { recursive: true, force: true });
      if (recusou())
        throw new PortaOcupada(`php -S não ouviu na porta ${porta}: ${saida.join('').slice(-500)}`);
      throw new Error(`php -S não subiu: ${saida.join('').slice(-2000)}`);
    };
    const limite = Date.now() + 15_000;
    for (;;) {
      if (recusou()) await desistir();
      if (ouviu() && vivo()) {
        try {
          const r = await fetch(`${url}/index.php?m=auth&a=login`, { redirect: 'manual' });
          if (r.status === 200 && vivo()) break;
        } catch {
          // ainda subindo
        }
      }
      if (Date.now() > limite || !vivo()) await desistir();
      await new Promise((r) => setTimeout(r, 100));
    }
    return new ServidorPhp(processo, url, saida, sessoes);
  }

  /** Últimas linhas do log do php -S (para a mensagem de um teste que falhou). */
  log(): string {
    return this.saida.join('').slice(-3000);
  }

  async parar(): Promise<void> {
    if (this.processo.exitCode === null) {
      await new Promise<void>((ok) => {
        this.processo.once('exit', () => ok());
        this.processo.kill('SIGTERM');
      });
    }
    if (this.pastaSessoes) rmSync(this.pastaSessoes, { recursive: true, force: true });
  }
}

export interface Aviso {
  tipo: string;
  texto: string;
}

export interface RespostaPhp {
  status: number;
  /** Location do redirecionamento, quando houve. */
  destino: string | null;
  corpo: string;
  /** Avisos (flash) da página final. */
  avisos: Aviso[];
}

const ENTIDADES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#039;': "'",
};
const decodificar = (t: string) => t.replace(/&(amp|lt|gt|quot|#039);/g, (e) => ENTIDADES[e]!);

/** Os alertas do layout do portal (core/views/layout.php:220-227). */
export function avisosDaPagina(html: string): Aviso[] {
  const r: Aviso[] = [];
  const re = /<div class="alert alert-(\w+) alert-dismissible[^"]*" role="alert">\s*([\s\S]*?)\s*<button/g;
  for (let m = re.exec(html); m; m = re.exec(html)) r.push({ tipo: m[1]!, texto: decodificar(m[2]!) });
  return r;
}

export type CamposFormulario = Record<string, string | string[] | Blob | undefined>;

export class ClientePhp {
  private readonly cookies = new Map<string, string>();
  private csrf = '';

  constructor(private readonly base: string) {}

  /** O valor de um cookie da sessão (ex.: o id da sessão do PHP, "portal_sess"). */
  cookie(nome: string): string | undefined {
    return this.cookies.get(nome);
  }

  private cabecalhoCookie(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  private guardarCookies(r: Response): void {
    for (const c of r.headers.getSetCookie()) {
      const [par] = c.split(';');
      const i = par!.indexOf('=');
      const nome = par!.slice(0, i).trim();
      const valor = par!.slice(i + 1).trim();
      if (valor === '' || valor === 'deleted') this.cookies.delete(nome);
      else this.cookies.set(nome, valor);
    }
  }

  private lerCsrf(html: string): void {
    const m =
      /<meta name="csrf-token" content="([0-9a-f]+)"/.exec(html) ??
      /name="_csrf_token" value="([0-9a-f]+)"/.exec(html);
    if (m) this.csrf = m[1]!;
  }

  /** Um pedido sem seguir redirecionamento. */
  private async bruto(metodo: string, caminho: string, corpo?: URLSearchParams | FormData) {
    const r = await fetch(`${this.base}/${caminho.replace(/^\//, '')}`, {
      method: metodo,
      redirect: 'manual',
      headers: { cookie: this.cabecalhoCookie() },
      ...(corpo ? { body: corpo } : {}),
    });
    this.guardarCookies(r);
    const texto = await r.text();
    this.lerCsrf(texto);
    return { status: r.status, destino: r.headers.get('location'), corpo: texto };
  }

  /** GET sem seguir redirecionamento, com o corpo em bytes (download de arquivo). */
  async baixar(
    caminho: string,
  ): Promise<{ status: number; destino: string | null; cabecalhos: Headers; bytes: Buffer }> {
    const r = await fetch(`${this.base}/${caminho.replace(/^\//, '')}`, {
      redirect: 'manual',
      headers: { cookie: this.cabecalhoCookie() },
    });
    this.guardarCookies(r);
    return {
      status: r.status,
      destino: r.headers.get('location'),
      cabecalhos: r.headers,
      bytes: Buffer.from(await r.arrayBuffer()),
    };
  }

  /** GET, seguindo redirecionamentos (como o navegador). */
  async get(caminho: string): Promise<RespostaPhp> {
    let r = await this.bruto('GET', caminho);
    let destino: string | null = null;
    for (let i = 0; i < 5 && r.destino; i++) {
      destino = r.destino;
      r = await this.bruto('GET', this.relativo(r.destino));
    }
    return { ...r, destino, avisos: avisosDaPagina(r.corpo) };
  }

  private relativo(url: string): string {
    return url.startsWith(this.base) ? url.slice(this.base.length) : url;
  }

  /**
   * POST de formulário com o _csrf_token da sessão; arrays viram "campo[]";
   * com algum Blob, vai como multipart. Segue o redirecionamento e lê os
   * avisos da página de destino.
   */
  async postar(caminho: string, campos: CamposFormulario): Promise<RespostaPhp> {
    if (!this.csrf) await this.get('index.php');
    const temArquivo = Object.values(campos).some((v) => v instanceof Blob);
    const corpo = temArquivo ? new FormData() : new URLSearchParams();
    corpo.append('_csrf_token', this.csrf);
    for (const [k, v] of Object.entries(campos)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) for (const x of v) corpo.append(`${k}[]`, x);
      // File leva o nome que o navegador mandaria; Blob solto vira "<campo>.bin".
      else if (v instanceof Blob) (corpo as FormData).append(k, v, v instanceof File ? v.name : `${k}.bin`);
      else corpo.append(k, v);
    }
    const r = await this.bruto('POST', caminho, corpo);
    if (!r.destino) return { ...r, avisos: avisosDaPagina(r.corpo) };
    const seguinte = await this.get(this.relativo(r.destino));
    return { ...seguinte, status: r.status, destino: r.destino };
  }

  /**
   * POST com corpo JSON e o _csrf_token da sessão dentro dele (o salvar do
   * editor de diagramas do PHP). Sem seguir redirecionamento.
   */
  async postarJson(
    caminho: string,
    dados: Record<string, unknown>,
  ): Promise<{ status: number; corpo: string }> {
    if (!this.csrf) await this.get('index.php');
    const r = await fetch(`${this.base}/${caminho.replace(/^\//, '')}`, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: this.cabecalhoCookie(), 'content-type': 'application/json' },
      body: JSON.stringify({ ...dados, _csrf_token: this.csrf }),
    });
    this.guardarCookies(r);
    return { status: r.status, corpo: await r.text() };
  }

  async entrar(login: string, senha: string): Promise<void> {
    await this.get('index.php?m=auth&a=login');
    const r = await this.postar('index.php?m=auth&a=do_login', { login, password: senha });
    if (r.status !== 302 || !this.cookies.size) {
      throw new Error(`login no PHP falhou (${r.status}): ${r.avisos.map((a) => a.texto).join(' | ')}`);
    }
    // a sessão é regenerada no login: o token CSRF novo vem da próxima página
    this.csrf = '';
    await this.get('index.php');
  }
}
