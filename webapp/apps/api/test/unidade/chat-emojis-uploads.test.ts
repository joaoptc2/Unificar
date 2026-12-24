/**
 * Endereço dos emojis do chat e as fontes de imagem da CSP vêm da base dos
 * uploads (XA4 de docs/porte-aparencia.md; junção da etapa 10, porte-chat.md
 * §19.9): até a virada, com UPLOADS_URL vazio, o mesmo `<LEGACY_URL>/uploads`
 * de antes; com UPLOADS_URL=/uploads, o próprio domínio e nada do endereço do
 * PHP — a CSP do app inteiro (servidor.ts) junta as fontes do chat.
 */
import { describe, expect, it } from 'vitest';
import { fontesDeImagemDoChat, urlDoEmoji } from '../../src/modulos/chat/anexos';

const ORIGEM = 'https://portal.example.com';
const antes = { UPLOADS_URL: '', LEGACY_URL: 'https://php.example.com/', origem: ORIGEM, BASE_PATH: '/app' };
const relativo = { ...antes, LEGACY_URL: '/' };
const virada = { ...antes, UPLOADS_URL: '/uploads' };

describe('chat: emojis e CSP pela base dos uploads (UPLOADS_URL)', () => {
  it('UPLOADS_URL vazio: o endereço de antes, no LEGACY_URL', () => {
    expect(urlDoEmoji(antes, 'uploads/chat/emojis/abc.png')).toBe(
      'https://php.example.com/uploads/chat/emojis/abc.png',
    );
    expect(urlDoEmoji(relativo, '/uploads/chat/avatars/x_1.webp')).toBe('/uploads/chat/avatars/x_1.webp');
    expect(fontesDeImagemDoChat(antes)).toEqual([
      'https://php.example.com/uploads/chat/emojis/',
      'https://php.example.com/uploads/chat/avatars/',
      'https://portal.example.com/app/api/chat/anexos/',
    ]);
    expect(fontesDeImagemDoChat(relativo)[0]).toBe('https://portal.example.com/uploads/chat/emojis/');
  });

  it('UPLOADS_URL=/uploads (a virada): o próprio domínio, sem o endereço do PHP', () => {
    expect(urlDoEmoji(virada, 'uploads/chat/emojis/abc.png')).toBe('/uploads/chat/emojis/abc.png');
    const fontes = fontesDeImagemDoChat(virada);
    expect(fontes).toEqual([
      'https://portal.example.com/uploads/chat/emojis/',
      'https://portal.example.com/uploads/chat/avatars/',
      'https://portal.example.com/app/api/chat/anexos/',
    ]);
    expect(fontes.join(' ')).not.toContain('php.example.com');
    const outroHost = { ...antes, UPLOADS_URL: 'https://arquivos.example.com/up/' };
    expect(urlDoEmoji(outroHost, 'uploads/chat/emojis/a.gif')).toBe(
      'https://arquivos.example.com/up/chat/emojis/a.gif',
    );
  });

  it('caminho fora dos emojis do chat continua recusado', () => {
    for (const c of [
      'uploads/chat/attachments/a.png',
      'uploads/chat/emojis/../x.png',
      'uploads/branding/a.png',
      '',
    ])
      expect(urlDoEmoji(virada, c)).toBeNull();
  });
});
