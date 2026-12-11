import { api } from './api';

const b64 = (s: string) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function registration() {
  return navigator.serviceWorker.register('/sw.js');
}
export async function currentSubscription() {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Ask permission, subscribe this browser, and save the chosen hours. */
export async function enableReminders(eveningHour: number | null, morningHour: number | null) {
  const { key } = await api.pushKey();
  if (!key) throw new Error('Reminders switch on once Daymark is deployed to Netlify.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in your browser settings.');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) }));
  await api.savePush(sub.toJSON() as never, Intl.DateTimeFormat().resolvedOptions().timeZone, eveningHour, morningHour);
}
export async function disableReminders() {
  const sub = await currentSubscription();
  if (!sub) return;
  await api.removePush(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}
