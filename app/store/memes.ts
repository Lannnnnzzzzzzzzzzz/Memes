import { create } from "zustand";
import { nanoid } from "nanoid";
import { createPersistStore } from "../utils/store";

// Memes: persisted memories + last used endpoint name, and a transient
// UI store for the code canvas and memory panel.

export type MemesMemory = {
  id: string;
  text: string;
  createdAt: number;
};

const MAX_MEMORIES = 100;

export const useMemesStore = createPersistStore(
  {
    memories: [] as MemesMemory[],
    lastEndpointName: "",
  },
  (set, get) => ({
    addMemory(text: string) {
      const trimmed = (text ?? "").trim();
      if (!trimmed) return;
      const existing = get().memories;
      if (existing.some((memory) => memory.text === trimmed)) return;
      const next: MemesMemory[] = [
        { id: nanoid(), text: trimmed, createdAt: Date.now() },
        ...existing,
      ].slice(0, MAX_MEMORIES);
      set({ memories: next });
    },
    removeMemory(id: string) {
      set({
        memories: get().memories.filter((memory) => memory.id !== id),
      });
    },
    clearMemories() {
      set({ memories: [] });
    },
    setLastEndpointName(name: string) {
      set({ lastEndpointName: name ?? "" });
    },
  }),
  {
    name: "memes-store",
    version: 1,
  },
);

export type MemesCanvas = {
  lang: string;
  code: string;
  filename: string;
};

type MemesUiState = {
  canvas: MemesCanvas | null;
  openCanvas: (canvas: MemesCanvas) => void;
  closeCanvas: () => void;
  setCanvasCode: (code: string) => void;
  memoryPanelOpen: boolean;
  setMemoryPanelOpen: (open: boolean) => void;
};

export const useMemesUiStore = create<MemesUiState>()((set) => ({
  canvas: null,
  openCanvas(canvas) {
    set({ canvas });
  },
  closeCanvas() {
    set({ canvas: null });
  },
  setCanvasCode(code) {
    set((state) =>
      state.canvas ? { canvas: { ...state.canvas, code } } : {},
    );
  },
  memoryPanelOpen: false,
  setMemoryPanelOpen(open) {
    set({ memoryPanelOpen: open });
  },
}));
