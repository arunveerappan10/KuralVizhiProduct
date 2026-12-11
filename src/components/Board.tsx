import { useRef, type MouseEvent } from 'react'
import type { BoardObject, BoardSnapshot } from '../core'

interface BoardProps {
  snapshot: BoardSnapshot
  description?: string
  highlightId?: string
  onPoint?: (x: number, y: number, objectId?: string) => void
  /** Names an unlabelled or empty board in Tamil. */
  tamil?: boolean
}

function ObjectDrawing({ object }: { object: BoardObject }) {
  const { x, y, width: w, height: h, type, label } = object
  const stroke = object.color || '#245f55'
  const shape = {
    fill: '#bfe5cd',
    fillOpacity: 0.47,
    stroke,
    strokeWidth: 3,
    strokeLinejoin: 'round' as const,
  }
  if (type === 'triangle') return <path d={`M${x},${y} v${h} h${w} Z`} {...shape} />
  if (type === 'rectangle') return <rect x={x} y={y} width={w} height={h} rx="3" {...shape} />
  if (type === 'ellipse')
    return <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...shape} />
  if (type === 'angle') return <path d={`M${x},${y} h${w} v${h} h-${w} Z`} {...shape} />
  if (type === 'line') {
    const down = object.slope === 'down'
    const endpoints = { x1: x, y1: down ? y : y + h, x2: x + w, y2: down ? y + h : y }
    return (
      <>
        <line {...endpoints} stroke="transparent" strokeWidth="18" />
        <line {...endpoints} stroke={stroke} strokeWidth="4" strokeLinecap="round" />
      </>
    )
  }
  const math = type === 'number' || type === 'equation'
  const size = Math.max(
    8,
    Math.min(math ? 50 : 29, h * 0.82, (w * 1.72) / Math.max(1, Array.from(label).length)),
  )
  return (
    <>
      <rect x={x} y={y} width={w} height={h} fill="transparent" />
      <text
        x={x + w / 2}
        y={y + h / 2}
        dominantBaseline="central"
        textAnchor="middle"
        fill={object.color || '#1d3937'}
        fontFamily={math ? 'Georgia, serif' : 'inherit'}
        fontSize={size}
        fontStyle={math ? 'italic' : undefined}
      >
        {label}
      </text>
    </>
  )
}

export function Board({ snapshot, description, highlightId, onPoint, tamil = false }: BoardProps) {
  const svg = useRef<SVGSVGElement>(null)
  function point(event: MouseEvent<SVGElement>, objectId?: string) {
    if (!onPoint || !svg.current) return
    const ctm = svg.current.getScreenCTM()
    if (!ctm) return
    const position = new DOMPoint(event.clientX, event.clientY).matrixTransform(ctm.inverse())
    onPoint(
      Math.min(760, Math.max(0, Math.round(position.x))),
      Math.min(360, Math.max(0, Math.round(position.y))),
      objectId,
    )
  }
  return (
    <svg
      ref={svg}
      className="lesson-board"
      viewBox="0 0 760 360"
      role={onPoint ? 'group' : 'img'}
      aria-label={snapshot.label || (tamil ? 'பாடப் பலகை' : 'Lesson whiteboard')}
      onClick={(event) => point(event)}
    >
      <title>{snapshot.label}</title>
      <desc>
        {description || snapshot.objects.map((o) => o.description || o.label).join('. ') || (tamil ? 'பலகை காலியாக உள்ளது.' : 'The board is empty.')}
      </desc>
      {snapshot.objects.map((object) => {
        const selected = object.id === highlightId
        const selectAtCenter = () =>
          onPoint?.(object.x + object.width / 2, object.y + object.height / 2, object.id)
        return (
          <g
            key={object.id}
            className={onPoint ? 'board-object interactive' : 'board-object'}
            aria-label={object.label}
            role={onPoint ? 'button' : undefined}
            tabIndex={onPoint ? 0 : undefined}
            aria-pressed={onPoint ? selected : undefined}
            onClick={(event) => {
              event.stopPropagation()
              point(event, object.id)
            }}
            onKeyDown={(event) => {
              if (onPoint && ['Enter', ' '].includes(event.key)) {
                event.preventDefault()
                selectAtCenter()
              }
            }}
          >
            {selected && object.type !== 'line' && (
              <rect
                x={object.x - 5}
                y={object.y - 5}
                width={object.width + 10}
                height={object.height + 10}
                rx="6"
                fill="#ffcd64"
                fillOpacity=".32"
                stroke="#a76409"
                strokeDasharray="5 4"
                strokeWidth="2"
                pointerEvents="none"
              />
            )}
            {selected && object.type === 'line' && (
              <line
                x1={object.x}
                y1={object.slope === 'down' ? object.y : object.y + object.height}
                x2={object.x + object.width}
                y2={object.slope === 'down' ? object.y + object.height : object.y}
                stroke="#f8bd53"
                strokeWidth="13"
                strokeLinecap="round"
              />
            )}
            <ObjectDrawing object={object} />
          </g>
        )
      })}
    </svg>
  )
}

export default Board
