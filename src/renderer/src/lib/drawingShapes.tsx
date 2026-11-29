// Shared vector-shape rendering for the Stage draw overlay and its projector
// mirror -- the same `Shape[]` list (see `@shared/types`) drives both SVG
// renders and the Ctrl+S flattened-PNG canvas draw, so there is exactly one
// place that knows what a shape looks like.
//
// Shape coordinates are always in the recording's native media pixel space
// (see the comment on `Shape` in `@shared/types`). Both this component's SVG
// (via `viewBox` + the default `preserveAspectRatio="xMidYMid meet"`) and the
// `<video>`/`<img>` element it overlays (via `maxWidth/maxHeight: 100%`) fit
// that into their box with the same centered "contain" behavior, so the two
// always line up without this component needing to know the container's
// pixel size.
import type { Point, Shape } from '@shared/types'

/** How long a laser stroke takes to fade out (both sides, and the projector). */
export const LASER_FADE_MS = 1000
/** The laser pointer's colour. */
export const LASER_COLOR = '#ff4d4d'

/** 1 for anything permanent; fades to 0 over `LASER_FADE_MS` for a laser stroke. */
export function shapeOpacity(shape: Shape, now: number): number {
  if (shape.kind !== 'laser') return 1
  return Math.max(0, 1 - (now - shape.createdAt) / LASER_FADE_MS)
}

export function isShapeExpired(shape: Shape, now: number): boolean {
  return shape.kind === 'laser' && shapeOpacity(shape, now) <= 0
}

function arrowHeadPoints(from: Point, to: Point, size: number): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const a1 = angle + Math.PI * 0.85
  const a2 = angle - Math.PI * 0.85
  const p1 = { x: to.x + size * Math.cos(a1), y: to.y + size * Math.sin(a1) }
  const p2 = { x: to.x + size * Math.cos(a2), y: to.y + size * Math.sin(a2) }
  return `${to.x},${to.y} ${p1.x},${p1.y} ${p2.x},${p2.y}`
}

function polylinePoints(points: Point[]): string {
  return points.map((p) => `${p.x},${p.y}`).join(' ')
}

/** Renders a list of shapes as an absolutely-positioned, pointer-events-none SVG layer sized to the recording's native media dimensions. */
export function DrawingLayer({
  shapes,
  mediaW,
  mediaH,
  now
}: {
  shapes: Shape[]
  mediaW: number
  mediaH: number
  now: number
}): JSX.Element | null {
  if (!mediaW || !mediaH) return null

  return (
    <svg
      viewBox={`0 0 ${mediaW} ${mediaH}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'visible' }}
    >
      {shapes.map((shape) => {
        const opacity = shapeOpacity(shape, now)
        if (opacity <= 0) return null

        switch (shape.kind) {
          case 'pen':
          case 'laser':
            if (shape.points.length < 2) return null
            return (
              <polyline
                key={shape.id}
                points={polylinePoints(shape.points)}
                fill="none"
                stroke={shape.color}
                strokeWidth={shape.width}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={opacity}
              />
            )
          case 'line':
            return (
              <line
                key={shape.id}
                x1={shape.from.x}
                y1={shape.from.y}
                x2={shape.to.x}
                y2={shape.to.y}
                stroke={shape.color}
                strokeWidth={shape.width}
                strokeLinecap="round"
                opacity={opacity}
              />
            )
          case 'arrow':
            return (
              <g key={shape.id} opacity={opacity}>
                <line x1={shape.from.x} y1={shape.from.y} x2={shape.to.x} y2={shape.to.y} stroke={shape.color} strokeWidth={shape.width} strokeLinecap="round" />
                <polygon points={arrowHeadPoints(shape.from, shape.to, 3 * shape.width)} fill={shape.color} />
              </g>
            )
          case 'circle': {
            const cx = (shape.from.x + shape.to.x) / 2
            const cy = (shape.from.y + shape.to.y) / 2
            const rx = Math.abs(shape.to.x - shape.from.x) / 2
            const ry = Math.abs(shape.to.y - shape.from.y) / 2
            return <ellipse key={shape.id} cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={shape.color} strokeWidth={shape.width} opacity={opacity} />
          }
          case 'rect': {
            const x = Math.min(shape.from.x, shape.to.x)
            const y = Math.min(shape.from.y, shape.to.y)
            const w = Math.abs(shape.to.x - shape.from.x)
            const h = Math.abs(shape.to.y - shape.from.y)
            return <rect key={shape.id} x={x} y={y} width={w} height={h} fill="none" stroke={shape.color} strokeWidth={shape.width} opacity={opacity} />
          }
          case 'text': {
            const boxW = Math.max(shape.fontSize, shape.text.length * shape.fontSize * 0.6) + 8
            const boxH = shape.fontSize * 1.4
            return (
              <g key={shape.id} opacity={opacity}>
                {shape.bg ? <rect x={shape.at.x - 4} y={shape.at.y - shape.fontSize} width={boxW} height={boxH} fill={shape.bg} rx={3} /> : null}
                <text x={shape.at.x} y={shape.at.y} fill={shape.color} fontSize={shape.fontSize} fontFamily="Consolas, monospace">
                  {shape.text}
                </text>
              </g>
            )
          }
          default:
            return null
        }
      })}
    </svg>
  )
}

/** Composites non-laser shapes onto a 2D canvas already sized to the recording's native media dimensions (used for the Ctrl+S annotated save). */
export function drawShapesToCanvas(ctx: CanvasRenderingContext2D, shapes: Shape[]): void {
  for (const shape of shapes) {
    if (shape.kind === 'laser') continue
    ctx.save()
    ctx.strokeStyle = shape.color
    ctx.fillStyle = shape.color
    ctx.lineWidth = shape.width
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    switch (shape.kind) {
      case 'pen': {
        if (shape.points.length >= 2) {
          ctx.beginPath()
          ctx.moveTo(shape.points[0].x, shape.points[0].y)
          for (const p of shape.points.slice(1)) ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }
        break
      }
      case 'line': {
        ctx.beginPath()
        ctx.moveTo(shape.from.x, shape.from.y)
        ctx.lineTo(shape.to.x, shape.to.y)
        ctx.stroke()
        break
      }
      case 'arrow': {
        ctx.beginPath()
        ctx.moveTo(shape.from.x, shape.from.y)
        ctx.lineTo(shape.to.x, shape.to.y)
        ctx.stroke()
        const size = 3 * shape.width
        const angle = Math.atan2(shape.to.y - shape.from.y, shape.to.x - shape.from.x)
        const a1 = angle + Math.PI * 0.85
        const a2 = angle - Math.PI * 0.85
        ctx.beginPath()
        ctx.moveTo(shape.to.x, shape.to.y)
        ctx.lineTo(shape.to.x + size * Math.cos(a1), shape.to.y + size * Math.sin(a1))
        ctx.lineTo(shape.to.x + size * Math.cos(a2), shape.to.y + size * Math.sin(a2))
        ctx.closePath()
        ctx.fill()
        break
      }
      case 'circle': {
        const cx = (shape.from.x + shape.to.x) / 2
        const cy = (shape.from.y + shape.to.y) / 2
        const rx = Math.abs(shape.to.x - shape.from.x) / 2
        const ry = Math.abs(shape.to.y - shape.from.y) / 2
        ctx.beginPath()
        ctx.ellipse(cx, cy, Math.max(rx, 0.01), Math.max(ry, 0.01), 0, 0, Math.PI * 2)
        ctx.stroke()
        break
      }
      case 'rect': {
        const x = Math.min(shape.from.x, shape.to.x)
        const y = Math.min(shape.from.y, shape.to.y)
        ctx.strokeRect(x, y, Math.abs(shape.to.x - shape.from.x), Math.abs(shape.to.y - shape.from.y))
        break
      }
      case 'text': {
        ctx.font = `${shape.fontSize}px Consolas, monospace`
        ctx.textBaseline = 'alphabetic'
        if (shape.bg) {
          const boxW = Math.max(shape.fontSize, shape.text.length * shape.fontSize * 0.6) + 8
          const boxH = shape.fontSize * 1.4
          ctx.fillStyle = shape.bg
          ctx.fillRect(shape.at.x - 4, shape.at.y - shape.fontSize, boxW, boxH)
          ctx.fillStyle = shape.color
        }
        ctx.fillText(shape.text, shape.at.x, shape.at.y)
        break
      }
    }
    ctx.restore()
  }
}
