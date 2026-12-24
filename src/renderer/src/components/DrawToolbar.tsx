import { useLayoutEffect, useRef, useState, type RefObject, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react'
import type { DrawTool } from '@shared/types'
import { LASER_COLOR } from '../lib/drawingShapes'

/** Smallest the toolbar may shrink to fit a short stage (keeps buttons ~23px, still clickable). */
const MIN_FIT_SCALE = 0.6
/** Space kept free above and below the toolbar inside the stage. */
const FIT_MARGIN_PX = 12

/**
 * Scales the toolbar down (never up) so every button stays inside a short
 * stage -- e.g. a small window or the Play All banner showing -- instead of
 * being clipped by the stage's `overflow: hidden`.
 */
function useFitScale(): { ref: RefObject<HTMLDivElement>; scale: number } {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const el = ref.current
    const parent = el?.parentElement
    if (!el || !parent) return
    // The toolbar may sit in a `display: contents` wrapper; measure the first real box.
    let box: HTMLElement = parent
    while (box.parentElement && getComputedStyle(box).display === 'contents') box = box.parentElement
    const container = box
    function update(): void {
      if (!el) return
      const natural = el.offsetHeight // layout height, unaffected by the transform
      const avail = container.clientHeight - FIT_MARGIN_PX * 2
      const next = natural > 0 && avail > 0 ? Math.max(MIN_FIT_SCALE, Math.min(1, avail / natural)) : 1
      setScale((prev) => (Math.abs(prev - next) > 0.01 ? next : prev))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(container)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, scale }
}

// Presets (screen px; Stage converts them to native media px via its fit scale).

const DRAW_COLORS: { value: string; label: string }[] = [
  { value: '#ffffff', label: 'White' },
  { value: '#3d9cff', label: 'Blue' },
  { value: '#ffd23f', label: 'Yellow' },
  { value: '#ff4d4d', label: 'Red' },
  { value: '#3ddc84', label: 'Green' }
]
export const DEFAULT_DRAW_COLOR = '#ff4d4d'
/** The laser pointer ignores the chosen colour and is always this red. */
export { LASER_COLOR }

export type WidthPresetKey = 'thin' | 'medium' | 'thick'
export const WIDTH_PRESETS: { key: WidthPresetKey; label: string; px: number }[] = [
  { key: 'thin', label: 'Thin', px: 2 },
  { key: 'medium', label: 'Medium', px: 4 },
  { key: 'thick', label: 'Thick', px: 7 }
]
export const DEFAULT_WIDTH_PRESET: WidthPresetKey = 'medium'

export type TextSizePresetKey = 's' | 'm' | 'l'
export const TEXT_SIZE_PRESETS: { key: TextSizePresetKey; label: string; short: string; px: number }[] = [
  { key: 's', label: 'Small', short: 'S', px: 14 },
  { key: 'm', label: 'Medium', short: 'M', px: 20 },
  { key: 'l', label: 'Large', short: 'L', px: 30 }
]
export const DEFAULT_TEXT_SIZE_PRESET: TextSizePresetKey = 'm'

export type DrawGroupKey = 'draw' | 'shape' | 'text' | 'laser' | 'erase'
export type DrawMenuKey = 'draw' | 'shape' | 'text' | 'erase' | 'color' | 'width'
export interface GroupLastUsed {
  draw: 'pen' | 'line' | 'arrow'
  shape: 'circle' | 'rect'
}
export const DEFAULT_GROUP_LAST_USED: GroupLastUsed = { draw: 'pen', shape: 'circle' }

const TOOL_META: Record<DrawTool, { label: string; key: string; d: string }> = {
  pen: { label: 'Freehand', key: '1', d: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3' },
  line: { label: 'Straight line', key: '2', d: 'M5 19L19 5' },
  arrow: { label: 'Arrow', key: '3', d: 'M5 19L19 5M10 5h9v9' },
  circle: { label: 'Circle / oval · Shift = round', key: '4', d: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16' },
  rect: { label: 'Rectangle · Shift = square', key: '5', d: 'M4 6h16v12H4z' },
  text: { label: 'Text label · click a label to edit, drag to move', key: '6', d: 'M5 7V5h14v2M12 5v14M9 19h6' },
  laser: { label: 'Laser pointer (red, fades)', key: '7', d: 'M12 10a2 2 0 1 0 0 4a2 2 0 1 0 0-4M12 3v3M12 18v3M3 12h3M18 12h3' },
  eraser: { label: 'Eraser · click or drag over a drawing', key: '8', d: 'M16 4l4 4-10 10H6l-3-3zM8.5 9.5l6 6M10 20h10' }
}

export function groupOfTool(tool: DrawTool): DrawGroupKey {
  switch (tool) {
    case 'pen':
    case 'line':
    case 'arrow':
      return 'draw'
    case 'circle':
    case 'rect':
      return 'shape'
    case 'text':
      return 'text'
    case 'laser':
      return 'laser'
    case 'eraser':
    default:
      return 'erase'
  }
}

export interface DrawToolbarProps {
  tool: DrawTool
  groupLastUsed: GroupLastUsed
  onSelectTool: (tool: DrawTool) => void
  openMenu: DrawMenuKey | null
  onSetMenu: (menu: DrawMenuKey | null) => void
  mini: boolean
  onToggleMini: () => void
  color: string
  onSetColor: (color: string) => void
  widthPreset: WidthPresetKey
  onSetWidthPreset: (key: WidthPresetKey) => void
  textSizePreset: TextSizePresetKey
  onSetTextSizePreset: (key: TextSizePresetKey) => void
  textBg: boolean
  onToggleTextBg: () => void
  onClearAll: () => void
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
  canSave: boolean
  /** Changes to a saved picture's drawings (erased/edited/moved) not yet saved with Ctrl+S. */
  pendingSavedEdits: number
  onSave: () => void
  onClose: () => void
  live: boolean
}

const BTN: CSSProperties = {
  position: 'relative',
  width: 38,
  height: 38,
  flex: 'none',
  padding: 0,
  borderRadius: 8,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box'
}

const FLYOUT: CSSProperties = {
  position: 'absolute',
  left: 'calc(100% + 8px)',
  top: '50%',
  transform: 'translateY(-50%)',
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  padding: 4,
  borderRadius: 10,
  background: 'rgba(14,22,33,.96)',
  border: '1px solid #2fa3bf',
  boxShadow: '0 8px 22px rgba(0,0,0,.5)',
  whiteSpace: 'nowrap',
  zIndex: 2
}

function Icon({ d, size = 19 }: { d: string; size?: number }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function Swatch({ color, active, scale = 1 }: { color: string; active: boolean; scale?: number }): JSX.Element {
  return (
    <span
      style={{
        width: 22 * scale,
        height: 22 * scale,
        borderRadius: '50%',
        boxSizing: 'border-box',
        background: color,
        border: `${2 * scale}px solid ${active ? '#fff' : 'rgba(0,0,0,.55)'}`,
        boxShadow: active ? '0 0 0 2px #2fa3bf' : 'none',
        display: 'block'
      }}
    />
  )
}

function WidthDot({ px, color }: { px: number; color: string }): JSX.Element {
  const size = px * 1.4 + 4
  return <span style={{ width: size, height: size, borderRadius: '50%', background: color, display: 'block' }} />
}

function chipStyle(active: boolean): CSSProperties {
  return {
    height: 30,
    padding: '0 10px',
    borderRadius: 15,
    fontSize: 12,
    fontWeight: 700,
    whiteSpace: 'nowrap',
    borderColor: active ? '#2fa3bf' : '#3a4a5b'
  }
}

/** Vertical drawing toolbar overlaid on the stage's left edge (guide §6). Presentational only. */
export default function DrawToolbar(props: DrawToolbarProps): JSX.Element {
  const { tool, groupLastUsed, openMenu, onSetMenu, onSelectTool, color } = props
  const activeGroup = groupOfTool(tool)
  const { ref: fitRef, scale: fitScale } = useFitScale()

  function toggleMenu(menu: DrawMenuKey, e?: ReactMouseEvent): void {
    e?.stopPropagation()
    onSetMenu(openMenu === menu ? null : menu)
  }

  /**
   * F99: in a flyout the arrow keys move between its buttons (and don't reach the Stage's seek keys);
   * Escape closes it and puts focus back on its group (the Stage's Escape layer also closes it).
   */
  function onFlyoutKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1
      buttons[(i + step + buttons.length) % buttons.length]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      const groupButton = e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button')
      onSetMenu(null)
      groupButton?.focus()
    }
  }

  function pickTool(t: DrawTool): void {
    onSelectTool(t)
    onSetMenu(null)
  }

  function toolOption(t: DrawTool): JSX.Element {
    const meta = TOOL_META[t]
    const tip = `${meta.label} (${meta.key})`
    return (
      <button
        key={t}
        type="button"
        className={`draw-tb-btn${tool === t ? ' is-active' : ''}`}
        style={BTN}
        title={tip}
        aria-label={tip}
        aria-pressed={tool === t}
        onClick={() => pickTool(t)}
      >
        <Icon d={meta.d} />
      </button>
    )
  }

  function moreButton(menu: DrawMenuKey, label: string): JSX.Element {
    return (
      <button
        type="button"
        className="draw-tb-more"
        title={`More ${label}`}
        aria-label={`More ${label}`}
        aria-expanded={openMenu === menu}
        onClick={(e) => toggleMenu(menu, e)}
        style={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          width: 16,
          height: 16,
          padding: 0,
          border: 0,
          borderRadius: 4,
          fontSize: 10,
          lineHeight: '16px'
        }}
      >
        ▸
      </button>
    )
  }

  /** A tool group: the main button selects the group's last-used (or current) tool and toggles the flyout. */
  function toolGroup(group: DrawGroupKey, displayTool: DrawTool, options: JSX.Element[] | null, moreLabel: string): JSX.Element {
    const meta = TOOL_META[displayTool]
    const active = activeGroup === group
    const menu = group === 'laser' ? null : (group as DrawMenuKey)
    const tip = `${meta.label} (${meta.key})${options ? ` · click to show ${moreLabel}` : ''}`
    return (
      <div key={group} style={{ position: 'relative' }}>
        <button
          type="button"
          className={`draw-tb-btn${active ? ' is-active' : ''}`}
          style={BTN}
          title={tip}
          aria-label={tip}
          aria-pressed={active}
          onClick={() => {
            onSelectTool(displayTool)
            if (menu && options) onSetMenu(openMenu === menu ? null : menu)
            else onSetMenu(null)
          }}
        >
          <Icon d={meta.d} />
        </button>
        {menu && options ? moreButton(menu, moreLabel) : null}
        {menu && options && openMenu === menu ? (
          <div style={FLYOUT} role="group" aria-label={moreLabel} onKeyDown={onFlyoutKeyDown}>
            {options}
          </div>
        ) : null}
      </div>
    )
  }

  const drawTool: DrawTool = activeGroup === 'draw' ? tool : groupLastUsed.draw
  const shapeTool: DrawTool = activeGroup === 'shape' ? tool : groupLastUsed.shape
  const widthPx = WIDTH_PRESETS.find((w) => w.key === props.widthPreset)?.px ?? 4

  const textOptions: JSX.Element[] = [
    toolOption('text'),
    ...TEXT_SIZE_PRESETS.map((p) => (
      <button
        key={p.key}
        type="button"
        className={`draw-tb-btn${props.textSizePreset === p.key ? ' is-active' : ''}`}
        style={chipStyle(props.textSizePreset === p.key)}
        title={`${p.label} text`}
        aria-label={`${p.label} text`}
        aria-pressed={props.textSizePreset === p.key}
        onClick={() => {
          props.onSetTextSizePreset(p.key)
          onSelectTool('text')
          onSetMenu(null)
        }}
      >
        {p.short}
      </button>
    )),
    <button
      key="bg"
      type="button"
      className={`draw-tb-btn${props.textBg ? ' is-active' : ''}`}
      style={chipStyle(props.textBg)}
      title="Dark box behind the label"
      aria-label="Text background"
      aria-pressed={props.textBg}
      onClick={() => {
        props.onToggleTextBg()
        onSelectTool('text')
      }}
    >
      Background
    </button>
  ]

  const eraseOptions: JSX.Element[] = [
    toolOption('eraser'),
    <button
      key="clear"
      type="button"
      className="draw-tb-btn"
      style={chipStyle(false)}
      title="Remove every drawing"
      aria-label="Clear all drawings"
      onClick={() => {
        onSetMenu(null)
        props.onClearAll()
      }}
    >
      Clear all
    </button>
  ]

  const currentMeta = TOOL_META[tool]

  return (
    <div
      ref={fitRef}
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Drawing tools"
      style={{
        position: 'absolute',
        left: 6,
        top: '50%',
        transform: fitScale < 1 ? `translateY(-50%) scale(${fitScale})` : 'translateY(-50%)',
        transformOrigin: 'left center',
        zIndex: 15,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2,
        padding: 4,
        borderRadius: 12,
        background: 'rgba(14,22,33,.9)',
        backdropFilter: 'blur(6px)',
        border: '1px solid rgba(255,255,255,.14)',
        boxShadow: '0 8px 22px rgba(0,0,0,.45)',
        cursor: 'default'
      }}
    >
      <button
        type="button"
        className="draw-tb-btn"
        title="Close drawing tools (Esc / D) — drawings stay on screen"
        aria-label="Close drawing tools"
        onClick={props.onClose}
        style={{ width: 38, height: 26, padding: 0, borderRadius: 7, border: 0, color: '#9fb0c0', fontSize: 14 }}
      >
        ✕
      </button>

      {props.mini ? (
        <button
          type="button"
          className="draw-tb-btn is-active"
          style={BTN}
          title={`${currentMeta.label} — click to show all tools`}
          aria-label={`${currentMeta.label} — show all tools`}
          aria-expanded={false}
          onClick={props.onToggleMini}
        >
          <Icon d={currentMeta.d} />
          <span style={{ position: 'absolute', right: 2, bottom: 2 }}>
            <Swatch color={tool === 'laser' ? LASER_COLOR : color} active={false} scale={0.5} />
          </span>
        </button>
      ) : (
        <>
          {toolGroup('draw', drawTool, (['pen', 'line', 'arrow'] as DrawTool[]).map(toolOption), 'line tools')}
          {toolGroup('shape', shapeTool, (['circle', 'rect'] as DrawTool[]).map(toolOption), 'shape tools')}
          {toolGroup('text', 'text', textOptions, 'text options')}
          {toolGroup('laser', 'laser', null, '')}
          {toolGroup('erase', 'eraser', eraseOptions, 'eraser options')}

          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="draw-tb-btn"
              style={BTN}
              title="Colour · click to choose"
              aria-label="Colour"
              aria-expanded={openMenu === 'color'}
              onClick={(e) => toggleMenu('color', e)}
            >
              <Swatch color={color} active={false} />
            </button>
            {moreButton('color', 'colours')}
            {openMenu === 'color' ? (
              <div style={FLYOUT} role="group" aria-label="Colours" onKeyDown={onFlyoutKeyDown}>
                {DRAW_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    className="draw-tb-btn"
                    style={BTN}
                    title={c.label}
                    aria-label={c.label}
                    aria-pressed={color === c.value}
                    onClick={() => {
                      props.onSetColor(c.value)
                      onSetMenu(null)
                    }}
                  >
                    <Swatch color={c.value} active={color === c.value} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="draw-tb-btn"
              style={BTN}
              title="Line width · click to choose"
              aria-label="Line width"
              aria-expanded={openMenu === 'width'}
              onClick={(e) => toggleMenu('width', e)}
            >
              <WidthDot px={widthPx} color={color} />
            </button>
            {moreButton('width', 'line widths')}
            {openMenu === 'width' ? (
              <div style={FLYOUT} role="group" aria-label="Line widths" onKeyDown={onFlyoutKeyDown}>
                {WIDTH_PRESETS.map((w) => (
                  <button
                    key={w.key}
                    type="button"
                    className={`draw-tb-btn${props.widthPreset === w.key ? ' is-active' : ''}`}
                    style={BTN}
                    title={`${w.label} line`}
                    aria-label={`${w.label} line`}
                    aria-pressed={props.widthPreset === w.key}
                    onClick={() => {
                      props.onSetWidthPreset(w.key)
                      onSetMenu(null)
                    }}
                  >
                    <WidthDot px={w.px} color={color} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <div style={{ width: 26, height: 1, background: 'rgba(255,255,255,.14)', margin: '3px 0' }} />

          <button
            type="button"
            className="draw-tb-btn"
            style={{ ...BTN, height: 34, borderRadius: 7, border: 0 }}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!props.canUndo}
            onClick={props.onUndo}
          >
            <Icon d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" size={18} />
          </button>
          <button
            type="button"
            className="draw-tb-btn"
            style={{ ...BTN, height: 34, borderRadius: 7, border: 0 }}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            disabled={!props.canRedo}
            onClick={props.onRedo}
          >
            <Icon d="M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3" size={18} />
          </button>
          <button
            type="button"
            className="draw-tb-save"
            style={{ ...BTN, border: 0, position: 'relative' }}
            title={
              props.pendingSavedEdits > 0
                ? `Save frame with drawings as a picture (Ctrl+S) — ${props.pendingSavedEdits} change${props.pendingSavedEdits === 1 ? '' : 's'} to saved drawings not saved yet`
                : 'Save frame with drawings as a picture (Ctrl+S)'
            }
            aria-label={props.pendingSavedEdits > 0 ? 'Save frame with drawings (unsaved changes)' : 'Save frame with drawings'}
            disabled={!props.canSave}
            onClick={props.onSave}
          >
            <Icon d="M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7" size={18} />
            {props.pendingSavedEdits > 0 ? (
              <span
                aria-hidden="true"
                style={{ position: 'absolute', top: 3, right: 3, width: 8, height: 8, borderRadius: 4, background: '#f0c060', border: '1px solid rgba(14,22,33,.9)' }}
              />
            ) : null}
          </button>
        </>
      )}

      <button
        type="button"
        className="draw-tb-btn"
        title={props.mini ? 'Show all drawing tools' : 'Shrink the toolbar to one button'}
        aria-label={props.mini ? 'Expand toolbar' : 'Shrink toolbar'}
        aria-expanded={!props.mini}
        onClick={props.onToggleMini}
        style={{ width: 38, height: 24, padding: 0, borderRadius: 6, border: 0, color: '#9fb0c0', fontSize: 13 }}
      >
        {props.mini ? '▾' : '▴'}
      </button>

      {props.live ? (
        <div
          title="Drawings are showing live on the projector"
          aria-label="Live on projector"
          role="img"
          style={{ width: 8, height: 8, borderRadius: '50%', background: '#3ddc84', boxShadow: '0 0 6px #3ddc84', margin: '2px 0 3px' }}
        />
      ) : null}
    </div>
  )
}
