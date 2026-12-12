/**
 * MIME real pelo conteúdo — o finfo_file($arquivo, FILEINFO_MIME_TYPE) do
 * PHP, com o libmagic compilado em WebAssembly (wasmagic; X15 de
 * docs/porte-documentos.md), sobre os mesmos 7 MiB iniciais que o libmagic
 * do PHP examina. Um detector por processo, carregado no primeiro envio.
 */
import { open } from 'node:fs/promises';

/** FILE_BYTES_MAX do libmagic (o mesmo no PHP): quanto do arquivo o detector lê. */
export const BYTES_EXAMINADOS = 7 * 1024 * 1024;

interface Detector {
  detect(buf: Uint8Array): string;
}
let detector: Promise<Detector> | null = null;
let fila: Promise<unknown> = Promise.resolve();

/** Carregado no primeiro envio (≈ 46 MB de memória, medido), um por processo. */
function carregarDetector(): Promise<Detector> {
  detector ??= import('wasmagic').then((m) => m.WASMagic.create());
  return detector;
}

/**
 * finfo_file: os primeiros 7 MiB pelo detector. Um pedido de cada vez: no
 * máximo um bloco de 7 MiB na memória, por mais envios que cheguem juntos.
 */
export function mimeReal(caminho: string): Promise<string> {
  const tarefa = fila.then(async () => {
    const d = await carregarDetector();
    const arq = await open(caminho, 'r');
    try {
      const { size } = await arq.stat();
      const n = Math.min(size, BYTES_EXAMINADOS);
      const { buffer, bytesRead } = await arq.read(Buffer.alloc(n), 0, n, 0);
      return d.detect(buffer.subarray(0, bytesRead));
    } finally {
      await arq.close();
    }
  });
  fila = tarefa.catch(() => undefined);
  return tarefa;
}

/** Para os testes e o log de operação: o detector já foi carregado? */
export function detectorCarregado(): boolean {
  return detector !== null;
}
