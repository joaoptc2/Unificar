/**
 * O som e o aviso do navegador das mensagens que chegam (playSound,
 * requestBrowserNotifications e notifyBrowser do chat.js): um bipe curto
 * quando chega mensagem de outra pessoa, e o aviso do sistema com a aba
 * escondida, se a pessoa permitiu. O áudio só nasce num gesto da pessoa (o
 * primeiro envio); antes disso o navegador o deixaria suspenso.
 */
let audio: AudioContext | null = null;

/** No primeiro envio (um gesto): prepara o áudio. */
export function prepararSom(): void {
  if (audio) return;
  try {
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) audio = new Ctx();
  } catch {
    audio = null;
  }
}

export function tocarSom(): void {
  const ctx = audio;
  if (!ctx || ctx.state !== 'running') return;
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.type = 'sine';
    o.frequency.value = 880;
    g.gain.value = 0.06;
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    o.start(ctx.currentTime);
    o.stop(ctx.currentTime + 0.25);
  } catch {
    // sem áudio
  }
}

/** No primeiro envio: pergunta se pode avisar (como o chat.js). */
export function pedirPermissaoDeAviso(): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;
  try {
    void Notification.requestPermission().catch(() => undefined);
  } catch {
    // navegador antigo
  }
}

/** O aviso do sistema, só com a aba escondida e com a permissão dada. */
export function avisarNoNavegador(titulo: string, corpo: string): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !document.hidden)
    return;
  try {
    new Notification(titulo, { body: corpo });
  } catch {
    // sem aviso
  }
}
