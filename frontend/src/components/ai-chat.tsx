"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ImagePlus, Send, Sparkles, X } from "lucide-react";

type ImageAttachment = { mimeType: string; data: string };
type Turn = { role: "user" | "model"; text: string; image?: ImageAttachment };
type FileContext = { path: string; source: string };
const supportedImages = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageBytes = 2 * 1024 * 1024;

function imageUrl(image: ImageAttachment) {
  return "data:" + image.mimeType + ";base64," + image.data;
}

export function AiChat({ file, close, open }: { file?: FileContext; close: () => void; open: boolean }) {
  const heading = useId();
  const [messages, setMessages] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [photo, setPhoto] = useState<ImageAttachment>();
  const [includedPath, setIncludedPath] = useState<string>();
  const [sending, setSending] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const region = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (open) composer.current?.focus();
  }, [open]);
  useEffect(() => {
    if (region.current) region.current.scrollTop = region.current.scrollHeight;
  }, [messages, sending, retrying, error]);

  async function selectImage(file: File) {
    setError("");
    if (!supportedImages.has(file.type) || file.size > maxImageBytes || file.size === 0) {
      setError("Choose a JPG, PNG, or WebP image up to 2 MiB.");
      return;
    }
    setReading(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
        reader.readAsDataURL(file);
      });
      setPhoto({ mimeType: file.type, data });
    } catch {
      setError("Could not read the image.");
    } finally {
      setReading(false);
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if (sending || reading || (!question.trim() && !photo)) return;
    const controller = new AbortController();
    request.current = controller;
    setSending(true);
    setError("");
    const text = question.trim();
    const history = messages.slice(-12);
    const lastImage = photo ?? history.findLast((message) => message.image)?.image;
    const body = JSON.stringify({
      history: history.map(({ role, text }) => ({ role, text })),
      question: text,
      image: lastImage,
      file: file && includedPath === file.path ? { path: file.path, source: file.source.slice(0, 24_000) } : undefined,
    });
    const requestReply = async () => {
      const result = await fetch("/api/ai-chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: controller.signal,
      });
      return { result, reply: await result.json() };
    };
    try {
      let { result, reply } = await requestReply();
      if (result.status === 503 && reply.retryable === true && !controller.signal.aborted) {
        setRetrying(true);
        await new Promise((resolve) => setTimeout(resolve, 900));
        if (controller.signal.aborted) return;
        ({ result, reply } = await requestReply());
      }
      if (!result.ok) throw new Error(reply.message ?? "Could not get an answer.");
      setMessages((previous) => [
        ...previous.slice(-10),
        { role: "user", text: text || "Analyze this image.", image: photo },
        { role: "model", text: reply.text },
      ]);
      setQuestion("");
      setPhoto(undefined);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not get an answer.");
    } finally {
      if (!controller.signal.aborted) {
        setSending(false);
        setRetrying(false);
      }
    }
  }

  return <aside className="ai-panel" aria-labelledby={heading} hidden={!open}>
    <div className="ai-panel-header">
      <h2 id={heading}><Sparkles size={18} /> SwiftLab AI</h2>
      <button type="button" aria-label="Close AI chat" onClick={close}><X size={18} /></button>
    </div>
    <div className="ai-conversation" ref={region} role="log" aria-live="polite">
      {messages.length === 0 && <p>Ask a question, share a screenshot, or get help with the file you’re editing.</p>}
      {messages.map((message, index) =>
        <div key={index} className={message.role === "user" ? "ai-message ai-user" : "ai-message ai-answer"}>
          <strong>{message.role === "user" ? "You" : "SwiftLab AI"}</strong>
          {/* eslint-disable-next-line @next/next/no-img-element -- the preview is a local data URL. */}
          {message.image && <img src={imageUrl(message.image)} alt="Image sent with this message" />}
          <div dir="auto">{message.text}</div>
        </div>
      )}
      {sending && <p role="status">{retrying ? "Gemini is temporarily unavailable. Trying once more…" : "Thinking…"}</p>}
      {error && <p className="ai-error" role="alert">{error}</p>}
    </div>
    <form onSubmit={send} onPaste={(event) => {
      const items = Array.from(event.clipboardData.items);
      const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
      for (const item of items) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) images.push(file);
        }
      }
      const image = images.find((file) => supportedImages.has(file.type)) ?? images[0];
      if (!image) return;
      event.preventDefault();
      if (!sending && !reading) void selectImage(image);
    }}>
      {photo && <div className="ai-attachment">
        {/* eslint-disable-next-line @next/next/no-img-element -- the preview is a local data URL. */}
        <img src={imageUrl(photo)} alt="Attached image preview" />
        <button type="button" onClick={() => setPhoto(undefined)} disabled={sending} aria-label="Remove image"><X size={16} /></button>
      </div>}
      {file && <label className="ai-context" title={file.path}>
        <input type="checkbox" checked={includedPath === file.path} disabled={sending}
          onChange={(event) => setIncludedPath(event.target.checked ? file.path : undefined)} />
        Include {file.path.split("/").at(-1)}{file.source.length > 24_000 ? " (first 24,000 characters)" : ""}
      </label>}
      <textarea ref={composer} aria-label="Message for SwiftLab AI" dir="auto" placeholder="Ask or paste an image…" maxLength={6000}
        value={question} readOnly={sending} onChange={(event) => setQuestion(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat) event.currentTarget.form?.requestSubmit();
        }} />
      <span className="ai-shortcut">Enter to send · Shift+Enter for a new line</span>
      <div className="ai-actions">
        <input type="file" hidden ref={input} aria-label="AI image file" accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void selectImage(file);
          }} />
        <button type="button" disabled={sending || reading} onClick={() => input.current?.click()}>
          <ImagePlus size={16} /> Add image
        </button>
        <button type="submit" disabled={sending || reading || (!question.trim() && !photo)}><Send size={15} /> Send</button>
      </div>
    </form>
  </aside>;
}
