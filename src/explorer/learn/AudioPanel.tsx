import { useEffect, useState } from 'react'
import { Download, Play, Square } from 'lucide-react'
import { narration } from '../../narration/service'
import { saveVoiceSettings } from '../../narration/settings'
import type { Detail, Progress, SpeakHandle, VoiceInfo, VoiceSettings } from '../../narration/types'
import type { MixSettings } from '../../audio/types'
import { tracks } from '../../audio/music'

const engines: [VoiceSettings['engine'], string][] = [
  ['auto', 'Natural voice (recommended)'],
  ['kokoro', 'Natural voice · Kokoro only'],
  ['piper', 'Smaller natural voice · Piper'],
  ['system', 'System voice · live only, not in videos'],
  ['openai', 'Speech server · OpenAI-compatible'],
  ['piper-http', 'Speech server · Piper HTTP'],
]
const languages: [string, string][] = [
  ['en-US', 'English (US)'],
  ['en-GB', 'English (UK)'],
  ['en-AU', 'English (Australia)'],
  ['en-IN', 'English (India)'],
]
export const detailNames: Record<Detail, string> = { simple: 'Simple', standard: 'Standard', detailed: 'Detailed' }
const mb = (n?: number) => (n ? `${Math.round(n / 1e6)} MB` : '')
const accent = (lang: string) => ({ 'en-US': 'American', 'en-GB': 'British', 'en-AU': 'Australian', 'en-IN': 'Indian', 'en-IE': 'Irish', 'en-ZA': 'South African' })[lang] ?? lang
const groups: { engine: VoiceInfo['engine']; label: string }[] = [
  { engine: 'kokoro', label: 'Natural voices (on this device)' },
  { engine: 'piper', label: 'Smaller natural voice' },
  { engine: 'openai', label: 'Speech server' },
  { engine: 'piper-http', label: 'Speech server' },
  { engine: 'system', label: 'System voices (live only)' },
]

function Level(props: { label: string; on: boolean; volume: number; set: (on: boolean, volume: number) => void; children?: React.ReactNode }) {
  return (
    <div className="mvMixRow">
      <label className="check">
        <input type="checkbox" checked={props.on} onChange={(e) => props.set(e.target.checked, props.volume)} /> {props.label}
      </label>
      <input type="range" aria-label={props.label + ' volume'} min={0} max={1} step={0.01} value={props.volume} disabled={!props.on} onChange={(e) => props.set(props.on, +e.target.value)} />
      <span className="mvMixPct">{Math.round(props.volume * 100)}%</span>
      {props.children}
    </div>
  )
}

/** Narration, music and effect levels plus every voice setting, with a preview button. */
export function AudioPanel({
  voice,
  mix,
  setMix,
  notify,
  mode,
  speaker,
  download,
}: {
  voice: VoiceSettings
  mix: MixSettings
  setMix: (m: MixSettings) => void
  notify: (s: string) => void
  mode: string
  speaker?: { name: string; kind: string } | null
  download?: string
}) {
  const svc = narration()
  const [list, setList] = useState<VoiceInfo[]>([])
  const [status, setStatus] = useState<Record<string, string>>({})
  const [installing, setInstalling] = useState<{ id: string; p: number } | null>(null)
  const [preview, setPreview] = useState<SpeakHandle | null>(null)
  const set = (patch: Partial<VoiceSettings>) => saveVoiceSettings(patch)

  useEffect(() => {
    let on = true
    svc.voices(voice).then(async (v) => {
      if (!on) return
      setList(v)
      const st: Record<string, string> = {}
      for (const x of v) if (x.engine === 'piper' || x.engine === 'kokoro') st[x.id] = await svc.voiceStatus(x.id)
      if (on) setStatus(st)
    })
    return () => {
      on = false
    }
  }, [voice.engine, voice.lang, voice.http.url, installing?.id, download])

  const engineOk = (v: VoiceInfo) => (voice.engine === 'auto' ? v.engine === 'kokoro' || v.engine === 'piper' || v.engine === 'system' : v.engine === voice.engine)
  const shown = list.filter(engineOk)
  const selected = list.find((v) => v.id === voice.voice)
  const gender = selected?.gender ?? (speaker && list.find((v) => v.name === speaker.name)?.gender) ?? ''
  const needsInstall = selected?.engine === 'piper' && status[selected.id] !== 'ready'
  /** Female / Male picks the best voice of that gender (natural voices are listed best first). */
  const chooseGender = (g: string) => {
    const best = shown.find((v) => v.gender === g)
    if (best) set({ voice: best.id })
  }
  const describe =
    download ||
    (mode === 'sample'
      ? `Speaking: ${speaker?.name ?? 'a natural voice'}. A natural neural voice that runs on this device; it is also used in exported videos.`
      : mode === 'live'
        ? `Speaking: ${speaker ? speaker.name + ' (system voice, live only)' : 'a system voice (live only)'}. Choose a natural voice for the best sound and for videos.`
        : mode === 'checking'
          ? 'Checking voices…'
          : 'No speech voice is available in this browser. Subtitles still play.')

  async function install(id: string) {
    setInstalling({ id, p: 0 })
    try {
      let lastAt = 0
      await svc.installVoice(id, (p: Progress) => {
        const now = performance.now()
        if (now - lastAt < 250 && p.loaded < p.total) return // per-chunk progress, shown 4× a second
        lastAt = now
        setInstalling({ id, p: p.total ? p.loaded / p.total : 0 })
      })
      set({ voice: id, engine: voice.engine === 'system' ? 'auto' : voice.engine })
      notify('Natural voice installed. Narration now works offline and in exported videos.')
    } catch (e) {
      notify('Voice download failed: ' + (e as Error).message)
    } finally {
      setInstalling(null)
    }
  }

  return (
    <div className="mvAudio" role="dialog" aria-label="Sound and voice settings">
      <h4>Sound</h4>
      <Level label="Narration" on={mix.narration.on} volume={mix.narration.volume} set={(on, volume) => (setMix({ ...mix, narration: { on, volume } }), set({ volume }))} />
      <Level label="Music" on={mix.music.on} volume={mix.music.volume} set={(on, volume) => setMix({ ...mix, music: { ...mix.music, on, volume } })}>
        <select aria-label="Music track" value={mix.music.track} onChange={(e) => setMix({ ...mix, music: { ...mix.music, track: e.target.value as MixSettings['music']['track'] } })}>
          {tracks.map((t) => (
            <option key={t.id} value={t.id} title={t.description}>
              {t.name}
            </option>
          ))}
        </select>
      </Level>
      <Level label="Sound effects" on={mix.sfx.on} volume={mix.sfx.volume} set={(on, volume) => setMix({ ...mix, sfx: { on, volume } })} />
      <label className="mvAudioField">
        <span>Music under speech</span>
        <input type="range" aria-label="Music ducking" min={0} max={24} step={1} value={mix.duckDb} onChange={(e) => setMix({ ...mix, duckDb: +e.target.value })} />
        <small>−{mix.duckDb} dB</small>
      </label>

      <h4>Voice</h4>
      <p className="hint">{describe}</p>
      <label className="mvAudioField">
        <span>Engine</span>
        <select aria-label="Speech engine" value={voice.engine} onChange={(e) => set({ engine: e.target.value as VoiceSettings['engine'], voice: '' })}>
          {engines.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {(voice.engine === 'openai' || voice.engine === 'piper-http') && (
        <div className="mvAudioServer">
          <input aria-label="Server URL" placeholder="http://localhost:8880" value={voice.http.url} onChange={(e) => set({ http: { ...voice.http, url: e.target.value } })} />
          {voice.engine === 'openai' && (
            <>
              <input aria-label="Model" placeholder="kokoro" value={voice.http.model ?? ''} onChange={(e) => set({ http: { ...voice.http, model: e.target.value } })} />
              <input aria-label="Server voice" placeholder="af_heart" value={voice.http.voice ?? ''} onChange={(e) => set({ http: { ...voice.http, voice: e.target.value } })} />
              <input aria-label="API key (optional)" type="password" placeholder="API key (optional, kept in this browser)" value={voice.http.key ?? ''} onChange={(e) => set({ http: { ...voice.http, key: e.target.value } })} />
            </>
          )}
          <small>Only used when selected. Text is sent to this server.</small>
        </div>
      )}
      <div className="mvAudioField">
        <span>Voice</span>
        <div className="mvSeg" role="radiogroup" aria-label="Voice gender">
          {(['female', 'male'] as const).map((g) => (
            <button key={g} role="radio" aria-checked={gender === g} className={gender === g ? 'active' : ''} onClick={() => chooseGender(g)}>
              {g === 'female' ? 'Female' : 'Male'}
            </button>
          ))}
        </div>
      </div>
      <div className="mvAudioField">
        <span />
        <select aria-label="Voice" value={voice.voice} onChange={(e) => set({ voice: e.target.value })}>
          <option value="">Recommended{voice.engine === 'auto' || voice.engine === 'kokoro' ? ' (Heart, natural)' : ''}</option>
          {groups.map((g) => {
            const items = shown.filter((v) => v.engine === g.engine)
            if (!items.length) return null
            return (
              <optgroup key={g.engine} label={g.label}>
                {items.map((v) => (
                  <option key={v.engine + v.id} value={v.id}>
                    {v.name}
                    {v.gender ? ` · ${v.gender}` : ''}
                    {` · ${accent(v.lang)}`}
                    {(v.engine === 'piper' || v.engine === 'kokoro') && status[v.id] !== 'ready' && v.download ? ` · ${mb(v.download)} download` : ''}
                  </option>
                ))}
              </optgroup>
            )
          })}
        </select>
      </div>
      {list.some((v) => v.engine === 'piper' && status[v.id] !== 'ready') && (
        <div className="mvInstall">
          {installing ? (
            <div className="mvProgress" role="progressbar" aria-label="Downloading voice" aria-valuenow={Math.round(installing.p * 100)}>
              <i style={{ width: `${installing.p * 100}%` }} />
              <span>Downloading voice… {Math.round(installing.p * 100)}%</span>
            </div>
          ) : (
            list
              .filter((v) => v.engine === 'piper' && status[v.id] !== 'ready' && (voice.engine === 'piper' || selected?.id === v.id))
              .map((v) => (
                <button key={v.id} onClick={() => install(v.id)} title={v.licence}>
                  <Download size={14} /> Install {v.name} ({v.gender}, {mb(v.download)})
                </button>
              ))
          )}
        </div>
      )}
      {needsInstall && <p className="hint">This voice is not installed yet; the system voice is used until it is.</p>}
      <label className="mvAudioField">
        <span>Language</span>
        <select aria-label="Voice language" value={voice.lang} onChange={(e) => set({ lang: e.target.value, voice: '' })}>
          {languages.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label className="mvAudioField">
        <span>Speaking rate</span>
        <input type="range" aria-label="Speaking rate" min={0.6} max={1.6} step={0.05} value={voice.rate} onChange={(e) => set({ rate: +e.target.value })} />
        <small>{voice.rate.toFixed(2)}×</small>
      </label>
      <label className="mvAudioField">
        <span>Pitch</span>
        <input type="range" aria-label="Pitch" min={-6} max={6} step={0.5} value={voice.pitch} onChange={(e) => set({ pitch: +e.target.value })} />
        <small>{voice.pitch > 0 ? '+' : ''}{voice.pitch} st</small>
      </label>
      <label className="mvAudioField">
        <span>Pause between sentences</span>
        <input type="range" aria-label="Pause between sentences" min={0} max={1500} step={50} value={voice.pauseMs} onChange={(e) => set({ pauseMs: +e.target.value })} />
        <small>{(voice.pauseMs / 1000).toFixed(2)} s</small>
      </label>
      <label className="mvAudioField">
        <span>Explanation detail</span>
        <select aria-label="Explanation detail" value={voice.detail} onChange={(e) => set({ detail: e.target.value as Detail })}>
          {(Object.keys(detailNames) as Detail[]).map((d) => (
            <option key={d} value={d}>
              {detailNames[d]}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        {preview ? (
          <button
            onClick={() => {
              preview.cancel()
              setPreview(null)
            }}
          >
            <Square size={14} /> Stop preview
          </button>
        ) : (
          <button
            onClick={async () => {
              try {
                const h = await svc.preview(voice)
                setPreview(h)
                await h.done
              } catch (e) {
                notify('Preview failed: ' + (e as Error).message)
              } finally {
                setPreview(null)
              }
            }}
          >
            <Play size={14} /> Preview voice
          </button>
        )}
      </div>
    </div>
  )
}
