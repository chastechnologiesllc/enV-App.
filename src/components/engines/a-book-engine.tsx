import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ABookPdfViewer } from "@/components/engines/a-book-pdf-viewer";
import { ABookCover } from "@/components/engines/a-book-cover";
import { ABookRail } from "@/components/engines/a-book-rail";
import { extractPdfTextLocally, extractSelectedPdfTextLocally } from "@/lib/a-book/pdf-reader";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { useToolExecutionTelemetry } from "@/components/tools/tool-execution-context";
import { Button } from "@/components/ui/button";
import { FileDropzone } from "@/components/tools/file-dropzone";
import {
  addAttachments,
  createNote,
  getLocalStorageStatus,
  getABookStorageNotice,
  deleteAttachment,
  listAttachments,
  listNotes,
  importLocalLibrary,
  listRevisions,
  permanentlyDeleteNote,
  restoreNote,
  restoreRevision,
  saveNote,
  setABookLocalProfile,
  setNoteArchived,
  trashNote,
  type ABookAttachment,
  type ABookStorageNotice,
  type ABookNote,
  type ABookRevision,
} from "@/lib/a-book/local-store";
import { parsePageRanges, pdfDownload, zipDownload } from "@/lib/a-book/pdf";
import {
  extractPdfPagesInWorker,
  extractSelectedPdfsInWorker,
  inspectPdfInWorker,
  mergePdfsInWorker,
  rotateSelectedPdfsInWorker,
  splitPdfIntoZipInWorker,
  splitSelectedPdfsIntoZipInWorker,
} from "@/lib/a-book/pdf-worker-client";
import { createABookArchive, parseABookLegacyNotesJson, readABookArchive } from "@/lib/a-book/archive";
import {
  DEFAULT_READING_PREFS,
  appendQuote,
  blocksToPlainText,
  buildAnnotationsMarkdown,
  countAnnotations,
  loadReadingPosition,
  loadReadingPrefs,
  parseBlocks,
  quoteMarkdown,
  readingPrefsStyle,
  saveReadingPosition,
  saveReadingPrefs,
  toggleHighlight,
  type ReadingMode,
  type ReadingPrefs,
} from "@/lib/a-book/reading";
import { speechSupported, startSpeaking, stopSpeaking } from "@/lib/a-book/speech";
import { ABookReadingBar } from "@/components/engines/a-book-reading-bar";
import { ABookReadingView } from "@/components/engines/a-book-reading-view";
import "./a-book-book.css";

// Reading preferences and the last-read position are small per-device settings, never note content.
function readingStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
}

function localDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function safeName(value: string) {
  return value.trim().replace(/[^a-z0-9._-]+/gi, "-").replace(/^-+|-+$/g, "") || "note";
}

function formatDate(timestamp: number) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
}

function escapeRegExp(value: string): string {
  const special = new Set([".", "*", "+", "?", "^", "$", "{", "}", "(", ")", "|", "[", "]", "\\"]);
  return [...value].map((character) => special.has(character) ? "\\" + character : character).join("");
}

function countTextMatches(value: string, query: string): number {
  const term = query.trim();
  if (!term) return 0;
  return value.match(new RegExp(escapeRegExp(term), "gi"))?.length ?? 0;
}

function renderPdfTextMatches(value: string, query: string) {
  const term = query.trim();
  if (!term) return value;
  return value.split(new RegExp("(" + escapeRegExp(term) + ")", "gi")).map((part, index) =>
    index % 2 === 1
      ? <mark key={index} className="rounded bg-amber-300/70 px-0.5 text-inherit dark:bg-amber-400/30">{part}</mark>
      : <span key={index}>{part}</span>,
  );
}

function noteFingerprint(note: ABookNote): string {
  return JSON.stringify([
    note.id, note.title, note.body, note.notebook, note.tags,
    note.pinned, note.archived, note.deletedAt,
  ]);
}

export function ABookEngine() {
  const telemetry = useToolExecutionTelemetry();
  const [notes, setNotes] = useState<ABookNote[]>([]);
  const [current, setCurrent] = useState<ABookNote | null>(null);
  const [attachments, setAttachments] = useState<ABookAttachment[]>([]);
  const [revisions, setRevisions] = useState<ABookRevision[]>([]);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<"notes" | "editor">("notes");
  const [showWelcome, setShowWelcome] = useState(true);
  const [noteMenu, setNoteMenu] = useState<ABookNote | null>(null);
  const [editorPanel, setEditorPanel] = useState<"attachments" | "revisions" | null>(null);
  const longPressTimer = useRef<number | undefined>(undefined);
  const [storageMessage, setStorageMessage] = useState("");
  const [storageNotice, setStorageNotice] = useState<ABookStorageNotice>(null);
  const [error, setError] = useState("");
  const [pdfInfo, setPdfInfo] = useState("");
  const [pdfText, setPdfText] = useState("");
  const [pdfTextSearch, setPdfTextSearch] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const pdfAbortController = useRef<AbortController | null>(null);
  const [selectedPdfs, setSelectedPdfs] = useState<string[]>([]);
  const [pageRange, setPageRange] = useState("1");
  const [splitRanges, setSplitRanges] = useState("1-3;4-6");
  const [rotateAngle, setRotateAngle] = useState<90 | 180 | 270>(90);
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewFileName, setPreviewFileName] = useState("");
  const [isReady, setIsReady] = useState(false);
  const [loadedProfileId, setLoadedProfileId] = useState<string | null | undefined>(undefined);
  const [profileSwitchError, setProfileSwitchError] = useState("");
  const [profileSwitchRetry, setProfileSwitchRetry] = useState(0);
  const [readingPrefs, setReadingPrefs] = useState<ReadingPrefs>(DEFAULT_READING_PREFS);
  const [readingMode, setReadingMode] = useState<ReadingMode>("write");
  const [readingLoaded, setReadingLoaded] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [speechOk, setSpeechOk] = useState(false);
  const [readingMessage, setReadingMessage] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const attachmentsSection = useRef<HTMLElement>(null);
  const revisionsSection = useRef<HTMLDetailsElement>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const savedFingerprints = useRef(new Map<string, string>());
  const pendingSave = useRef<Promise<ABookNote> | null>(null);
  const currentRef = useRef<ABookNote | null>(current);

  function setCurrentNote(note: ABookNote | null) {
    currentRef.current = note;
    setCurrent(note);
  }

  async function persistNote(note: ABookNote): Promise<ABookNote> {
    const fingerprint = noteFingerprint(note);
    while (pendingSave.current) await pendingSave.current;
    if (savedFingerprints.current.get(note.id) === fingerprint) return note;

    const operation = saveNote(note);
    pendingSave.current = operation;
    try {
      const saved = await operation;
      savedFingerprints.current.set(saved.id, noteFingerprint(saved));
      return saved;
    } finally {
      if (pendingSave.current === operation) pendingSave.current = null;
    }
  }

  function applySavedNote(saved: ABookNote) {
    setNotes((items) => items.map((item) => item.id === saved.id ? saved : item));
    const active = currentRef.current;
    if (active?.id === saved.id) {
      setCurrentNote({ ...active, updatedAt: saved.updatedAt, revision: saved.revision });
    }
  }

  async function flushCurrentDraft(targetId = currentRef.current?.id): Promise<ABookNote | null> {
    if (!targetId) return null;
    window.clearTimeout(saveTimer.current);
    let draft = currentRef.current?.id === targetId ? currentRef.current : null;
    if (!draft) return null;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const saved = await persistNote(draft);
      applySavedNote(saved);
      const latest = currentRef.current;
      if (!latest || latest.id !== targetId || noteFingerprint(latest) === noteFingerprint(saved)) {
        return saved;
      }
      draft = latest;
    }
    throw new Error("This note is still changing. Try the action again after editing stops.");
  }

  async function refresh(preferredId?: string, deletedOnly = showTrash, archivedOnly = showArchived) {
    const all = await listNotes({ includeArchived: true, includeDeleted: true });
    all.forEach((note) => savedFingerprints.current.set(note.id, noteFingerprint(note)));
    const next = all.filter((note) => deletedOnly
      ? note.deletedAt !== null
      : note.deletedAt === null && (archivedOnly || !note.archived));
    setNotes(next);
    const selected = next.find((note) => note.id === (preferredId ?? currentRef.current?.id));
    setCurrentNote(selected ?? next[0] ?? null);
  }

  async function selectNote(note: ABookNote) {
    try {
      await flushCurrentDraft();
      pdfAbortController.current?.abort();
      setPdfText("");
      setPdfTextSearch("");
      setPreviewUrl("");
      setPreviewFileName("");
      setCurrentNote(note);
      setMobilePanel("editor");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The current note could not be saved.");
    }
  }

  function beginNoteLongPress(note: ABookNote) {
    window.clearTimeout(longPressTimer.current);
    longPressTimer.current = window.setTimeout(() => setNoteMenu(note), 560);
  }

  function endNoteLongPress() {
    window.clearTimeout(longPressTimer.current);
  }

  function showEditorPanel(panel: "attachments" | "revisions") {
    setEditorPanel(panel);
    window.setTimeout(() => (panel === "attachments" ? attachmentsSection : revisionsSection).current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  }

  async function toggleTrash(next: boolean) {
    try {
      await flushCurrentDraft();
      setShowTrash(next);
      if (next) setShowArchived(false);
      await refresh(undefined, next, false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change the notes view.");
    }
  }

  async function toggleArchived(next: boolean) {
    try {
      await flushCurrentDraft();
      setShowArchived(next);
      await refresh(undefined, false, next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not change the notes view.");
    }
  }

  const { user: currentUser, isPending: authPending } = useCurrentUserState();
  const activeProfileId = currentUser?.id ?? null;
  const readingScope = activeProfileId ?? "guest";

  useEffect(() => {
    let mounted = true;
    window.clearTimeout(saveTimer.current);
    setIsReady(false);
    setStorageNotice(null);

    void (async () => {
      try {
        // Flush while the previous profile's database is still selected. This
        // prevents a queued draft from being written into the next account's library.
        try {
          await flushCurrentDraft();
        } catch (cause) {
          if (mounted) {
            setProfileSwitchError(cause instanceof Error
              ? `The current local library could not be saved, so switching libraries was blocked: ${cause.message}`
              : "The current local library could not be saved, so switching libraries was blocked.");
            setStorageMessage("Account switch blocked · retry local save");
            setIsReady(true);
          }
          return;
        }
        if (!mounted || authPending) return;

        setProfileSwitchError("");
        setABookLocalProfile(activeProfileId);
        setCurrentNote(null);
        setNotes([]);
        setAttachments([]);
        setRevisions([]);
        setSelectedPdfs([]);
        setPdfInfo("");
        setPdfText("");
        setPdfTextSearch("");
        setPreviewUrl("");
        setPreviewFileName("");
        setQuery("");
        setShowArchived(false);
        setShowTrash(false);
        savedFingerprints.current.clear();

        const loaded = await listNotes();
        if (!mounted) return;
        loaded.forEach((note) => savedFingerprints.current.set(note.id, noteFingerprint(note)));
        setNotes(loaded);
        setCurrentNote(loaded[0] ?? null);
        setLoadedProfileId(activeProfileId);
        setIsReady(true);
        setError("");
        const storageStatus = await getLocalStorageStatus();
        if (mounted) {
          setStorageNotice(getABookStorageNotice(storageStatus));
          setStorageMessage("Local library ready");
        }
      } catch (cause) {
        if (!mounted) return;
        setError(cause instanceof Error ? cause.message : "A book could not open local storage.");
        setStorageMessage("Local storage unavailable");
        setLoadedProfileId(activeProfileId);
        setIsReady(true);
      }
    })();

    return () => {
      mounted = false;
      window.clearTimeout(saveTimer.current);
    };
  }, [activeProfileId, authPending, profileSwitchRetry]);

  useEffect(() => {
    if (!current || !isReady) return;
    if (savedFingerprints.current.get(current.id) === noteFingerprint(current)) return;

    window.clearTimeout(saveTimer.current);
    setStorageMessage("Saving on this device…");
    const pendingNote = current;
    saveTimer.current = window.setTimeout(() => {
      void persistNote(pendingNote).then((saved) => {
        applySavedNote(saved);
        setStorageMessage("Saved on this device");
        setError("");
      }).catch((cause: unknown) => {
        setStorageMessage("Not saved");
        setError(cause instanceof Error ? cause.message : "The note could not be saved locally.");
      });
    }, 450);
    return () => window.clearTimeout(saveTimer.current);
  }, [current, isReady]);

  useEffect(() => {
    if (!current) {
      setAttachments([]);
      setRevisions([]);
      return;
    }
    let mounted = true;
    Promise.all([listAttachments(current.id), listRevisions(current.id)]).then(([files, history]) => {
      if (!mounted) return;
      setAttachments(files);
      setRevisions(history);
      setSelectedPdfs((selected) => selected.filter((id) => files.some((file) => file.id === id)));
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Could not load local attachments."));
    return () => { mounted = false; };
  }, [current?.id, current?.revision]);

  useEffect(() => () => {
    window.clearTimeout(saveTimer.current);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => () => {
    pdfAbortController.current?.abort();
  }, []);

  useEffect(() => {
    pdfAbortController.current?.abort();
  }, [current?.id]);

  const visibleNotes = useMemo(() => notes.filter((note) => {
    const term = query.trim().toLowerCase();
    return !term || [note.title, note.body, note.notebook, ...note.tags].join(" ").toLowerCase().includes(term);
  }), [notes, query]);

  const pdfAttachments = attachments.filter((file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));

  async function createNewNote() {
    try {
      await flushCurrentDraft();
      setShowTrash(false);
      setShowArchived(false);
      const note = await persistNote(createNote());
      await refresh(note.id, false, false);
      setMobilePanel("editor");
      setShowWelcome(false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create a local note.");
    }
  }

  async function enterRecentNote(note: ABookNote) {
    await selectNote(note);
    if (currentRef.current?.id === note.id) setShowWelcome(false);
  }

  function openLibrary() {
    setShowWelcome(false);
    setMobilePanel("notes");
    // Resume the page that was open last time on this device, when it is still in the library.
    const storage = readingStorage();
    const lastId = storage ? loadReadingPosition(storage, readingScope).noteId : null;
    const last = lastId && lastId !== currentRef.current?.id ? notes.find((note) => note.id === lastId) : undefined;
    if (last) void selectNote(last);
  }

  async function returnToEntry() {
    try {
      await flushCurrentDraft();
      setMobilePanel("notes");
      setShowWelcome(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The current note could not be saved.");
    }
  }

  function updateCurrent(patch: Partial<ABookNote>) {
    const note = currentRef.current;
    if (note) setCurrentNote({ ...note, ...patch, updatedAt: Date.now() });
  }

  function changeReadingMode(mode: ReadingMode) {
    setReadingMode(mode);
    setReadingMessage("");
    const storage = readingStorage();
    if (storage) saveReadingPosition(storage, readingScope, { mode });
  }

  function highlightSelection() {
    const note = currentRef.current;
    const field = bodyRef.current;
    if (!note || !field || note.deletedAt !== null) return;
    const edit = toggleHighlight(note.body, field.selectionStart, field.selectionEnd);
    if (!edit.changed) { setReadingMessage("Select some text on the page first, then choose Highlight."); return; }
    setReadingMessage("");
    updateCurrent({ body: edit.body });
    window.requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(edit.selectionStart, edit.selectionEnd);
    });
  }

  function exportAnnotations() {
    const note = currentRef.current;
    if (!note) return;
    const markdown = buildAnnotationsMarkdown({ title: note.title, notebook: note.notebook, body: note.body });
    const name = (note.title.trim() || "note").replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "note";
    localDownload(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), name + "-annotations.md");
  }

  function insertQuote(quote: { text: string; page: number }) {
    const note = currentRef.current;
    if (!note || note.deletedAt !== null) return;
    const markdown = quoteMarkdown(quote.text.slice(0, 20_000), { name: previewFileName, page: quote.page });
    if (markdown) updateCurrent({ body: appendQuote(note.body, markdown) });
  }

  async function toggleReadAloud() {
    if (speaking) { stopSpeaking(); setSpeaking(false); return; }
    const note = currentRef.current;
    if (!note) return;
    const text = [note.title.trim(), blocksToPlainText(parseBlocks(note.body))].filter(Boolean).join(". ");
    setReadingMessage("");
    setSpeaking(true);
    const result = await startSpeaking(text, { onEnd: () => setSpeaking(false) });
    if (!result.ok) { setSpeaking(false); setReadingMessage(result.message); }
  }

  async function attachFiles(files: File[] | FileList | null) {
    if (!current || !files?.length) return;
    try {
      const imported = await addAttachments(current.id, Array.from(files));
      setAttachments(await listAttachments(current.id));
      setStorageMessage(`Saved ${imported.length} files on this device`);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The file could not be saved locally. Check available device storage.");
    }
  }

  async function runPdfOperation(
    label: string,
    fallback: string,
    operation: (signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    if (pdfAbortController.current) return;
    const controller = new AbortController();
    pdfAbortController.current = controller;
    setPdfBusy(true);
    setPdfInfo(`${label} locally…`);
    setError("");
    // Billing: every PDF operation is a paid run. Finish telemetry exactly
    // once per operation so ToolShell settles on success and releases on
    // failure/cancel instead of leaking the token reservation.
    let outcome: "success" | "failure" | "cancelled" = "success";
    let errorCode: string | undefined;
    try {
      await operation(controller.signal);
    } catch (cause) {
      if (controller.signal.aborted || (cause instanceof DOMException && cause.name === "AbortError")) {
        outcome = "cancelled";
        errorCode = "ABOOK_PDF_CANCELLED";
        setPdfInfo("PDF processing cancelled.");
      } else {
        outcome = "failure";
        errorCode = "ABOOK_PDF_FAILED";
        setPdfInfo("PDF processing failed.");
        setError(cause instanceof Error ? cause.message : fallback);
      }
    } finally {
      if (pdfAbortController.current === controller) pdfAbortController.current = null;
      setPdfBusy(false);
      telemetry?.finish(outcome, errorCode);
    }
  }

  function cancelPdfOperation() {
    if (!pdfAbortController.current) return;
    setPdfInfo("Cancelling local PDF processing…");
    pdfAbortController.current.abort();
  }

  async function inspectSelectedPdf(file: ABookAttachment) {
    await runPdfOperation("Inspecting PDF", "This PDF could not be inspected locally.", async (signal) => {
      const details = await inspectPdfInWorker(file.blob, signal);
      setPdfInfo(`${file.name}: ${details.pageCount} pages${details.title ? ` · ${details.title}` : ""}`);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(URL.createObjectURL(file.blob));
      setPreviewFileName(file.name);
      setPdfText("");
      setPdfTextSearch("");
      setError("");
    });
  }

  async function extractSelectedPdfText() {
    const files = pdfAttachments.filter((file) => selectedPdfs.includes(file.id));
    if (!files.length) { setError("Select at least one PDF."); return; }
    setPdfText("");
    setPdfTextSearch("");
    await runPdfOperation("Extracting PDF text", "The selected PDF text could not be extracted locally.", async (signal) => {
      if (files.length === 1) {
        const file = files[0];
        const result = await extractPdfTextLocally(file.blob, {
          signal,
          onProgress: (page, total) => setPdfInfo("Reading " + file.name + " · page " + page + " of " + total),
        });
        setPdfText(result.text);
        setPdfTextSearch("");
        setPdfInfo(
          result.text.trim()
            ? "Text extracted from " + file.name + " · " + result.pagesProcessed + "/" + result.pageCount + " pages" + (result.truncated ? " · bounded output" : "")
            : "No selectable text found in " + file.name + ". It may contain scanned images.",
        );
      } else {
        const archive = await extractSelectedPdfTextLocally(
          files.map((file) => ({ name: file.name, blob: file.blob })),
          { signal },
        );
        zipDownload(archive, "a-book-pdf-text.zip");
        setPdfInfo("Extracted text from " + files.length + " PDFs locally");
      }
      setError("");
    });
  }

  async function exportPdf() {
    const files = pdfAttachments.filter((file) => selectedPdfs.includes(file.id));
    if (!files.length) { setError("Select at least one PDF."); return; }
    await runPdfOperation("Extracting selected pages", "The selected PDFs could not be extracted locally.", async (signal) => {
      if (files.length === 1) {
        const file = files[0];
        const details = await inspectPdfInWorker(file.blob, signal);
        const pages = parsePageRanges(pageRange, details.pageCount);
        const bytes = await extractPdfPagesInWorker(file.blob, pages, signal);
        pdfDownload(bytes, `${safeName(file.name.replace(/\.pdf$/i, ""))}-extracted.pdf`);
        setPdfInfo(`Extracted ${pages.length} pages from ${file.name} locally`);
      } else {
        const archive = await extractSelectedPdfsInWorker(files.map((file) => ({ name: file.name, blob: file.blob })), pageRange, signal);
        zipDownload(archive, "a-book-extracted-pdfs.zip");
        setPdfInfo(`Extracted pages from ${files.length} PDFs locally`);
      }
      setError("");
    });
  }

  async function rotateSelectedBatch() {
    const files = pdfAttachments.filter((file) => selectedPdfs.includes(file.id));
    if (!files.length) { setError("Select at least one PDF."); return; }
    await runPdfOperation("Rotating selected PDFs", "The selected PDFs could not be rotated locally.", async (signal) => {
      const archive = await rotateSelectedPdfsInWorker(files.map((file) => ({ name: file.name, blob: file.blob })), rotateAngle, signal);
      zipDownload(archive, "a-book-rotated-pdfs.zip");
      setPdfInfo(`Rotated ${files.length} PDFs locally`);
      setError("");
    });
  }

  async function splitSelectedPdf() {
    const files = pdfAttachments.filter((file) => selectedPdfs.includes(file.id));
    if (!files.length) { setError("Select at least one PDF to split."); return; }
    await runPdfOperation("Splitting selected PDFs", "The selected PDFs could not be split locally.", async (signal) => {
      if (files.length === 1) {
        const file = files[0];
        const archive = await splitPdfIntoZipInWorker(file.blob, file.name, splitRanges, signal);
        zipDownload(archive, `${safeName(file.name.replace(/\.pdf$/i, ""))}-parts.zip`);
        setPdfInfo(`Created PDF parts from ${file.name} locally`);
      } else {
        const archive = await splitSelectedPdfsIntoZipInWorker(files.map((file) => ({ name: file.name, blob: file.blob })), splitRanges, signal);
        zipDownload(archive, "a-book-split-pdfs.zip");
        setPdfInfo(`Created parts from ${files.length} PDFs locally`);
      }
      setError("");
    });
  }

  async function mergeSelectedPdfs() {
    const files = pdfAttachments.filter((file) => selectedPdfs.includes(file.id));
    if (files.length < 2) { setError("Select at least two PDFs to merge."); return; }
    await runPdfOperation("Merging selected PDFs", "The PDFs could not be merged locally.", async (signal) => {
      const bytes = await mergePdfsInWorker(files.map((file) => file.blob), signal);
      pdfDownload(bytes, "a-book-merged.pdf");
      setPdfInfo(`Merged ${files.length} PDFs locally`);
      setError("");
    });
  }

  async function exportCurrentMarkdown() {
    try {
      const note = await flushCurrentDraft();
      if (!note) return;
      const markdown = `# ${note.title || "Untitled note"}\n\n${note.body}\n\n---\nNotebook: ${note.notebook}\nTags: ${note.tags.join(", ")}\nUpdated: ${new Date(note.updatedAt).toISOString()}\n`;
      localDownload(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), `${safeName(note.title)}.md`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The note could not be saved for export.");
    }
  }

  async function exportNotesJson() {
    try {
      await flushCurrentDraft();
      const library = await listNotes({ includeArchived: true, includeDeleted: true });
      const [history, files] = await Promise.all([
        Promise.all(library.map((note) => listRevisions(note.id))),
        Promise.all(library.map((note) => listAttachments(note.id))),
      ]);
      const archive = await createABookArchive(library, history.flat(), files.flat());
      localDownload(archive, "a-book-backup.abook");
      setStorageMessage("Full local backup exported");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The local library backup could not be exported.");
    }
  }

  async function importNotes(file: File | undefined) {
    if (!file) return;
    try {
      await flushCurrentDraft();
      if (!file.name.toLowerCase().endsWith(".json")) {
        const archive = await readABookArchive(file);
        const count = await importLocalLibrary(archive);
        await refresh();
        setError("");
        setStorageMessage(`Imported ${count} notes, revisions and attachments locally`);
      } else {
        const importedNotes = parseABookLegacyNotesJson(await file.text());
        const count = await importLocalLibrary({ notes: importedNotes, revisions: [], attachments: [] });
        await refresh();
        setError("");
        setStorageMessage(`Imported ${count} legacy notes locally`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The A book backup could not be imported.");
    }
    if (importInput.current) importInput.current.value = "";
  }
  async function removeFile(file: ABookAttachment) {
    try {
      await deleteAttachment(file.id);
      setAttachments(await listAttachments(file.noteId));
      if (previewUrl) { URL.revokeObjectURL(previewUrl); setPreviewUrl(""); setPreviewFileName(""); }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove the attachment.");
    }
  }

  async function pinNote() {
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      const saved = await persistNote({ ...draft, pinned: !draft.pinned });
      applySavedNote(saved);
      await refresh(saved.id);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update the note."); }
  }

  async function restoreCurrentNote() {
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      await restoreNote(draft.id);
      await refresh(draft.id, false, showArchived);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not restore this note.");
    }
  }

  async function permanentlyDeleteCurrentNote() {
    if (!currentRef.current || !window.confirm("Permanently delete this note and its local attachments? This cannot be undone.")) return;
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      await permanentlyDeleteNote(draft.id);
      savedFingerprints.current.delete(draft.id);
      setCurrentNote(null);
      await refresh(undefined, true, false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not permanently delete this note.");
    }
  }

  async function archiveNote() {
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      await setNoteArchived(draft.id, !draft.archived);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not archive the note."); }
  }

  async function moveToTrash() {
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      await trashNote(draft.id);
      setCurrentNote(null);
      await refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not move the note to trash."); }
  }

  async function restorePrevious(revision: ABookRevision) {
    try {
      const draft = await flushCurrentDraft();
      if (!draft) return;
      const restored = await restoreRevision(draft.id, revision.id);
      savedFingerprints.current.set(restored.id, noteFingerprint(restored));
      setCurrentNote(restored);
      setNotes((items) => items.map((item) => item.id === restored.id ? restored : item));
      setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not restore this revision."); }
  }

  const deferredBody = useDeferredValue(current?.body ?? "");
  const annotationCount = useMemo(() => countAnnotations(deferredBody), [deferredBody]);

  useEffect(() => {
    setSpeechOk(speechSupported());
    const storage = readingStorage();
    if (storage) setReadingPrefs(loadReadingPrefs(storage));
    setReadingLoaded(true);
  }, []);

  useEffect(() => {
    if (!readingLoaded) return;
    const storage = readingStorage();
    if (storage) saveReadingPrefs(storage, readingPrefs);
  }, [readingLoaded, readingPrefs]);

  useEffect(() => {
    if (!readingLoaded) return;
    const storage = readingStorage();
    if (storage) setReadingMode(loadReadingPosition(storage, readingScope).mode);
  }, [readingLoaded, readingScope]);

  const currentNoteId = current?.id ?? null;
  const currentDeleted = current ? current.deletedAt !== null : true;
  useEffect(() => {
    if (!readingLoaded || !currentNoteId || currentDeleted) return;
    const storage = readingStorage();
    if (storage) saveReadingPosition(storage, readingScope, { noteId: currentNoteId });
  }, [readingLoaded, readingScope, currentNoteId, currentDeleted]);

  useEffect(() => {
    // Reading aloud belongs to the page on screen: stop it when the note changes or the tool closes.
    return () => { stopSpeaking(); setSpeaking(false); setReadingMessage(""); };
  }, [currentNoteId]);

  // Local database/profile preparation must never replace the tool's entry UI.
  // A profile mismatch still keeps the previous account's notes out of view.
  const libraryReady = !authPending && isReady && loadedProfileId === activeProfileId;
  if (!libraryReady && profileSwitchError) {
    return <section className="rounded-xl border border-border bg-surface p-6 text-sm text-muted" aria-live="polite">
      <div className="space-y-3">
        <p role="alert" className="text-danger">{profileSwitchError}</p>
        <p>Your current library remains closed while the draft is protected. Retry after local storage is available.</p>
        <Button size="sm" onClick={() => { setProfileSwitchError(""); setProfileSwitchRetry((value) => value + 1); }}>
          Retry secure local save
        </Button>
      </div>
    </section>;
  }

  if (showWelcome || !libraryReady) return (
    <section className="mx-auto w-full max-w-5xl" aria-label="A book start page" data-local-only="true">
      <ABookCover
        count={notes.length}
        ready={libraryReady}
        canContinue={Boolean(current)}
        onOpen={openLibrary}
        onContinue={() => void enterRecentNote(current ?? notes[0])}
        onNew={() => void createNewNote()}
      />
      {error ? <div role="alert" className="mt-4 rounded-xl border border-red-500/40 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">{error}</div> : null}
      <input ref={importInput} type="file" accept=".abook,.zip,application/zip,application/json,.json" className="hidden" onChange={(event) => void importNotes(event.target.files?.[0])} />
    </section>
  );

  return <section className="abook-workspace space-y-3" aria-label="A book local notes workspace" data-local-only="true">
    {error ? <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/5 p-3 text-sm text-red-700 dark:text-red-300">{error}</div> : null}
    {typeof navigator !== "undefined" && !navigator.onLine ? <p className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs text-muted">Offline — A book remains available on this device.</p> : null}

    <nav className="abook-page-nav" aria-label="A book pages">
      <button type="button" aria-current={mobilePanel === "notes" ? "page" : undefined} onClick={() => setMobilePanel("notes")}>Notes ({visibleNotes.length})</button>
      <button type="button" aria-current={mobilePanel === "editor" ? "page" : undefined} disabled={!current} onClick={() => setMobilePanel("editor")}>Editor</button>
    </nav>

    {mobilePanel === "notes" ? <section className="abook-notes-page" aria-labelledby="abook-notes-heading">
      <header className="abook-notes-header">
        <div><h2 id="abook-notes-heading">Notes ({visibleNotes.length})</h2><p>Choose a note to open it. Long-press a note for actions.</p></div>
      </header>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search notes" aria-label="Search notes" className="abook-notes-search" />
      <div className="abook-notes-list" role="list">
        {visibleNotes.map((note) => <button key={note.id} type="button" role="listitem" className={`abook-note-row ${current?.id === note.id ? "is-active" : ""}`} onClick={() => void selectNote(note)} onPointerDown={() => beginNoteLongPress(note)} onPointerUp={endNoteLongPress} onPointerCancel={endNoteLongPress} onContextMenu={(event) => { event.preventDefault(); setNoteMenu(note); }}>
          <span className="abook-note-row-title">{note.pinned ? "★ " : ""}{note.title || "Untitled note"}</span>
          <span className="abook-note-row-preview">{note.body || "Blank page"}</span>
          <span className="abook-note-row-date">{formatDate(note.updatedAt)}</span>
        </button>)}
        {!visibleNotes.length ? <p className="abook-notes-empty">No notes yet. Create a new note below.</p> : null}
      </div>
      <footer className="abook-notes-footer">
        <button type="button" onClick={() => void toggleTrash(!showTrash)}>{showTrash ? "Back to notes" : "Trash"}</button>
        <Button type="button" onClick={() => void createNewNote()}>New note</Button>
        {!showTrash ? <button type="button" onClick={() => void toggleArchived(!showArchived)}>{showArchived ? "Hide archived" : "Show archived"}</button> : <span />}
      </footer>
    </section> : null}

    {mobilePanel === "editor" ? <section className="abook-editor-page" aria-label="Note editor">
      <ABookRail onContents={() => setMobilePanel("notes")} contentsActive={false} onNew={() => void createNewNote()} hasPage={Boolean(current)} mode={readingMode} onMode={changeReadingMode} onHighlight={highlightSelection} annotationCount={annotationCount} onExportAnnotations={exportAnnotations} speechAvailable={speechOk} speaking={speaking} onToggleSpeech={() => void toggleReadAloud()} prefs={readingPrefs} onPrefs={setReadingPrefs} pocketOpen={editorPanel === "attachments"} pocketCount={attachments.length} onPocket={() => showEditorPanel("attachments")} onOpenRevisions={() => showEditorPanel("revisions")} tags={current?.tags ?? []} onTags={(tags) => updateCurrent({ tags })} message={readingMessage} />
      <div data-theme={readingPrefs.theme} style={readingPrefsStyle(readingPrefs) as CSSProperties} className="abook-editor-paper">
        {current ? <>
          {current.pinned ? <span className="abook-ribbon" aria-hidden="true" /> : null}
          <input disabled={current.deletedAt !== null} value={current.title} onChange={(event) => updateCurrent({ title: event.target.value })} placeholder="Note title" aria-label="Note title" className="abook-editor-title" />
          <span className="abook-title-rule" aria-hidden="true" />
          {readingMode === "read" ? <ABookReadingView body={current.body} /> : <textarea ref={bodyRef} disabled={current.deletedAt !== null} value={current.body} onChange={(event) => updateCurrent({ body: event.target.value })} placeholder="" aria-label="Note content" className="abook-editor-body abook-ruled" />}
          {editorPanel === "attachments" ? <>
          <section ref={attachmentsSection} className="space-y-3 rounded-lg border border-border p-3">
            <h3 className="text-sm font-semibold">Attachments</h3>
            <FileDropzone multiple disabled={current.deletedAt !== null} label="Drop files or browse" onFiles={(selected) => void attachFiles(selected)} />
            {attachments.length ? <div className="space-y-2">
              {attachments.map((file) => <div key={file.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-2 text-xs">
                <span className="min-w-0 flex-1 truncate">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>
                <button type="button" className="underline" onClick={() => localDownload(file.blob, file.name)}>Download</button>
                {file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf") ? <button type="button" className="underline" disabled={pdfBusy} onClick={() => void inspectSelectedPdf(file)}>Inspect PDF</button> : null}
                <button type="button" className="text-red-600 underline" onClick={() => void removeFile(file)}>Remove</button>
              </div>)}
            </div> : <p className="text-xs text-muted">No files attached.</p>}
            {pdfAttachments.length ? <div className="space-y-2 border-t border-border pt-3">
              <p className="text-xs font-semibold">Local PDF tools</p>
              {pdfAttachments.map((file) => <label key={file.id} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={selectedPdfs.includes(file.id)} onChange={(event) => setSelectedPdfs((selected) => event.target.checked ? [...selected, file.id] : selected.filter((id) => id !== file.id))} />{file.name}</label>)}
              {pdfInfo ? <p role="status" className="text-xs text-muted">{pdfInfo}</p> : null}
              {pdfBusy ? <Button type="button" size="sm" variant="outline" onClick={cancelPdfOperation}>Cancel processing</Button> : null}
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1 text-xs">Rotate
                  <select value={rotateAngle} onChange={(event) => setRotateAngle(Number(event.target.value) as 90 | 180 | 270)} className="min-h-8 rounded-md border border-border bg-background px-2"><option value="90">90°</option><option value="180">180°</option><option value="270">270°</option></select>
                </label>
                <Button type="button" size="sm" variant="outline" disabled={pdfBusy || selectedPdfs.length < 1} onClick={() => void rotateSelectedBatch()}>Rotate selected PDFs</Button>
                <input value={pageRange} onChange={(event) => setPageRange(event.target.value)} aria-label="PDF page numbers" placeholder="Pages e.g. 1-3,5" className="min-h-8 w-36 rounded-md border border-border bg-background px-2 text-xs" />
                <input value={splitRanges} onChange={(event) => setSplitRanges(event.target.value)} aria-label="PDF split page groups" placeholder="Parts e.g. 1-3;4-6" className="min-h-8 w-40 rounded-md border border-border bg-background px-2 text-xs" />
                <Button type="button" size="sm" variant="outline" disabled={pdfBusy || selectedPdfs.length < 1} onClick={() => void extractSelectedPdfText()}>Extract PDF text</Button>
                <Button type="button" size="sm" variant="outline" disabled={pdfBusy || selectedPdfs.length < 1} onClick={() => void exportPdf()}>Extract selected pages</Button>
                <Button type="button" size="sm" variant="outline" disabled={pdfBusy || selectedPdfs.length < 1} onClick={() => void splitSelectedPdf()}>Split selected PDFs</Button>
                <Button type="button" size="sm" variant="outline" disabled={pdfBusy || selectedPdfs.length < 2} onClick={() => void mergeSelectedPdfs()}>Merge selected PDFs</Button>
              </div>
              {previewUrl ? <ABookPdfViewer src={previewUrl} fileName={previewFileName || "Local PDF"} storageKey={readingScope + ":" + current.id + ":" + previewFileName} theme={readingPrefs.theme} onQuote={insertQuote} /> : null}
              {pdfText ? <div className="space-y-2 rounded-md border border-border bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold">Extracted PDF text · local</p>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => localDownload(new Blob([pdfText], { type: "text/plain;charset=utf-8" }), "a-book-extracted-text.txt")}>Download .txt</Button>
                    <Button type="button" size="sm" variant="outline" disabled={!current} onClick={() => {
                      if (!current) return;
                      updateCurrent({ body: [current.body, pdfText].filter(Boolean).join("\n\n") });
                    }}>Insert into note</Button>
                  </div>
                </div>
                <input value={pdfTextSearch} onChange={(event) => setPdfTextSearch(event.target.value)} aria-label="Search extracted PDF text" placeholder="Search extracted text" className="min-h-9 w-full rounded-md border border-border bg-background px-3 text-xs" />
                {pdfTextSearch.trim()
                  ? <p className="text-xs text-muted">{countTextMatches(pdfText, pdfTextSearch)} matches</p>
                  : <p className="text-xs text-muted">{pdfText.length.toLocaleString()} characters · searchable local text</p>}
                <pre className="max-h-[360px] overflow-auto whitespace-pre-wrap break-words text-xs leading-relaxed">{renderPdfTextMatches(pdfText, pdfTextSearch)}</pre>
              </div> : null}
            </div> : null}
          </section>


          </> : null}
          {editorPanel === "revisions" ? <>
          <details ref={revisionsSection} className="rounded-lg border border-border p-3">
            <summary className="cursor-pointer text-sm font-semibold">Revision history ({revisions.length})</summary>
            {revisions.length ? <div className="mt-3 space-y-2">{revisions.map((revision) => <div key={revision.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>Revision {revision.revision} · {formatDate(revision.createdAt)}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => void restorePrevious(revision)}>Restore</Button>
            </div>)}</div> : <p className="mt-2 text-xs text-muted">Older versions appear here after you edit and save.</p>}
          </details>

          </> : null}
        </> : <div className="abook-editor-empty">Create a new note to begin.</div>}
      </div>
    </section> : null}

    {noteMenu ? <div className="abook-note-menu-backdrop" role="presentation" onClick={() => setNoteMenu(null)}>
      <div className="abook-note-menu" role="menu" aria-label="Note actions" onClick={(event) => event.stopPropagation()}>
        <strong>{noteMenu.title || "Untitled note"}</strong>
        <button type="button" onClick={() => { setCurrentNote(noteMenu); void pinNote(); setNoteMenu(null); }}>{noteMenu.pinned ? "Remove pin" : "Pin note"}</button>
        <button type="button" onClick={() => { setCurrentNote(noteMenu); void archiveNote(); setNoteMenu(null); }}>{noteMenu.archived ? "Unarchive note" : "Archive note"}</button>
        <button type="button" onClick={() => { setCurrentNote(noteMenu); void exportCurrentMarkdown(); setNoteMenu(null); }}>Export note</button>
        <button type="button" onClick={() => { setCurrentNote(noteMenu); void moveToTrash(); setNoteMenu(null); }}>Move to trash</button>
        <button type="button" onClick={() => setNoteMenu(null)}>Cancel</button>
      </div>
    </div> : null}
  </section>;

}
