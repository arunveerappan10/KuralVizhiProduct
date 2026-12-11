type WaveProps = { x: number; y: number; color?: string; scale?: number }
function Wave({ x, y, color = 'currentColor', scale = 1 }: WaveProps) {
  return (
    <g
      transform={`translate(${x} ${y}) scale(${scale})`}
      stroke={color}
      strokeWidth="2.7"
      strokeLinecap="round"
    >
      {[4, 10, 18, 9, 26, 32, 15, 22, 10, 5].map((n, i) => (
        <path key={i} d={`M${i * 4.5} ${-n / 2}v${n}`} />
      ))}
    </g>
  )
}

/** A chalkboard example of a spoken reference pointing to a specific vertex, with the teacher's words in either language. */
export function ChalkDiagram({ tamil = false }: { tamil?: boolean }) {
  const words = tamil ? '“இந்தக் கோணம்”' : '“this angle”'
  return (
    <svg
      className="chalk-diagram"
      viewBox="0 0 450 284"
      role="img"
      aria-label={tamil ? 'கரும்பலகையில், ஆசிரியர் சொன்ன ‘இந்தக் கோணம்’ என்ற சொற்கள் B முனையில் உள்ள செங்கோணத்தைச் சுட்டுகின்றன.'
        : "On a chalkboard, a teacher's words ‘this angle’ point to the right angle at B."}
    >
      <defs>
        <pattern
          id="chalk-hatch"
          patternUnits="userSpaceOnUse"
          width="8"
          height="8"
          patternTransform="rotate(39)"
        >
          <path d="M0 0v8" stroke="#9ed8a5" strokeWidth="1" opacity=".22" />
        </pattern>
        <linearGradient id="triangle-wash" x2="1" y2="1">
          <stop stopColor="#85be93" stopOpacity=".23" />
          <stop offset="1" stopColor="#59a288" stopOpacity=".07" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="#95c2a5" opacity=".38" strokeWidth="1">
        <path d="M44 232h350M85 251V37" strokeDasharray="3 6" />
        <path d="M339 54h9m-4.5-4.5v9M45 177h7m-3.5-3.5v7m328-68h7m-3.5-3.5v7" />
        <path d="M318 79c5-22 9 22 15 2s10 14 15 0 8 4 13 0" />
      </g>
      <g transform="rotate(-4 210 150)">
        <path d="M102 44L102 213L344 213Z" fill="url(#triangle-wash)" />
        <path
          d="M102 44L102 213L344 213Z"
          fill="url(#chalk-hatch)"
          stroke="#daf4c2"
          strokeWidth="2.9"
          strokeLinejoin="round"
        />
        <path d="M103 45l-2 166 242 3" fill="none" stroke="#e5f6d0" strokeOpacity=".4" strokeWidth="1" />
        <path d="M102 190h23v23" fill="none" stroke="#a9e7a4" strokeWidth="2" />
        <path d="M102 190h23v23h-23z" fill="#8dc993" opacity=".23" />
        <path d="M315 213q0-8 6-16" stroke="#c7dfad" fill="none" />
        <g fill="#dbedc4" fontFamily="Georgia,serif" fontStyle="italic">
          <text x="83" y="38" fontSize="20">
            A
          </text>
          <text x="80" y="232" fontSize="20">
            B
          </text>
          <text x="351" y="223" fontSize="20">
            C
          </text>
          <text x="78" y="134" fontSize="20" fill="#9bc7a7">
            a
          </text>
          <text x="232" y="238" fontSize="20" fill="#9bc7a7">
            b
          </text>
          <text x="225" y="119" fontSize="20" fill="#9bc7a7">
            c
          </text>
        </g>
        <circle cx="102" cy="213" r="15" fill="none" stroke="#b7ec9c" strokeDasharray="3 4" />
        <circle cx="102" cy="213" r="5" fill="#d5f8a9" />
        <circle cx="102" cy="44" r="3.5" fill="#e0f2c5" />
        <circle cx="344" cy="213" r="3.5" fill="#e0f2c5" />
      </g>
      <text
        x="218"
        y="42"
        transform="rotate(-6 240 50)"
        fill="#a4cbb0"
        fontSize="24"
        fontFamily="Georgia,serif"
        fontStyle="italic"
      >
        a² + b² = c²
      </text>
      <path
        d="M108 218C126 250 144 251 178 251"
        fill="none"
        stroke="#b4dba9"
        strokeWidth="1.4"
        strokeDasharray="4 4"
      />
      <g transform="translate(178 233) rotate(-2 60 16)">
        <rect width={tamil ? 172 : 134} height="34" rx="8" fill="#224f46" stroke="#83b69a" />
        <Wave x={13} y={17} scale={0.45} color="#d5f5b5" />
        <text x="40" y="22" fill="#e0f6ca" fontSize={tamil ? 13.5 : 15} fontFamily="Georgia,serif" fontStyle={tamil ? 'normal' : 'italic'}>
          {words}
        </text>
      </g>
    </svg>
  )
}

export function LessonArt({ geometry = false }: { geometry?: boolean }) {
  return (
    <svg
      className={'lesson-art ' + (geometry ? 'geometry-art' : 'algebra-art')}
      viewBox="0 0 460 110"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <defs>
        <pattern
          id={geometry ? 'geometry-dots' : 'algebra-grid'}
          width="16"
          height="16"
          patternUnits="userSpaceOnUse"
        >
          {geometry ? (
            <circle cx="1" cy="1" r="1" fill="#697894" opacity=".24" />
          ) : (
            <path d="M16 0H0v16" fill="none" stroke="#688472" opacity=".14" />
          )}
        </pattern>
      </defs>
      <rect width="460" height="110" fill={geometry ? '#e8eaf1' : '#e7efde'} />
      <rect width="460" height="110" fill={geometry ? 'url(#geometry-dots)' : 'url(#algebra-grid)'} />
      {geometry ? (
        <g stroke="#566480" fill="none" strokeLinejoin="round">
          <g transform="translate(163 10) rotate(-5 82 40)">
            <path d="M5 9v69h154Z" strokeWidth="2.5" fill="#bfc4d4" fillOpacity=".47" />
            <path d="M5 64h14v14" strokeWidth="1.6" />
            <g stroke="none" fill="#586180" fontFamily="Georgia" fontSize="17" fontStyle="italic">
              <text x="-10" y="8">
                A
              </text>
              <text x="-12" y="87">
                B
              </text>
              <text x="165" y="85">
                C
              </text>
              <text x="73" y="38">
                c
              </text>
            </g>
          </g>
          <path d="M367 28l10-12 18 14-14 15Z" opacity=".22" />
          <text
            x="41"
            y="80"
            transform="rotate(-10 41 80)"
            stroke="none"
            fill="#748099"
            fontFamily="Georgia"
            fontStyle="italic"
            fontSize="23"
            opacity=".45"
          >
            90°
          </text>
        </g>
      ) : (
        <g fontFamily="Georgia,serif" fontStyle="italic">
          <g transform="rotate(-4 220 60)">
            <text x="100" y="72" fontSize="42" fill="#375c46">
              3x + 7 = 22
            </text>
            <path d="M185 81q17 3 36-2" fill="none" stroke="#84a15f" strokeWidth="2.5" />
          </g>
          <text x="372" y="37" fontSize="23" fill="#739171" opacity=".55" transform="rotate(8 372 37)">
            x = ?
          </text>
          <path
            d="M18 84q28-8 47-27m-12 1 13-2-4 13"
            stroke="#83a188"
            strokeWidth="1.8"
            opacity=".55"
            fill="none"
          />
        </g>
      )}
    </svg>
  )
}
