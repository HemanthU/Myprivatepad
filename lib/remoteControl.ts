export type RemoteControlEvent =
  | { type: "mousemove"; x: number; y: number }
  | { type: "mousedown"; x: number; y: number; button: number }
  | { type: "mouseup"; x: number; y: number; button: number }
  | { type: "wheel"; deltaY: number }
  | { type: "keydown"; vk: number; code: string; key: string }
  | { type: "keyup"; vk: number; code: string; key: string }
  | { type: "release_modifiers" }
  | { type: "set_clipboard"; text: string }
  | { type: "clipboard_copied"; text: string }
  | { type: "stream_paused"; paused: boolean }
  | { type: "laser"; x: number; y: number; active: boolean };

const SPECIAL_VK: Record<string, number> = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  NumpadEnter: 0x0d,
  ShiftLeft: 0x10,
  ShiftRight: 0x10,
  ControlLeft: 0x11,
  ControlRight: 0x11,
  AltLeft: 0x12,
  AltRight: 0x12,
  Pause: 0x13,
  CapsLock: 0x14,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  Insert: 0x2d,
  Delete: 0x2e,
  MetaLeft: 0x5b,
  MetaRight: 0x5c,
  Semicolon: 0xba,
  Equal: 0xbb,
  Comma: 0xbc,
  Minus: 0xbd,
  Period: 0xbe,
  Slash: 0xbf,
  Backquote: 0xc0,
  BracketLeft: 0xdb,
  Backslash: 0xdc,
  BracketRight: 0xdd,
  Quote: 0xde,
};

export function keyboardCodeToVk(code: string): number {
  if (SPECIAL_VK[code]) return SPECIAL_VK[code];
  if (code.startsWith("Key") && code.length === 4) {
    return code.charCodeAt(3); // A-Z = 0x41-0x5A
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return code.charCodeAt(5); // 0-9 = 0x30-0x39
  }
  if (code.startsWith("F")) {
    const num = Number(code.slice(1));
    if (num >= 1 && num <= 12) return 0x6f + num; // F1-F12
  }
  return 0;
}
