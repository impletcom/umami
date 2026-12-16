import { afterEach, expect, test, vi } from 'vitest';

// Implet (16.12.2026): data-sparsam = einwilligungsfreie Reichweitenmessung.
// Der Zähler darf dann weder Bildschirm, Sprache, localStorage noch
// Do-Not-Track im Browser lesen.

const aufraeumen: (() => void)[] = [];

afterEach(() => {
  while (aufraeumen.length) aufraeumen.pop()?.();
  delete (window as Window & { umami?: unknown }).umami;
  delete (document as Document & { currentScript?: HTMLScriptElement | null }).currentScript;
  delete (document as Document & { readyState?: DocumentReadyState }).readyState;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

const laden = async (sparsam: boolean) => {
  const script = document.createElement('script');
  script.src = 'https://analytics.example.com/script.js';
  script.dataset.websiteId = 'website-id';
  if (sparsam) script.dataset.sparsam = 'true';
  Object.defineProperties(document, {
    currentScript: { configurable: true, value: script },
    readyState: { configurable: true, value: 'complete' },
  });

  const gelesen: string[] = [];
  const spion = (name: string, ziel: object, feld: string) => {
    let halter: object | null = ziel;
    while (halter && !Object.getOwnPropertyDescriptor(halter, feld))
      halter = Object.getPrototypeOf(halter);
    const original = halter ? Object.getOwnPropertyDescriptor(halter, feld) : undefined;
    Object.defineProperty(ziel, feld, {
      configurable: true,
      get() {
        gelesen.push(name);
        return original?.get ? original.get.call(ziel) : original?.value;
      },
    });
    aufraeumen.push(() => {
      if (halter === ziel && original) Object.defineProperty(ziel, feld, original);
      else delete (ziel as Record<string, unknown>)[feld];
    });
  };
  spion('localStorage', window, 'localStorage');
  spion('screen', window, 'screen');
  spion('language', navigator, 'language');
  spion('doNotTrack', navigator, 'doNotTrack');

  const fetchMock = vi.fn().mockResolvedValue({ json: vi.fn().mockResolvedValue({}) });
  vi.stubGlobal('fetch', fetchMock);
  await import('./index');
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await window.umami.track('test-ereignis');
  const nutzlasten = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).payload);
  return { gelesen, nutzlasten };
};

test('sparsam: liest nichts vom Gerät und sendet weder Bildschirm noch Sprache', async () => {
  const { gelesen, nutzlasten } = await laden(true);
  expect(gelesen).toEqual([]);
  for (const p of nutzlasten) {
    expect(p.screen).toBeUndefined();
    expect(p.language).toBeUndefined();
    expect(p.website).toBe('website-id');
  }
});

test('ohne sparsam bleibt alles wie bisher', async () => {
  const { gelesen, nutzlasten } = await laden(false);
  expect(gelesen).toContain('screen');
  expect(gelesen).toContain('localStorage');
  expect(nutzlasten[0].screen).toMatch(/^\d+x\d+$/);
});
