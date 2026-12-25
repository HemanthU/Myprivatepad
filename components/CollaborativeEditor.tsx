"use client";

import { useEffect, useState, useRef, forwardRef, useImperativeHandle } from "react";
import { WifiOff, Search, ArrowUp, ArrowDown, Replace, X } from "lucide-react";
import Editor, { useMonaco } from "@monaco-editor/react";
import * as Y from "yjs";
import { WebrtcProvider } from "y-webrtc";
import { MonacoBinding } from "y-monaco";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useToast } from "@/hooks/useToast";
import { useAppStore } from "@/lib/store";
import { encryptText, decryptText, hashRoomName } from "@/lib/clientCrypto";
import { defineMonacoThemes } from "@/lib/monacoThemes";
import { CHUNK_SIZE, FileMetadata, uint8ToBase64, withRetry, compressImageFile } from "@/lib/fileUtils";
import { EditorSkeleton } from "@/components/ui/Skeleton";

const getRandomColor = () => {
  const colors = ["#ffffff", "#e2e8f0", "#cbd5e1", "#94a3b8", "#64748b"];
  return colors[Math.floor(Math.random() * colors.length)];
};

function applySplice(ytext: Y.Text, newVal: string) {
  const oldVal = ytext.toString();
  if (oldVal === newVal) return;

  let start = 0;
  while (start < oldVal.length && start < newVal.length && oldVal[start] === newVal[start]) {
    start++;
  }

  let endOld = oldVal.length;
  let endNew = newVal.length;
  while (endOld > start && endNew > start && oldVal[endOld - 1] === newVal[endNew - 1]) {
    endOld--;
    endNew--;
  }

  const deleteCount = endOld - start;
  const insertText = newVal.substring(start, endNew);

  ytext.doc?.transact(() => {
    if (deleteCount > 0) {
      ytext.delete(start, deleteCount);
    }
    if (insertText.length > 0) {
      ytext.insert(start, insertText);
    }
  });
}

export interface CollaborativeEditorProps {
  slug: string;
  isBurned: boolean;
  isDecoyMode: boolean;
  isLocked: boolean;
  initialText?: string;
  language?: string;
  customization?: any;
  onStatsChange: (words: number, chars: number, text: string) => void;
  onUsersChange?: (users: any[]) => void;
  onTypingChange?: (isTyping: boolean) => void;
  onStatusChange?: (status: "Synced" | "Saving..." | "Connecting..." | "Offline" | "Sync Error") => void;
}

export interface CollaborativeEditorHandle {
  selectAll: () => void;
  copy: () => void;
  copyAll: () => void;
  paste: () => void;
  toggleFind: () => void;
  transformText: (mode: "format-json" | "sort-lines" | "dedupe-lines" | "trim-lines") => void;
}

const CollaborativeEditor = forwardRef<CollaborativeEditorHandle, CollaborativeEditorProps>(function CollaborativeEditor(
  {
    slug,
    isBurned,
    isDecoyMode,
    isLocked,
    initialText,
    language = "plaintext",
    customization,
    onStatsChange,
    onUsersChange,
    onTypingChange,
    onStatusChange
  },
  ref
) {
  const [ydoc] = useState(() => new Y.Doc());
  const [provider, setProvider] = useState<WebrtcProvider>();
  const { toast } = useToast();
  const initRef = useRef(false);
  const editorRef = useRef<any>(null);
  const bindingRef = useRef<any>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const monaco = useMonaco();
  const { theme, editorTheme, setEditorTheme, codeFont, fontSize, lineHeight, letterSpacing, wordWrap, minimap } = useAppStore();

  const [mobileText, setMobileText] = useState("");
  const [isMobile, setIsMobile] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  // Floating Find & Replace State
  const [isFindOpen, setIsFindOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [replaceTerm, setReplaceTerm] = useState("");
  const [showReplace, setShowReplace] = useState(false);
  const [matchesCount, setMatchesCount] = useState(0);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const lastCopyTimestampRef = useRef<number>(0);

  const reportStats = (text: string) => {
    const safeText = text || "";
    const trimmed = safeText.trim();
    const words = trimmed === "" ? 0 : trimmed.split(/\s+/).length;
    onStatsChange(words, safeText.length, safeText);
  };

  const fallbackCopy = (text: string) => {
    try {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "absolute";
      el.style.left = "-9999px";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      return true;
    } catch (err) {
      console.warn("Fallback copy failed", err);
      return false;
    }
  };

  const copyTextToClipboard = async (text: string, successMessage: string) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      toast(successMessage, "success");
    } catch {
      fallbackCopy(text);
      toast(successMessage, "success");
    }
  };

  const getFullDocumentText = () => {
    if (editorRef.current) {
      return editorRef.current.getValue();
    }
    if (textareaRef.current) {
      return textareaRef.current.value;
    }
    return ydoc.getText("monaco").toString();
  };

  const copyEntirePad = () => {
    const now = Date.now();
    // Guard against multiple rapid keydown / command triggers
    if (now - lastCopyTimestampRef.current < 1000) {
      return;
    }
    lastCopyTimestampRef.current = now;
    const text = getFullDocumentText();
    copyTextToClipboard(text, "Entire pad copied to clipboard! (Ctrl+D)");
  };

  // Expose imperative handle for toolbar buttons
  useImperativeHandle(ref, () => ({
    selectAll: () => {
      if (isMobile && textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.select();
      } else if (editorRef.current) {
        const model = editorRef.current.getModel();
        if (model) {
          editorRef.current.setSelection(model.getFullModelRange());
          editorRef.current.focus();
        }
      }
      toast("All text selected", "info");
    },
    copy: () => {
      let textToCopy = "";
      if (isMobile && textareaRef.current) {
        const start = textareaRef.current.selectionStart;
        const end = textareaRef.current.selectionEnd;
        if (start !== end) {
          textToCopy = textareaRef.current.value.substring(start, end);
        } else {
          textToCopy = textareaRef.current.value;
        }
      } else if (editorRef.current) {
        const sel = editorRef.current.getSelection();
        if (sel && !sel.isEmpty()) {
          textToCopy = editorRef.current.getModel()?.getValueInRange(sel) || "";
        } else {
          textToCopy = editorRef.current.getValue();
        }
      }
      if (textToCopy) {
        copyTextToClipboard(textToCopy, "Copied to clipboard!");
      }
    },
    copyAll: () => {
      copyEntirePad();
    },
    paste: async () => {
      try {
        const clip = await navigator.clipboard.readText();
        if (!clip) return;
        if (isMobile && textareaRef.current) {
          const start = textareaRef.current.selectionStart;
          const end = textareaRef.current.selectionEnd;
          const oldVal = textareaRef.current.value;
          const newVal = oldVal.substring(0, start) + clip + oldVal.substring(end);
          setMobileText(newVal);
          const ytext = ydoc.getText("monaco");
          applySplice(ytext, newVal);
          setTimeout(() => {
            textareaRef.current?.setSelectionRange(start + clip.length, start + clip.length);
            textareaRef.current?.focus();
          }, 10);
        } else if (editorRef.current) {
          const sel = editorRef.current.getSelection();
          editorRef.current.executeEdits('paste', [{ range: sel, text: clip }]);
          editorRef.current.focus();
        }
        toast("Pasted from clipboard!", "success");
      } catch (e) {
        toast("Clipboard access denied or unsupported", "error");
      }
    },
    toggleFind: () => {
      setIsFindOpen((prev) => {
        const next = !prev;
        if (next) {
          setTimeout(() => searchInputRef.current?.focus(), 60);
        }
        return next;
      });
    },
    transformText: (mode: "format-json" | "sort-lines" | "dedupe-lines" | "trim-lines") => {
      const ytext = ydoc.getText("monaco");
      const current = isMobile ? mobileText : (editorRef.current?.getValue() ?? ytext.toString());
      if (!current.trim()) {
        toast("Editor is empty", "info");
        return;
      }

      let next = current;
      if (mode === "format-json") {
        try {
          next = JSON.stringify(JSON.parse(current), null, 2);
          toast("JSON formatted!", "success");
        } catch {
          toast("Invalid JSON — couldn't format", "error");
          return;
        }
      } else if (mode === "sort-lines") {
        next = current.split(/\r?\n/).sort((a: string, b: string) => a.localeCompare(b)).join("\n");
        toast("Lines sorted A→Z!", "success");
      } else if (mode === "dedupe-lines") {
        const seen = new Set<string>();
        next = current
          .split(/\r?\n/)
          .filter((line: string) => {
            if (seen.has(line)) return false;
            seen.add(line);
            return true;
          })
          .join("\n");
        toast("Duplicate lines removed!", "success");
      } else if (mode === "trim-lines") {
        next = current
          .split(/\r?\n/)
          .map((l: string) => l.trimEnd())
          .filter((l: string, idx: number, arr: string[]) => l !== "" || (idx > 0 && arr[idx - 1] !== ""))
          .join("\n")
          .trim();
        toast("Whitespace trimmed!", "success");
      }

      if (isMobile) {
        setMobileText(next);
      } else if (editorRef.current) {
        const model = editorRef.current.getModel();
        if (model) {
          editorRef.current.executeEdits("transform", [
            { range: model.getFullModelRange(), text: next }
          ]);
        }
      }
      applySplice(ytext, next);
      reportStats(next);
    }
  }));

  // Register custom Monaco themes
  const registerThemes = (monacoInstance: any) => {
    if (!monacoInstance) return;
    monacoInstance.editor.defineTheme('padX-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: '', foreground: 'ffffff' },
        { token: 'text', foreground: 'ffffff' },
        { token: 'keyword', foreground: 'f472b6' },
        { token: 'string', foreground: 'e2e8f0' },
        { token: 'number', foreground: '38bdf8' },
        { token: 'comment', foreground: '94a3b8' },
        { token: 'type', foreground: 'a78bfa' },
        { token: 'function', foreground: '60a5fa' },
        { token: 'variable', foreground: 'ffffff' },
      ],
      colors: {
        'editor.background': '#070b14',
        'editor.foreground': '#ffffff',
        'editorGutter.background': '#070b14',
        'editorLineNumber.foreground': 'rgba(255, 255, 255, 0.4)',
        'editorLineNumber.activeForeground': '#ffffff',
        'editorCursor.foreground': '#ffffff',
        'editor.selectionBackground': 'rgba(255, 255, 255, 0.28)',
        'editor.inactiveSelectionBackground': 'rgba(255, 255, 255, 0.16)',
        'editor.selectionHighlightBackground': 'rgba(255, 255, 255, 0.2)',
        'editor.lineHighlightBackground': '#00000000',
        'editor.lineHighlightBorder': '#00000000',
        'editorOverviewRuler.border': '#00000000',
        'focusBorder': '#00000000',
        'editor.focusBorder': '#00000000',
        'editorWidget.border': 'rgba(255, 255, 255, 0.15)',
        'editorWidget.background': '#070b14',
      }
    });
    monacoInstance.editor.defineTheme('padX-light', {
      base: 'vs',
      inherit: true,
      rules: [
        { token: '', foreground: '0f172a' },
        { token: 'text', foreground: '0f172a' },
        { token: 'keyword', foreground: 'c026d3' },
        { token: 'string', foreground: '059669' },
        { token: 'number', foreground: '0284c7' },
        { token: 'comment', foreground: '64748b' },
        { token: 'type', foreground: '7c3aed' },
        { token: 'function', foreground: '2563eb' },
        { token: 'variable', foreground: '0f172a' },
      ],
      colors: {
        'editor.background': '#ffffff',
        'editor.foreground': '#0f172a',
        'editorGutter.background': '#ffffff',
        'editorLineNumber.foreground': 'rgba(15, 23, 42, 0.45)',
        'editorLineNumber.activeForeground': '#0f172a',
        'editorCursor.foreground': '#0f172a',
        'editor.selectionBackground': 'rgba(15, 23, 42, 0.16)',
        'editor.inactiveSelectionBackground': 'rgba(15, 23, 42, 0.08)',
        'editor.selectionHighlightBackground': 'rgba(15, 23, 42, 0.12)',
        'editor.lineHighlightBackground': '#00000000',
        'editor.lineHighlightBorder': '#00000000',
        'editorOverviewRuler.border': '#00000000',
        'focusBorder': '#00000000',
        'editor.focusBorder': '#00000000',
        'editorWidget.border': 'rgba(0, 0, 0, 0.1)',
        'editorWidget.background': '#ffffff',
      }
    });
    defineMonacoThemes(monacoInstance);
  };

  useEffect(() => {
    if (monaco) {
      registerThemes(monaco);
    }
  }, [monaco]);

  const customThemes = ['amoled', 'nord', 'dracula', 'solarized', 'catppuccin', 'cyberpunk', 'glass'];
  const monacoTheme = editorTheme === 'light' ? 'padX-light' : customThemes.includes(theme) ? theme : 'padX-dark';

  useEffect(() => {
    if (monaco) {
      monaco.editor.setTheme(monacoTheme);
    }
  }, [monacoTheme, monaco]);

  // Synchronize language syntax dynamically
  useEffect(() => {
    if (editorRef.current && monaco) {
      const model = editorRef.current.getModel();
      if (model) {
        const lang = language === 'plaintext' ? 'text' : language;
        monaco.editor.setModelLanguage(model, lang);
      }
    }
  }, [language, monaco]);

  // Global Ctrl+F / Cmd+F, Ctrl+D / Cmd+D & Escape handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setIsFindOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 60);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        e.stopPropagation();
        copyEntirePad();
      } else if (e.key === 'Escape' && isFindOpen) {
        setIsFindOpen(false);
        if (editorRef.current) editorRef.current.focus();
        else if (textareaRef.current) textareaRef.current.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFindOpen]);

  useEffect(() => {
    if (initialText) {
      reportStats(initialText);
    }
  }, [initialText]);

  // Find logic for Monaco Editor
  const handleFind = (term: string, forward = true) => {
    if (!editorRef.current || !term) {
      setMatchesCount(0);
      setCurrentMatchIndex(0);
      return;
    }
    const editor = editorRef.current;
    const model = editor.getModel();
    if (!model) return;
    const matches = model.findMatches(term, false, false, false, null, true, 2000);
    setMatchesCount(matches.length);

    if (matches.length === 0) {
      setCurrentMatchIndex(0);
      return;
    }

    const nextIndex = forward
      ? (currentMatchIndex + 1) % matches.length
      : (currentMatchIndex - 1 + matches.length) % matches.length;
    setCurrentMatchIndex(nextIndex);
    editor.setSelection(matches[nextIndex].range);
    editor.revealRangeInCenter(matches[nextIndex].range);
  };

  const handleReplace = () => {
    if (!editorRef.current || !searchTerm) return;
    const editor = editorRef.current;
    const model = editor.getModel();
    if (!model) return;
    const matches = model.findMatches(searchTerm, false, false, false, null, true, 2000);
    if (matches.length === 0) return;
    const match = matches[currentMatchIndex] || matches[0];
    editor.executeEdits('find-replace', [{ range: match.range, text: replaceTerm }]);
    handleFind(searchTerm, true);
  };

  const handleReplaceAll = () => {
    if (!editorRef.current || !searchTerm) return;
    const editor = editorRef.current;
    const model = editor.getModel();
    if (!model) return;
    const matches = model.findMatches(searchTerm, false, false, false, null, true, 2000);
    if (matches.length === 0) return;
    const edits = matches.map((m: any) => ({ range: m.range, text: replaceTerm }));
    editor.executeEdits('find-replace', edits);
    toast(`Replaced ${matches.length} occurrences`, "success");
    handleFind(searchTerm, true);
  };

  // Find & Replace logic for mobile textarea
  const handleMobileFind = (term: string, forward = true) => {
    if (!textareaRef.current || !term) {
      setMatchesCount(0);
      return;
    }
    const val = textareaRef.current.value.toLowerCase();
    const lowerTerm = term.toLowerCase();
    const indices: number[] = [];
    let pos = 0;
    while ((pos = val.indexOf(lowerTerm, pos)) !== -1) {
      indices.push(pos);
      pos += lowerTerm.length;
    }
    setMatchesCount(indices.length);
    if (indices.length === 0) return;
    const nextIdx = forward
      ? (currentMatchIndex + 1) % indices.length
      : (currentMatchIndex - 1 + indices.length) % indices.length;
    setCurrentMatchIndex(nextIdx);
    const targetPos = indices[nextIdx];
    textareaRef.current.setSelectionRange(targetPos, targetPos + term.length);
    textareaRef.current.focus();
  };

  const handleMobileReplace = (all = false) => {
    if (!textareaRef.current || !searchTerm) return;
    const val = textareaRef.current.value;
    let newVal = val;
    if (all) {
      newVal = val.split(searchTerm).join(replaceTerm);
      toast("Replaced all occurrences", "success");
    } else {
      const selStart = textareaRef.current.selectionStart;
      const selEnd = textareaRef.current.selectionEnd;
      if (selStart !== selEnd && val.substring(selStart, selEnd) === searchTerm) {
        newVal = val.substring(0, selStart) + replaceTerm + val.substring(selEnd);
      } else {
        const idx = val.indexOf(searchTerm);
        if (idx !== -1) {
          newVal = val.substring(0, idx) + replaceTerm + val.substring(idx + searchTerm.length);
        }
      }
    }
    setMobileText(newVal);
    const ytext = ydoc.getText("monaco");
    applySplice(ytext, newVal);
  };

  const uploadClipboardImage = async (rawFile: File) => {
    try {
      toast("Uploading pasted screenshot to Files...", "info");
      const file = await compressImageFile(rawFile);
      const ext = file.type.split("/")[1] || "png";
      const fileName = rawFile.name && rawFile.name !== "image.png"
        ? file.name
        : `screenshot-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.${ext}`;
      const fileId = Math.random().toString(36).substring(2, 15);

      if (file.size <= CHUNK_SIZE) {
        const buf = await file.arrayBuffer();
        const b64 = uint8ToBase64(new Uint8Array(buf));
        const metadata: FileMetadata = {
          fileId,
          padId: slug,
          fileName,
          fileType: file.type || "image/png",
          fileSize: file.size,
          uploadedAt: new Date().toISOString(),
          storagePath: "firestore-inline",
          downloadUrl: `data:${file.type || "image/png"};base64,${b64}`,
          isEncrypted: false,
          isBurnAfterRead: false,
          totalViews: 0,
          totalDownloads: 0,
        };
        await withRetry(() => setDoc(doc(db, "files", fileId), metadata));
      } else {
        const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
        const metadata: FileMetadata = {
          fileId,
          padId: slug,
          fileName,
          fileType: file.type || "image/png",
          fileSize: file.size,
          uploadedAt: new Date().toISOString(),
          storagePath: "firestore-chunked",
          downloadUrl: "",
          isEncrypted: false,
          isBurnAfterRead: false,
          totalViews: 0,
          totalDownloads: 0,
          chunkCount: totalChunks,
        };
        for (let i = 0; i < totalChunks; i++) {
          const chunkBlob = file.slice(i * CHUNK_SIZE, Math.min((i + 1) * CHUNK_SIZE, file.size));
          const b64 = uint8ToBase64(new Uint8Array(await chunkBlob.arrayBuffer()));
          await withRetry(() => setDoc(doc(db, "files", fileId, "chunks", i.toString()), { data: b64 }));
        }
        await withRetry(() => setDoc(doc(db, "files", fileId), metadata));
      }

      const marker = `[Image: ${fileName}]`;
      if (isMobile && textareaRef.current) {
        const start = textareaRef.current.selectionStart;
        const end = textareaRef.current.selectionEnd;
        const oldVal = textareaRef.current.value;
        const newVal = oldVal.substring(0, start) + marker + oldVal.substring(end);
        setMobileText(newVal);
        applySplice(ydoc.getText("monaco"), newVal);
      } else if (editorRef.current) {
        const sel = editorRef.current.getSelection();
        editorRef.current.executeEdits("paste-image", [{ range: sel, text: marker }]);
      }
      toast(`Uploaded "${fileName}" to Files!`, "success");
    } catch {
      toast("Failed to upload pasted image.", "error");
    }
  };

  useEffect(() => {
    let webrtcProvider: WebrtcProvider | null = null;
    let observer: (event: Y.YTextEvent, transaction: Y.Transaction) => void;
    let timeout: NodeJS.Timeout;
    let isMounted = true;

    const setupSync = async () => {
      const password = isLocked ? sessionStorage.getItem(`padx-key-${slug}`) : null;
      const roomName = await hashRoomName(slug, password);

      if (!isMounted) return;

      webrtcProvider = new WebrtcProvider(roomName, ydoc, {
        signaling: ['wss://signaling.yjs.dev', 'wss://y-webrtc-signaling-eu.herokuapp.com']
      });

      webrtcProvider.awareness.setLocalStateField('user', {
        name: 'Anonymous Ghost',
        color: getRandomColor(),
      });

      webrtcProvider.awareness.on('change', () => {
        if (webrtcProvider && isMounted) {
          const states = Array.from(webrtcProvider.awareness.getStates().entries());
          const activeUsers = states.map(([, s]) => s.user).filter(Boolean);
          onUsersChange?.(activeUsers);
          const anyTyping = states.some(([, s]) => Boolean(s.typing));
          onTypingChange?.(anyTyping);
        }
      });

      if (isMounted) setProvider(webrtcProvider);

      const ytext = ydoc.getText("monaco");
      let typingTimeout: ReturnType<typeof setTimeout> | null = null;
      const onLocalType = (event: Y.YTextEvent) => {
        if (!event.transaction.local || !isMounted || !webrtcProvider) return;
        webrtcProvider.awareness.setLocalStateField('typing', true);
        if (typingTimeout) clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => {
          if (isMounted && webrtcProvider) webrtcProvider.awareness.setLocalStateField('typing', false);
        }, 1800);
      };
      ytext.observe(onLocalType);

      if (!initRef.current) {
        if (initialText) {
          if (ytext.toString() === "") ytext.insert(0, initialText);
          setMobileText(initialText);
          reportStats(initialText);
          initRef.current = true;
          onStatusChange?.("Synced");
        } else {
          try {
            const snap = await getDoc(doc(db, isDecoyMode ? "padSettings" : "notes", slug));
            if (snap.exists() && ytext.toString() === "") {
              let content = isDecoyMode ? snap.data().decoyContent : snap.data().content;
              if (content) {
                if (isLocked && password) {
                  try {
                    content = await decryptText(content, password);
                  } catch (e) {
                    console.warn("Failed to decrypt, treating as plaintext (migration fallback).");
                  }
                }
                ytext.insert(0, content);
                setMobileText(content);
                reportStats(content);
              } else {
                const localBackup = !isBurned && !isDecoyMode ? localStorage.getItem(`padx_backup_${slug}`) : null;
                if (localBackup) {
                  ytext.insert(0, localBackup);
                  setMobileText(localBackup);
                  reportStats(localBackup);
                  toast("Restored unsaved local backup", "info");
                } else {
                  reportStats("");
                }
              }
            } else if (ytext.toString() === "") {
              const localBackup = !isBurned && !isDecoyMode ? localStorage.getItem(`padx_backup_${slug}`) : null;
              if (localBackup) {
                ytext.insert(0, localBackup);
                setMobileText(localBackup);
                reportStats(localBackup);
                toast("Restored unsaved local backup", "info");
              } else {
                reportStats("");
              }
            } else {
              reportStats(ytext.toString());
            }
          } catch (err) {
            console.error("Failed to load pad content", err);
            const localBackup = !isBurned && !isDecoyMode ? localStorage.getItem(`padx_backup_${slug}`) : null;
            if (localBackup && ytext.toString() === "") {
              ytext.insert(0, localBackup);
              setMobileText(localBackup);
              reportStats(localBackup);
              toast("Offline mode: loaded local backup", "info");
            }
          } finally {
            initRef.current = true;
            onStatusChange?.("Synced");
          }
        }
      }

      observer = (event: Y.YTextEvent, transaction: Y.Transaction) => {
        const currentText = ytext.toString();
        reportStats(currentText);
        setMobileText(currentText);

        if (transaction.local && !isBurned) {
          if (!initRef.current) return;

          if (!isDecoyMode) {
            try {
              localStorage.setItem(`padx_backup_${slug}`, currentText);
            } catch {}
          }

          onStatusChange?.("Saving...");

          if (!sessionStorage.getItem(`snapshot-${slug}`)) {
            sessionStorage.setItem(`snapshot-${slug}`, 'true');
            (async () => {
              try {
                const saveText = isLocked && password ? await encryptText(currentText, password) : currentText;
                await setDoc(doc(db, "padVersions", slug, "snapshots", Date.now().toString()), {
                  text: saveText,
                  createdAt: new Date().toISOString(),
                  auto: true
                });
              } catch (e) {
                console.error("Snapshot error:", e);
              }
            })();
          }

          clearTimeout(timeout);
          timeout = setTimeout(async () => {
            try {
              let saveText = currentText;
              if (isLocked && password) {
                saveText = await encryptText(currentText, password);
              }

              if (isDecoyMode) {
                const settingsSnap = await getDoc(doc(db, "padSettings", slug));
                if (settingsSnap.exists()) {
                  await setDoc(doc(db, "padSettings", slug), {
                    ...settingsSnap.data(),
                    decoyContent: saveText
                  });
                }
              } else {
                await setDoc(doc(db, "notes", slug), { content: saveText, updatedAt: new Date().toISOString() });
              }
              onStatusChange?.("Synced");
              toast("Pad Auto-Saved", "success");
            } catch (err: any) {
              onStatusChange?.("Sync Error");
              console.error("Auto-save sync error:", err);
              toast("Sync Error: " + (err?.message || "Unknown error"), "error");
            }
          }, 750);
        }
      };

      ytext.observe(observer);
    };

    setupSync();

    return () => {
      isMounted = false;
      const ytext = ydoc.getText("monaco");
      if (observer) ytext.unobserve(observer);
      if (webrtcProvider) webrtcProvider.destroy();
      if (bindingRef.current) bindingRef.current.destroy();
      clearTimeout(timeout);
    };
  }, [slug, isDecoyMode, isBurned, isLocked]);

  const handleEditorDidMount = (editor: any, monacoInstance: any) => {
    editorRef.current = editor;

    // Report stats immediately upon mount with current editor model content
    const model = editor.getModel();
    if (model) {
      reportStats(model.getValue());
      editor.onDidChangeModelContent(() => {
        reportStats(editor.getValue());
      });
    }

    // Bind Ctrl+F inside Monaco
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyF, () => {
      setIsFindOpen(true);
      setTimeout(() => searchInputRef.current?.focus(), 60);
    });

    // Bind Ctrl+D inside Monaco to copy entire pad text
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyD, () => {
      copyEntirePad();
    });

    // Auto-upload pasted screenshots in Monaco
    const domNode = editor.getDomNode();
    if (domNode) {
      domNode.addEventListener("paste", (e: ClipboardEvent) => {
        const items = e.clipboardData?.items;
        if (!items) return;
        for (let i = 0; i < items.length; i++) {
          if (items[i].type.startsWith("image/")) {
            const file = items[i].getAsFile();
            if (file) {
              e.preventDefault();
              e.stopPropagation();
              uploadClipboardImage(file);
              break;
            }
          }
        }
      });
    }

    if (provider) {
      const ytext = ydoc.getText("monaco");
      if (bindingRef.current) bindingRef.current.destroy();
      bindingRef.current = new MonacoBinding(ytext, editor.getModel(), new Set([editor]), provider.awareness);
    }
  };

  // Re-bind Monaco when provider becomes available asynchronously
  useEffect(() => {
    if (!editorRef.current || !provider) return;

    const ytext = ydoc.getText("monaco");
    const model = editorRef.current.getModel();
    if (!model) return;

    if (bindingRef.current) {
      bindingRef.current.destroy();
    }

    bindingRef.current = new MonacoBinding(
      ytext,
      model,
      new Set([editorRef.current]),
      provider.awareness
    );

    // Initial content and stats synchronization
    const initialContent = model.getValue() || ytext.toString();
    if (!model.getValue() && ytext.toString()) {
      model.setValue(ytext.toString());
    }
    reportStats(initialContent);

    // Live listener on Monaco model changes to guarantee instant stats update
    const disposable = editorRef.current.onDidChangeModelContent(() => {
      reportStats(editorRef.current.getValue());
    });

    return () => {
      disposable.dispose();
      if (bindingRef.current) {
        bindingRef.current.destroy();
        bindingRef.current = null;
      }
    };
  }, [provider, ydoc]);

  const mappedLanguage = language === 'plaintext' ? 'text' : language;

  let activeFontFamily = codeFont || "'JetBrains Mono', 'Fira Code', 'Cascadia Code', Menlo, Monaco, Consolas, monospace";
  let activeFontSize = fontSize && fontSize >= 18 ? fontSize : 20;
  let activeLineHeight = Math.round(activeFontSize * 1.65);

  if (customization) {
    if (customization.font === 'serif') activeFontFamily = 'ui-serif, Georgia, serif';
    else if (customization.font === 'mono') activeFontFamily = "'JetBrains Mono', 'Fira Code', ui-monospace, monospace";
    else if (customization.font === 'cursive') activeFontFamily = 'cursive';

    if (customization.fontSize === 'small') activeFontSize = 16;
    else if (customization.fontSize === 'medium' || customization.fontSize === 'default') activeFontSize = 20;
    else if (customization.fontSize === 'large') activeFontSize = 22;
    else if (customization.fontSize === 'xl') activeFontSize = 26;

    activeLineHeight = Math.round(activeFontSize * 1.65);
  }

  useEffect(() => {
    if (editorRef.current) {
      editorRef.current.updateOptions({
        fontFamily: activeFontFamily,
        fontSize: activeFontSize,
        lineHeight: activeLineHeight,
        letterSpacing: letterSpacing,
        minimap: { enabled: minimap },
        wordWrap: wordWrap ? "on" : "off",
        lineNumbers: "on",
        lineDecorationsWidth: 20,
        lineNumbersMinChars: 4,
        glyphMargin: false,
        folding: false,
        renderLineHighlight: "none",
        renderLineHighlightOnlyWhenFocus: false,
        selectionHighlight: false,
        occurrencesHighlight: "off",
        matchBrackets: "never",
        contextmenu: false,
        dragAndDrop: false,
        quickSuggestions: false,
        parameterHints: { enabled: false },
        hover: { enabled: false },
        links: false,
        overviewRulerBorder: false,
        overviewRulerLanes: 0,
        hideCursorInOverviewRuler: true,
        renderWhitespace: "none",
        stickyScroll: { enabled: false },
        scrollbar: {
          verticalScrollbarSize: 6,
          horizontalScrollbarSize: 6,
          useShadows: false,
        }
      });
    }
  }, [activeFontFamily, activeFontSize, activeLineHeight, letterSpacing, minimap, wordWrap]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOffline(!navigator.onLine);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const checkMobile = () => {
      const isTouch = typeof window !== 'undefined' && (
        'ontouchstart' in window ||
        (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
        (window.matchMedia && window.matchMedia('(pointer: coarse)').matches)
      );
      const isNarrow = window.innerWidth < 768;
      const hasFinePointer = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: fine)').matches;
      setIsMobile(isNarrow || (Boolean(isTouch) && !hasFinePointer));
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  if (!provider) return <div className="animate-pulse flex-1 bg-gray-100 dark:bg-gray-800 rounded-xl" />;

  return (
    <div
      className={`w-full flex-1 flex flex-col custom-monaco-wrapper relative transition-all duration-300 rounded-2xl overflow-hidden ${
        editorTheme === 'light'
          ? 'editor-theme-light bg-white text-slate-900 shadow-md'
          : 'editor-theme-dark bg-[#070b14] text-white'
      }`}
    >
      {isOffline && (
        <div className="absolute top-2 right-2 z-50 glass-frosted text-yellow-500 rounded-full px-3 py-1 flex items-center gap-2 text-xs font-semibold shadow-md backdrop-blur-md">
          <WifiOff size={14} />
          Offline - Saving Locally
        </div>
      )}

      {/* Floating Find & Replace Bar */}
      {isFindOpen && (
        <div className={`absolute top-3 right-3 z-30 flex flex-col gap-2 p-3 rounded-2xl backdrop-blur-2xl border shadow-2xl animate-in fade-in slide-in-from-top-2 duration-150 w-[90vw] sm:w-[360px] ${
          editorTheme === 'light'
            ? 'bg-white/95 border-slate-300 text-slate-900 shadow-[0_15px_40px_rgba(0,0,0,0.15)]'
            : 'glass-frosted border-white/20 text-white shadow-[0_20px_50px_rgba(0,0,0,0.7)]'
        }`}>
          {/* Search Row */}
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 flex items-center">
              <Search size={14} className="absolute left-2.5 text-gray-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  if (isMobile) handleMobileFind(e.target.value);
                  else handleFind(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (e.shiftKey) {
                      if (isMobile) handleMobileFind(searchTerm, false);
                      else handleFind(searchTerm, false);
                    } else {
                      if (isMobile) handleMobileFind(searchTerm, true);
                      else handleFind(searchTerm, true);
                    }
                  }
                }}
                placeholder="Find in note..."
                className={`w-full pl-8 pr-16 py-1.5 rounded-xl border text-xs focus:outline-none transition-colors ${
                  editorTheme === 'light'
                    ? 'bg-slate-100 text-slate-900 border-slate-300 focus:border-slate-500 placeholder:text-slate-400'
                    : 'bg-black/40 text-white border-white/10 focus:border-white/30 placeholder:text-gray-500'
                }`}
              />
              <span className="absolute right-2 text-[10px] font-mono text-gray-400">
                {matchesCount > 0 ? `${currentMatchIndex + 1}/${matchesCount}` : searchTerm ? "0/0" : ""}
              </span>
            </div>

            {/* Prev match */}
            <button
              onClick={() => (isMobile ? handleMobileFind(searchTerm, false) : handleFind(searchTerm, false))}
              disabled={matchesCount === 0}
              className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
              title="Previous Match (Shift+Enter)"
            >
              <ArrowUp size={14} />
            </button>

            {/* Next match */}
            <button
              onClick={() => (isMobile ? handleMobileFind(searchTerm, true) : handleFind(searchTerm, true))}
              disabled={matchesCount === 0}
              className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
              title="Next Match (Enter)"
            >
              <ArrowDown size={14} />
            </button>

            {/* Toggle Replace */}
            <button
              onClick={() => setShowReplace(!showReplace)}
              className={`p-1.5 rounded-lg text-xs transition-colors ${
                showReplace
                  ? editorTheme === 'light'
                    ? 'bg-slate-200 text-slate-900'
                    : 'bg-white/20 text-white'
                  : 'hover:bg-black/10 dark:hover:bg-white/10 text-gray-400'
              }`}
              title="Toggle Replace"
            >
              <Replace size={14} />
            </button>

            {/* Close */}
            <button
              onClick={() => setIsFindOpen(false)}
              className="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-gray-400 hover:text-foreground"
              title="Close (Esc)"
            >
              <X size={14} />
            </button>
          </div>

          {/* Replace Row */}
          {showReplace && (
            <div className={`flex items-center gap-1.5 pt-1.5 border-t ${editorTheme === 'light' ? 'border-slate-200' : 'border-white/10'}`}>
              <input
                type="text"
                value={replaceTerm}
                onChange={(e) => setReplaceTerm(e.target.value)}
                placeholder="Replace with..."
                className={`flex-1 px-2.5 py-1.5 rounded-xl border text-xs focus:outline-none ${
                  editorTheme === 'light'
                    ? 'bg-slate-100 text-slate-900 border-slate-300 focus:border-slate-500 placeholder:text-slate-400'
                    : 'bg-black/40 text-white border-white/10 focus:border-white/30 placeholder:text-gray-500'
                }`}
              />
              <button
                onClick={() => (isMobile ? handleMobileReplace(false) : handleReplace())}
                disabled={matchesCount === 0}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border disabled:opacity-30 transition-all ${
                  editorTheme === 'light'
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-900 border-slate-300'
                    : 'glass-clear hover:glass-frosted text-white border-white/20'
                }`}
              >
                Replace
              </button>
              <button
                onClick={() => (isMobile ? handleMobileReplace(true) : handleReplaceAll())}
                disabled={matchesCount === 0}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold shadow-sm disabled:opacity-30 transition-all ${
                  editorTheme === 'light'
                    ? 'bg-slate-900 text-white hover:bg-slate-800'
                    : 'bg-white text-black hover:bg-gray-200'
                }`}
              >
                All
              </button>
            </div>
          )}
        </div>
      )}

      {/* Editor Surface */}
      {isMobile ? (
        <textarea
          ref={textareaRef}
          readOnly={isBurned}
          onPaste={(e) => {
            const items = e.clipboardData?.items;
            if (!items) return;
            for (let i = 0; i < items.length; i++) {
              if (items[i].type.startsWith("image/")) {
                const file = items[i].getAsFile();
                if (file) {
                  e.preventDefault();
                  uploadClipboardImage(file);
                  break;
                }
              }
            }
          }}
          className={`w-full h-full flex-1 resize-none outline-none p-4 transition-colors select-text ${
            editorTheme === 'light'
              ? 'bg-white text-slate-900 selection:bg-slate-300 selection:text-slate-950'
              : 'bg-[#070b14] text-white selection:bg-white/28 selection:text-white'
          }`}
          style={{
            fontFamily: activeFontFamily,
            fontSize: activeFontSize,
            lineHeight: `${activeLineHeight}px`,
            letterSpacing: letterSpacing,
            touchAction: 'manipulation',
            WebkitUserSelect: 'text',
            userSelect: 'text'
          }}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          value={mobileText}
          onChange={(e) => {
            if (isBurned) return;
            const val = e.target.value;
            setMobileText(val);
            reportStats(val);
            const ytext = ydoc.getText("monaco");
            applySplice(ytext, val);
          }}
          placeholder="Start typing..."
        />
      ) : (
        <Editor
          beforeMount={registerThemes}
          height="100%"
          language={mappedLanguage}
          theme={monacoTheme}
          loading={<EditorSkeleton />}
          onMount={handleEditorDidMount}
          options={{
            readOnly: isBurned,
            fontFamily: activeFontFamily,
            fontSize: activeFontSize,
            lineHeight: activeLineHeight,
            letterSpacing: letterSpacing,
            minimap: { enabled: minimap },
            wordWrap: wordWrap ? "on" : "off",
            lineNumbers: "on",
            lineDecorationsWidth: 20,
            lineNumbersMinChars: 4,
            glyphMargin: false,
            folding: false,
            renderLineHighlight: "none",
            renderLineHighlightOnlyWhenFocus: false,
            selectionHighlight: false,
            occurrencesHighlight: "off",
            matchBrackets: "never",
            contextmenu: false,
            dragAndDrop: false,
            quickSuggestions: false,
            parameterHints: { enabled: false },
            hover: { enabled: false },
            links: false,
            overviewRulerBorder: false,
            overviewRulerLanes: 0,
            hideCursorInOverviewRuler: true,
            renderWhitespace: "none",
            bracketPairColorization: { enabled: true },
            autoClosingBrackets: "always",
            cursorBlinking: "smooth",
            smoothScrolling: true,
            stickyScroll: { enabled: false },
            padding: { top: 20, bottom: 20 },
            fixedOverflowWidgets: true,
            scrollbar: {
              verticalScrollbarSize: 6,
              horizontalScrollbarSize: 6,
              useShadows: false,
            }
          }}
          className="w-full h-full rounded-b-xl overflow-hidden"
        />
      )}
    </div>
  );
});

export default CollaborativeEditor;
