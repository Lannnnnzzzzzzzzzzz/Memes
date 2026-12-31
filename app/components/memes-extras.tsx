"use client";

import React, { useState } from "react";
import { copyToClipboard } from "../utils";
import { downloadTextFile } from "../utils/memes-features";
import { useMemesStore, useMemesUiStore } from "../store/memes";
import { showToast } from "./ui-lib";

// Memes: komponen UI tambahan (layar awal, sumber, saran lanjutan,
// status bar, panel memori, panel canvas). Gaya inline + CSS var tema
// yang sudah ada, aksen lime #C8F04B. Tanpa dependency baru.

const LIME = "#C8F04B";
const LIME_TEXT = "#1a1a1a";


// Ikon SVG inline satu bahasa: stroke 2, sudut membulat, currentColor.
function SvgIcon(props: { children: React.ReactNode }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flexShrink: 0, verticalAlign: "-2px", filter: "none" }}
    >
      {props.children}
    </svg>
  );
}
const IconRefresh = () => (
  <SvgIcon>
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </SvgIcon>
);
const IconBrain = () => (
  <SvgIcon>
    <path d="M12 5a3 3 0 1 0-5.2 2A3.5 3.5 0 0 0 5 13.5 3.5 3.5 0 0 0 8.5 20c1.2 0 2-.8 3.5-.8s2.3.8 3.5.8A3.5 3.5 0 0 0 19 13.5 3.5 3.5 0 0 0 17.2 7 3 3 0 1 0 12 5Z" />
    <path d="M12 5v14" />
  </SvgIcon>
);
const IconDownload = () => (
  <SvgIcon>
    <path d="M12 3v12" />
    <path d="m7 11 5 5 5-5" />
    <path d="M4 21h16" />
  </SvgIcon>
);
const IconClose = () => (
  <SvgIcon>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </SvgIcon>
);

function Chip(props: { text: string; onPick: (text: string) => void }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      onClick={() => props.onPick(props.text)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        appearance: "none",
        border: "var(--border-in-light)",
        background: hover ? LIME : "var(--white)",
        color: hover ? LIME_TEXT : "var(--black)",
        borderRadius: 999,
        padding: "10px 16px",
        minHeight: 40,
        fontSize: 13,
        lineHeight: 1.35,
        cursor: "pointer",
        textAlign: "left",
        maxWidth: "100%",
        wordBreak: "break-word",
        transition: "background 0.15s ease, color 0.15s ease",
      }}
    >
      {props.text}
    </button>
  );
}

function SmallButton(props: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: "normal" | "lime" | "primary" | "danger" | "ghost";
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
}) {
  const [hover, setHover] = useState(false);
  const variant = props.variant ?? "normal";
  const background =
    variant === "lime"
      ? LIME
      : variant === "primary"
      ? "var(--primary)"
      : variant === "ghost"
      ? "transparent"
      : hover
      ? LIME
      : "var(--white)";
  const color =
    variant === "lime"
      ? LIME_TEXT
      : variant === "primary"
      ? "#fff"
      : variant === "danger"
      ? hover
        ? LIME_TEXT
        : "#d33"
      : hover && variant === "normal"
      ? LIME_TEXT
      : "var(--black)";
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props.ariaLabel}
      disabled={props.disabled}
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        appearance: "none",
        border: variant === "ghost" ? "none" : "var(--border-in-light)",
        background,
        color,
        borderRadius: 999,
        padding: "7px 14px",
        minHeight: 36,
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        fontSize: 12,
        lineHeight: 1.4,
        fontWeight: variant === "lime" || variant === "primary" ? 600 : 400,
        cursor: props.disabled ? "not-allowed" : "pointer",
        opacity: props.disabled ? 0.5 : 1,
        whiteSpace: "nowrap",
        flexShrink: 0,
        transition: "background 0.15s ease, color 0.15s ease",
      }}
    >
      {props.children}
    </button>
  );
}

const SUGGESTIONS = [
  "Jelaskan konsep sulit dengan bahasa bayi",
  "Buatkan caption gw/elu",
  "Bantu debug kodeku",
  "Ringkas teks ini jadi poin-poin",
];

export function MemesEmptyState({
  onPick,
}: {
  onPick: (text: string) => void;
}) {
  const [logoError, setLogoError] = useState(false);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
        gap: 14,
        padding: "24px 12px 16px",
        boxSizing: "border-box",
        width: "100%",
        color: "var(--black)",
      }}
    >
      {!logoError && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/memes-logo.png"
          alt="Memes"
          onError={() => setLogoError(true)}
          style={{
            width: "min(260px, 64vw)",
            maxWidth: 300,
            height: "auto",
            display: "block",
          }}
        />
      )}
      <div>
        <div
          style={{
            fontSize: "clamp(22px, 5vw, 28px)",
            fontWeight: 700,
            lineHeight: 1.25,
          }}
        >
          Halo, mau ngobrol apa?
        </div>
        <div
          style={{
            marginTop: 6,
            fontSize: 13,
            letterSpacing: "0.08em",
            color: "var(--primary)",
            fontWeight: 600,
          }}
        >
          ur harness favorite
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 8,
          maxWidth: 640,
        }}
      >
        {SUGGESTIONS.map((text) => (
          <Chip key={text} text={text} onPick={onPick} />
        ))}
      </div>
      <div
        style={{
          fontSize: 12,
          lineHeight: 1.5,
          opacity: 0.65,
          maxWidth: 520,
        }}
      >
        Lampiran foto/dokumen yang kamu kirim tidak disimpan di server.
      </div>
    </div>
  );
}

export function MemesSources({
  sources,
}: {
  sources: { title: string; url: string }[];
}) {
  const items = (sources ?? []).filter((s) => s && s.url);
  if (items.length === 0) return null;
  return (
    <div
      style={{
        marginTop: 10,
        fontSize: 12,
        lineHeight: 1.5,
        color: "var(--black)",
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 4 }}>Sumber:</div>
      <ol style={{ margin: 0, paddingLeft: 18 }}>
        {items.map((source, i) => (
          <li key={`${source.url}-${i}`} style={{ marginBottom: 2 }}>
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                color: "var(--primary)",
                textDecoration: "none",
                wordBreak: "break-all",
              }}
            >
              {source.title?.trim() ? source.title : source.url}
            </a>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function MemesFollowUps({
  items,
  onPick,
}: {
  items: string[];
  onPick: (t: string) => void;
}) {
  const list = (items ?? []).filter((t) => t && t.trim().length > 0);
  if (list.length === 0) return null;
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 8,
        marginTop: 10,
      }}
    >
      {list.map((text, i) => (
        <Chip key={`${text}-${i}`} text={text} onPick={onPick} />
      ))}
    </div>
  );
}

export function MemesStatusBar({
  endpointName,
  totalTokens,
  estimated,
  canContinue,
  onContinue,
  onOpenMemory,
}: {
  endpointName?: string | null;
  totalTokens: number;
  estimated?: boolean;
  canContinue?: boolean;
  onContinue?: () => void;
  onOpenMemory?: () => void;
}) {
  const formatted = new Intl.NumberFormat("id-ID").format(
    Number.isFinite(totalTokens) ? totalTokens : 0,
  );
  return (
    <div
      style={{
        display: "flex",
        flexWrap: "nowrap",
        alignItems: "center",
        gap: "6px 10px",
        overflow: "hidden",
        width: "100%",
        boxSizing: "border-box",
        padding: "6px 10px",
        fontSize: 12,
        lineHeight: 1.4,
        color: "var(--black)",
        background: "var(--gray)",
        borderTop: "var(--border-in-light)",
        borderRadius: 10,
      }}
    >
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          minWidth: 0,
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: 8,
            height: 8,
            borderRadius: "50%",
            background: LIME,
            flexShrink: 0,
            boxShadow: `0 0 0 2px ${LIME}33`,
          }}
        />
        <span
          style={{
            fontWeight: 600,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: "min(320px, 58vw)",
          }}
          title={endpointName?.trim() || undefined}
        >
          {endpointName?.trim() ? endpointName : "endpoint server/manual"}
        </span>
      </span>
      <span
        style={{
          opacity: 0.75,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          minWidth: 0,
        }}
      >
        {estimated
          ? `Token: ±${formatted} (estimasi)`
          : `Token: ${formatted}`}
      </span>
      <span style={{ flex: 1 }} />
      {canContinue && (
        <SmallButton variant="lime" onClick={onContinue}>
          <IconRefresh /> Lanjutkan
        </SmallButton>
      )}
      <SmallButton onClick={onOpenMemory}><IconBrain /> Memori</SmallButton>
    </div>
  );
}

function formatMemoryDate(createdAt: unknown): string {
  if (createdAt == null) return "";
  const date = new Date(createdAt as string | number);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function MemesMemoryPanel() {
  const memoryPanelOpen = useMemesUiStore((s) => s.memoryPanelOpen);
  const setMemoryPanelOpen = useMemesUiStore((s) => s.setMemoryPanelOpen);
  const memories = useMemesStore((s) => s.memories);
  const addMemory = useMemesStore((s) => s.addMemory);
  const removeMemory = useMemesStore((s) => s.removeMemory);
  const clearMemories = useMemesStore((s) => s.clearMemories);
  const [draft, setDraft] = useState("");

  if (!memoryPanelOpen) return null;

  const close = () => setMemoryPanelOpen(false);
  const submit = () => {
    const text = draft.trim();
    if (!text) return;
    addMemory(text);
    setDraft("");
    showToast("Memori ditambahkan");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Memori percakapan"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        background: "rgba(0, 0, 0, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 10,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 560,
          maxHeight: "min(84dvh, 640px)",
          display: "flex",
          flexDirection: "column",
          gap: 12,
          padding: 20,
          boxSizing: "border-box",
          background: "var(--white)",
          color: "var(--black)",
          border: "var(--border-in-light)",
          borderRadius: 16,
          boxShadow: "var(--shadow)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18, flex: 1 }}>
            Memori percakapan
          </h2>
          <SmallButton variant="ghost" ariaLabel="Tutup" onClick={close}>
            <IconClose />
          </SmallButton>
        </div>

        <p
          style={{
            margin: 0,
            fontSize: 13,
            lineHeight: 1.55,
            opacity: 0.8,
          }}
        >
          Memori tersimpan lokal di browser ini dan dikirim sebagai konteks ke
          endpoint pilihanmu saat kamu chat. Hapus kapan saja kalau sudah tidak
          perlu.
        </p>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            overflowY: "auto",
            minHeight: 0,
          }}
        >
          {memories.length === 0 ? (
            <div
              style={{
                border: "1px dashed rgba(127, 127, 127, 0.45)",
                borderRadius: 12,
                padding: "16px 14px",
                fontSize: 13,
                lineHeight: 1.55,
                textAlign: "center",
                opacity: 0.85,
              }}
            >
              Belum ada memori. Tulis &quot;ingat ...&quot; di chat, misalnya
              &quot;ingat aku suka jawaban singkat&quot;, atau tambah manual
              lewat kolom di bawah.
            </div>
          ) : (
            memories.map((memory) => {
              const date = formatMemoryDate(memory.createdAt);
              return (
                <div
                  key={memory.id}
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: 10,
                    padding: "10px 12px",
                    background: "var(--gray)",
                    border: "var(--border-in-light)",
                    borderRadius: 12,
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        lineHeight: 1.5,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}
                    >
                      {memory.text}
                    </div>
                    {date && (
                      <div style={{ fontSize: 11, opacity: 0.6, marginTop: 3 }}>
                        {date}
                      </div>
                    )}
                  </div>
                  <SmallButton
                    variant="danger"
                    onClick={() => removeMemory(memory.id)}
                  >
                    Hapus
                  </SmallButton>
                </div>
              );
            })
          )}
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="Tambah memori, mis. aku suka jawaban singkat"
            style={{
              flex: 1,
              minWidth: 0,
              boxSizing: "border-box",
              padding: "9px 12px",
              fontSize: 13,
              color: "var(--black)",
              background: "var(--gray)",
              border: "var(--border-in-light)",
              borderRadius: 10,
              outline: "none",
            }}
          />
          <SmallButton
            variant="primary"
            disabled={!draft.trim()}
            onClick={submit}
          >
            Tambah
          </SmallButton>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          {memories.length > 0 && (
            <SmallButton
              variant="danger"
              onClick={() => {
                if (
                  window.confirm(
                    "Hapus semua memori percakapan? Tindakan ini tidak bisa dibatalkan.",
                  )
                ) {
                  clearMemories();
                  showToast("Semua memori dihapus");
                }
              }}
            >
              Hapus semua
            </SmallButton>
          )}
          <span style={{ flex: 1 }} />
          <SmallButton onClick={close}>Tutup</SmallButton>
        </div>
      </div>
    </div>
  );
}

export function MemesCanvasPanel() {
  const canvas = useMemesUiStore((s) => s.canvas);
  const closeCanvas = useMemesUiStore((s) => s.closeCanvas);
  const setCanvasCode = useMemesUiStore((s) => s.setCanvasCode);

  if (!canvas) return null;

  return (
    <aside
      aria-label="Canvas kode"
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        bottom: 0,
        width: "min(560px, 100vw)",
        zIndex: 1001,
        display: "flex",
        flexDirection: "column",
        background: "var(--white)",
        color: "var(--black)",
        borderLeft: "var(--border-in-light)",
        boxShadow: "-12px 0 32px rgba(0, 0, 0, 0.18)",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          padding: "12px 14px",
          borderBottom: "var(--border-in-light)",
        }}
      >
        <div style={{ flex: 1, minWidth: 120 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 700,
              wordBreak: "break-all",
              lineHeight: 1.35,
            }}
          >
            {canvas.filename}
          </div>
          <div style={{ fontSize: 11, opacity: 0.65, marginTop: 2 }}>
            {canvas.lang || "text"}
          </div>
        </div>
        <SmallButton onClick={() => copyToClipboard(canvas.code)}>
          Salin
        </SmallButton>
        <SmallButton
          variant="lime"
          onClick={() => downloadTextFile(canvas.filename, canvas.code)}
        >
          <IconDownload /> Unduh
        </SmallButton>
        <SmallButton
          variant="ghost"
          ariaLabel="Tutup canvas"
          onClick={closeCanvas}
        >
          <IconClose />
        </SmallButton>
      </div>

      <textarea
        value={canvas.code}
        onChange={(e) => setCanvasCode(e.target.value)}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        aria-label={`Kode ${canvas.filename}`}
        style={{
          flex: 1,
          width: "100%",
          minHeight: 0,
          boxSizing: "border-box",
          border: "none",
          outline: "none",
          resize: "none",
          padding: 14,
          fontFamily:
            "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
          fontSize: 13,
          lineHeight: 1.6,
          background: "var(--gray)",
          color: "var(--black)",
          whiteSpace: "pre",
          overflow: "auto",
        }}
      />

      <div
        style={{
          padding: "8px 14px",
          fontSize: 11,
          lineHeight: 1.5,
          opacity: 0.65,
          borderTop: "var(--border-in-light)",
        }}
      >
        Perubahan di sini tidak mengubah pesan aslinya. Salin atau unduh kalau
        sudah puas.
      </div>
    </aside>
  );
}
