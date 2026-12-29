// Clip cache: an in-memory LRU in front of IndexedDB ('mathverse-narration').
// IndexedDB is optional; when it is missing or fails (private mode, tests,
// quota) the cache silently degrades to memory only.

import type { SpokenClip } from './types'

/** Bump when synthesis or post-processing changes so old clips are not reused. */
export const CLIP_MODEL_VERSION = 'v1'
const DB_NAME = 'mathverse-narration'
const STORE = 'clips'
const DEFAULT_DISK_BYTES = 120 * 1024 * 1024
const DEFAULT_MEMORY_BYTES = 48 * 1024 * 1024

/** 53-bit string hash (cyrb53), stable across sessions and engines. */
export function hash(s: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

export type ClipKeyParts = { engine: string; voice: string; rate: number; pitch: number; spoken: string; extra?: string }
export function clipKey(p: ClipKeyParts): string {
  const s = [CLIP_MODEL_VERSION, p.engine, p.voice, p.rate.toFixed(3), p.pitch.toFixed(2), p.extra ?? '', p.spoken].join('|')
  return `${p.engine}-${hash(s)}-${hash(s, 7)}`
}

type Row = { key: string; samples: Float32Array; sampleRate: number; duration: number; text: string; spoken: string; at: number; bytes: number }

const clipBytes = (c: { samples: Float32Array }) => c.samples.byteLength + 200

export class ClipCache {
  private mem = new Map<string, SpokenClip>()
  private memBytes = 0
  private db: Promise<IDBDatabase | undefined> | undefined
  constructor(
    private readonly opts: { diskBytes?: number; memoryBytes?: number; indexedDB?: IDBFactory | null } = {},
  ) {}

  private open(): Promise<IDBDatabase | undefined> {
    if (this.db) return this.db
    const factory = this.opts.indexedDB === null ? undefined : (this.opts.indexedDB ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB))
    if (!factory) return (this.db = Promise.resolve(undefined))
    this.db = new Promise<IDBDatabase | undefined>((resolve) => {
      try {
        const req = factory.open(DB_NAME, 1)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE)) {
            const s = db.createObjectStore(STORE, { keyPath: 'key' })
            s.createIndex('at', 'at')
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(undefined)
        req.onblocked = () => resolve(undefined)
      } catch {
        resolve(undefined)
      }
    })
    return this.db
  }

  private remember(c: SpokenClip) {
    const old = this.mem.get(c.key)
    if (old) {
      this.memBytes -= clipBytes(old)
      this.mem.delete(c.key)
    }
    this.mem.set(c.key, c)
    this.memBytes += clipBytes(c)
    const cap = this.opts.memoryBytes ?? DEFAULT_MEMORY_BYTES
    for (const [k, v] of this.mem) {
      if (this.memBytes <= cap || this.mem.size <= 1) break
      this.mem.delete(k)
      this.memBytes -= clipBytes(v)
    }
  }

  async get(key: string): Promise<SpokenClip | undefined> {
    const hit = this.mem.get(key)
    if (hit) {
      // Refresh LRU order.
      this.mem.delete(key)
      this.mem.set(key, hit)
      return hit
    }
    const db = await this.open()
    if (!db) return undefined
    const row = await new Promise<Row | undefined>((resolve) => {
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
        req.onsuccess = () => resolve(req.result as Row | undefined)
        req.onerror = () => resolve(undefined)
      } catch {
        resolve(undefined)
      }
    })
    if (!row || !(row.samples instanceof Float32Array)) return undefined
    const clip: SpokenClip = { key: row.key, samples: row.samples, sampleRate: row.sampleRate, duration: row.duration, text: row.text, spoken: row.spoken }
    this.remember(clip)
    // Touch the access time so eviction is least-recently-used.
    void this.write(db, { ...row, at: Date.now() })
    return clip
  }

  async put(clip: SpokenClip): Promise<void> {
    this.remember(clip)
    const db = await this.open()
    if (!db) return
    await this.write(db, { ...clip, at: Date.now(), bytes: clipBytes(clip) })
    await this.evict(db)
  }

  private write(db: IDBDatabase, row: Row): Promise<void> {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).put(row)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  /** Delete the oldest clips until the store fits the size cap. */
  private evict(db: IDBDatabase): Promise<void> {
    const cap = this.opts.diskBytes ?? DEFAULT_DISK_BYTES
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite')
        const store = tx.objectStore(STORE)
        const rows: { key: string; at: number; bytes: number }[] = []
        const cur = store.index('at').openCursor()
        cur.onsuccess = () => {
          const c = cur.result
          if (c) {
            const v = c.value as Row
            rows.push({ key: v.key, at: v.at, bytes: v.bytes ?? clipBytes(v) })
            c.continue()
            return
          }
          let total = rows.reduce((s, r) => s + r.bytes, 0)
          for (const r of rows) {
            if (total <= cap) break
            store.delete(r.key)
            total -= r.bytes
          }
        }
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  /** Forget one clip (used to regenerate a single narration segment). */
  async delete(key: string): Promise<void> {
    const old = this.mem.get(key)
    if (old) {
      this.memBytes -= clipBytes(old)
      this.mem.delete(key)
    }
    const db = await this.open()
    if (!db) return
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).delete(key)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
        tx.onabort = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  async clear(): Promise<void> {
    this.mem.clear()
    this.memBytes = 0
    const db = await this.open()
    if (!db) return
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite')
        tx.objectStore(STORE).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  /** Approximate bytes held in memory (for diagnostics). */
  get memoryBytes() {
    return this.memBytes
  }
}
