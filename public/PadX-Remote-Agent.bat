@echo off
title PadX Connect - 1-Click Remote Agent
echo ===================================================
echo   PadX Connect - Windows Remote Control Agent
echo ===================================================
echo.

where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [1/3] Python not found. Installing Python 3.12 via winget...
  winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
  if %errorlevel% neq 0 (
    echo [!] Automatic Python install failed. Please install Python from https://www.python.org/downloads/
    pause
    exit /b 1
  )
  set "PATH=%LOCALAPPDATA%\Programs\Python\Python312;%LOCALAPPDATA%\Programs\Python\Python312\Scripts;%PATH%"
) else (
  echo [1/3] Python detected.
)

python -c "import websockets" >nul 2>nul
if %errorlevel% neq 0 (
  echo [2/3] Installing websockets dependency...
  python -m pip install -q websockets
) else (
  echo [2/3] websockets already installed.
)

echo [3/3] Starting PadX Remote Agent on ws://127.0.0.1:8765 ...
powershell -NoProfile -Command "$lines = Get-Content -LiteralPath '%~f0'; $idx = [Array]::IndexOf($lines, '###PADX_PY_START###'); $lines[($idx+1)..($lines.Length-1)] | Set-Content -LiteralPath \"$env:TEMP\padx-remote-agent.py\" -Encoding UTF8"
python "%TEMP%\padx-remote-agent.py"
pause
exit /b 0
###PADX_PY_START###
import asyncio
import ctypes
import ctypes.wintypes as w
import json
import sys
import websockets

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

try:
    ctypes.WinDLL("shcore").SetProcessDpiAwareness(2)
except Exception:
    try:
        user32.SetProcessDPIAware()
    except Exception:
        pass

INPUT_MOUSE = 0
INPUT_KEYBOARD = 1

MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800
MOUSEEVENTF_VIRTUALDESK = 0x4000
MOUSEEVENTF_ABSOLUTE = 0x8000

KEYEVENTF_KEYUP = 0x0002
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002
ULONG_PTR = ctypes.c_size_t


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", w.LONG),
        ("dy", w.LONG),
        ("mouseData", w.DWORD),
        ("dwFlags", w.DWORD),
        ("time", w.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", w.WORD),
        ("wScan", w.WORD),
        ("dwFlags", w.DWORD),
        ("time", w.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [("uMsg", w.DWORD), ("wParamL", w.WORD), ("wParamH", w.WORD)]


class INPUT_UNION(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("hi", HARDWAREINPUT)]


class INPUT(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", w.DWORD), ("u", INPUT_UNION)]


def send_mouse_abs(nx: float, ny: float, flags: int = 0, data: int = 0):
    ax = max(0, min(65535, int(nx * 65535)))
    ay = max(0, min(65535, int(ny * 65535)))
    mi = MOUSEINPUT(
        dx=ax,
        dy=ay,
        mouseData=data,
        dwFlags=MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK | MOUSEEVENTF_MOVE | flags,
        time=0,
        dwExtraInfo=0,
    )
    inp = INPUT(type=INPUT_MOUSE, mi=mi)
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(inp))


def send_mouse_flags(flags: int, data: int = 0):
    mi = MOUSEINPUT(dx=0, dy=0, mouseData=data, dwFlags=flags, time=0, dwExtraInfo=0)
    inp = INPUT(type=INPUT_MOUSE, mi=mi)
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(inp))


def send_key(vk: int, key_up: bool = False):
    if not vk:
        return
    flags = KEYEVENTF_KEYUP if key_up else 0
    scan = user32.MapVirtualKeyW(vk, 0)
    ki = KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=0)
    inp = INPUT(type=INPUT_KEYBOARD, ki=ki)
    user32.SendInput(1, ctypes.byref(inp), ctypes.sizeof(inp))


def get_clipboard_text() -> str:
    if not user32.OpenClipboard(0):
        return ""
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return ""
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return ""
        try:
            return ctypes.wstring_at(ptr) or ""
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def set_clipboard_text(text: str):
    if not user32.OpenClipboard(0):
        return
    try:
        user32.EmptyClipboard()
        data = (text + "\0").encode("utf-16-le")
        h_mem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
        if not h_mem:
            return
        ptr = kernel32.GlobalLock(h_mem)
        if ptr:
            ctypes.memmove(ptr, data, len(data))
            kernel32.GlobalUnlock(h_mem)
            user32.SetClipboardData(CF_UNICODETEXT, h_mem)
    finally:
        user32.CloseClipboard()


connected_clients = set()
last_injected_clip = ""


async def clipboard_watcher():
    global last_injected_clip
    last_seq = user32.GetClipboardSequenceNumber()
    while True:
        await asyncio.sleep(0.35)
        seq = user32.GetClipboardSequenceNumber()
        if seq != last_seq:
            last_seq = seq
            text = get_clipboard_text().strip()
            if text and text != last_injected_clip and connected_clients:
                payload = json.dumps({"type": "clipboard_copied", "text": text})
                for ws in list(connected_clients):
                    try:
                        await ws.send(payload)
                    except Exception:
                        pass


async def handler(ws):
    global last_injected_clip
    connected_clients.add(ws)
    print("[PadX Agent] Browser bridge connected!")
    try:
        await ws.send(json.dumps({"type": "agent_ready"}))
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue

            kind = msg.get("type")
            if kind == "mousemove":
                send_mouse_abs(float(msg.get("x", 0)), float(msg.get("y", 0)))
            elif kind == "mousedown":
                btn = msg.get("button", 0)
                flag = MOUSEEVENTF_LEFTDOWN if btn == 0 else (MOUSEEVENTF_RIGHTDOWN if btn == 2 else MOUSEEVENTF_MIDDLEDOWN)
                send_mouse_abs(float(msg.get("x", 0)), float(msg.get("y", 0)), flag)
            elif kind == "mouseup":
                btn = msg.get("button", 0)
                flag = MOUSEEVENTF_LEFTUP if btn == 0 else (MOUSEEVENTF_RIGHTUP if btn == 2 else MOUSEEVENTF_MIDDLEUP)
                send_mouse_abs(float(msg.get("x", 0)), float(msg.get("y", 0)), flag)
            elif kind == "wheel":
                dy = int(msg.get("deltaY", 0))
                send_mouse_flags(MOUSEEVENTF_WHEEL, data=(-120 if dy > 0 else 120))
            elif kind == "keydown":
                send_key(int(msg.get("vk", 0)), key_up=False)
            elif kind == "keyup":
                send_key(int(msg.get("vk", 0)), key_up=True)
            elif kind == "release_modifiers":
                for vk in (0x10, 0x11, 0x12, 0x5B):
                    send_key(vk, key_up=True)
            elif kind == "set_clipboard":
                txt = str(msg.get("text", ""))
                last_injected_clip = txt
                set_clipboard_text(txt)
    finally:
        connected_clients.discard(ws)
        print("[PadX Agent] Browser bridge disconnected.")


async def main():
    print("PadX Connect Remote Agent running on ws://127.0.0.1:8765")
    print("Keep this window open while sharing your screen.")
    asyncio.create_task(clipboard_watcher())
    async with websockets.serve(handler, "127.0.0.1", 8765):
        await asyncio.Future()


if __name__ == "__main__":
    asyncio.run(main())
