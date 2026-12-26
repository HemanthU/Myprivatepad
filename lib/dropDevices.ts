"use client";

export interface PairedDevice {
  deviceId: string;
  deviceName: string;
  favorite?: boolean;
  pairedAt: string;
}

const DEVICE_ID_KEY = "padx_drop_device_id";
const DEVICE_NAME_KEY = "padx_drop_device_name";
const PAIRED_DEVICES_KEY = "padx_drop_paired_devices";

function detectDefaultDeviceName(): string {
  if (typeof navigator === "undefined") return "PadX Device";
  const ua = navigator.userAgent;
  let os = "Device";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Macintosh/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg/i.test(ua)) browser = "Edge";
  else if (/Chrome/i.test(ua)) browser = "Chrome";
  else if (/Safari/i.test(ua)) browser = "Safari";
  else if (/Firefox/i.test(ua)) browser = "Firefox";

  return `${os} ${browser}`;
}

export function getOrCreateLocalDevice(): { deviceId: string; deviceName: string } {
  if (typeof window === "undefined") {
    return { deviceId: "dev_server", deviceName: "PadX Device" };
  }
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = "dev_" + Math.random().toString(36).substring(2, 10);
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }
  let deviceName = localStorage.getItem(DEVICE_NAME_KEY);
  if (!deviceName) {
    deviceName = detectDefaultDeviceName();
    localStorage.setItem(DEVICE_NAME_KEY, deviceName);
  }
  return { deviceId, deviceName };
}

export function saveLocalDeviceName(name: string): string {
  const cleaned = name.trim().slice(0, 32) || detectDefaultDeviceName();
  if (typeof window !== "undefined") {
    localStorage.setItem(DEVICE_NAME_KEY, cleaned);
  }
  return cleaned;
}

export function getPairedDevices(): PairedDevice[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(PAIRED_DEVICES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePairedDevices(devices: PairedDevice[]) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PAIRED_DEVICES_KEY, JSON.stringify(devices));
}

export function upsertPairedDevice(device: PairedDevice): PairedDevice[] {
  const current = getPairedDevices();
  const idx = current.findIndex((d) => d.deviceId === device.deviceId);
  if (idx >= 0) {
    current[idx] = { ...current[idx], ...device };
  } else {
    current.unshift(device);
  }
  savePairedDevices(current);
  return current;
}

export function removePairedDevice(deviceId: string): PairedDevice[] {
  const next = getPairedDevices().filter((d) => d.deviceId !== deviceId);
  savePairedDevices(next);
  return next;
}

export function isDeviceOnline(lastSeenIso?: string | null): boolean {
  if (!lastSeenIso) return false;
  return Date.now() - new Date(lastSeenIso).getTime() < 45_000;
}
