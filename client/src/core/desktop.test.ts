import { describe, expect, it } from 'vitest';
import { shareLink } from './config';
import { isDesktopApp } from './desktop';

describe('isDesktopApp', () => {
  it('only inside the WebView2 host', () => {
    expect(isDesktopApp({ chrome: { webview: {} } })).toBe(true);
    expect(isDesktopApp({ chrome: { runtime: {} } })).toBe(false); // Chrome y Edge normales
    expect(isDesktopApp({})).toBe(false);
  });
});

describe('shareLink', () => {
  const loc = { origin: 'https://zerofront.example', pathname: '/index.html' };
  it('uses the address of the page on the web', () => {
    expect(shareLink('room', 'ABC123', { desktop: false, publicUrl: '', loc })).toBe('https://zerofront.example/index.html#/room/ABC123');
  });
  it('never shares the internal address of the Windows app', () => {
    expect(shareLink('room', 'ABC123', { desktop: true, publicUrl: '', loc })).toBe('ABC123');
    expect(shareLink('tournament', 'ABC123', { desktop: true, publicUrl: 'https://juego.example.com/', loc })).toBe('https://juego.example.com/#/tournament/ABC123');
  });
});
