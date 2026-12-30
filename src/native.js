// Funciones del celular. En un navegador (pruebas) se usan alternativas sencillas.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';

export const isApp = Capacitor.isNativePlatform();
const SharedIn = registerPlugin('SharedIn');
const Ocr = registerPlugin('Ocr');

export const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
export const fromBase64 = (data, type) =>
  new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type });

export async function readText(files) {
  // En el navegador no hay lector; las pruebas pueden simular el texto.
  if (!isApp) return globalThis.testOcr || '';
  const texts = [];
  for (const f of files) texts.push((await Ocr.read({ data: await toBase64(f.blob), type: f.type })).text);
  return texts.join('\n');
}

export async function share(text, files = []) {
  if (isApp) {
    const uris = [];
    for (const [i, f] of files.entries()) {
      const path = `compartir/${i}-${f.name.replace(/[^\w.-]+/g, '_')}`;
      const { uri } = await Filesystem.writeFile({ path, data: await toBase64(f.blob), directory: Directory.Cache, recursive: true });
      uris.push(uri);
    }
    try {
      await Share.share({ text, ...(uris.length ? { files: uris } : {}) });
    } catch (e) {
      if (!/cancel/i.test(e.message)) throw e;
      return false;
    }
    return true;
  }
  if (files.length) {
    for (const f of files) {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f.blob), download: f.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    }
  } else {
    window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
  }
  return true;
}

export async function notificationsAllowed(ask) {
  if (!isApp) return false;
  let p = await LocalNotifications.checkPermissions();
  if (ask && p.display !== 'granted') p = await LocalNotifications.requestPermissions();
  return p.display === 'granted';
}

// Los avisos no usan alarmas exactas: Android abriría sus ajustes cada vez que se programan.
export async function schedule(list) {
  if (!(await notificationsAllowed(false))) return;
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map(({ id }) => ({ id })) });
  if (!list.length) return;
  await LocalNotifications.schedule({
    notifications: list.map((r) => ({ id: r.id, title: r.title, body: r.body, isExactNotification: false, schedule: { at: r.at, allowWhileIdle: true } })),
  });
}

export async function testNotification() {
  await LocalNotifications.schedule({
    notifications: [{ id: 100000, title: 'Mis Servicios', body: 'Los recordatorios funcionan.', isExactNotification: false, schedule: { at: new Date(Date.now() + 5000) } }],
  });
}

// onShared recibe los archivos enviados desde WhatsApp, correo, galería, etc.
export function listen({ onShared, onBack, onResume }) {
  if (!isApp) return;
  App.addListener('backButton', () => { if (!onBack()) App.exitApp(); });
  App.addListener('resume', onResume);
  const pull = async () => {
    const { files } = await SharedIn.getPending();
    const problem = files.find((f) => f.error);
    if (problem) alert(problem.error);
    const ok = files.filter((f) => !f.error);
    if (ok.length) onShared(ok.map((f) => ({ name: f.name, type: f.type, blob: fromBase64(f.data, f.type) })));
  };
  const safePull = () => pull().catch((e) => alert('No se pudo recibir el archivo: ' + (e?.message || e)));
  SharedIn.addListener('shared', safePull);
  safePull();
}
