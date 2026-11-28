import { Table2, BarChart3 } from 'lucide-react'
import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Panel, PanelHeader } from '../ui/Panel.jsx'

/** Shared recharts styling, matching the dashboard's existing chart look. */
export const axisTick = { fontSize: 10, fill: 'rgb(var(--c-faint))' }
export const tooltipStyle = {
  contentStyle: {
    background: 'rgb(var(--c-raised))',
    border: '1px solid rgb(var(--c-line) / 0.14)',
    borderRadius: 12,
    fontSize: 11,
    boxShadow: 'var(--shadow-pop)',
    color: 'rgb(var(--c-ink))',
  },
  labelStyle: { color: 'rgb(var(--c-ink))', fontWeight: 600 },
  itemStyle: { color: 'rgb(var(--c-muted))' },
  cursor: { fill: 'rgb(var(--c-line) / 0.06)' },
}

/**
 * A chart panel with a "table" toggle so every chart's numbers are also
 * readable as text (screen readers, colour-vision differences, exact values).
 */
export default function ChartCard({ title, subtitle, icon, table, empty, emptyText = 'No data in this period.', height = 200, children, className, action }) {
  const [showTable, setShowTable] = useState(false)
  return (
    <Panel className={className}>
      <PanelHeader
        title={title}
        subtitle={subtitle}
        icon={icon}
        action={
          <div className="flex items-center gap-1">
            {action}
            {table && !empty && (
              <button
                type="button"
                onClick={() => setShowTable((v) => !v)}
                aria-pressed={showTable}
                aria-label={showTable ? `Show ${title} as a chart` : `Show ${title} as a table`}
                title={showTable ? 'Show chart' : 'Show table'}
                className="rounded-md p-1.5 text-faint transition-colors hover:bg-line/10 hover:text-ink"
              >
                {showTable ? <BarChart3 size={13} /> : <Table2 size={13} />}
              </button>
            )}
          </div>
        }
      />
      <div className="px-3 pb-3 pt-2">
        {empty ? (
          <p className="flex items-center justify-center text-2xs text-faint" style={{ height: Math.min(height, 120) }}>
            {emptyText}
          </p>
        ) : showTable && table ? (
          <div className="max-h-72 overflow-auto">
            <table className="w-full text-left text-2xs">
              <thead className="sticky top-0 bg-surface">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c} className="px-2 py-1.5 font-semibold text-muted">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className="border-t hairline">
                    {r.map((v, j) => (
                      <td key={j} className={j === 0 ? 'px-2 py-1 text-ink' : 'px-2 py-1 font-mono tabular-nums text-muted'}>
                        {v}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ height }}>{children}</div>
        )}
      </div>
    </Panel>
  )
}

/** Single-series vertical bars (accent colour, no legend: the title names the series). */
export function SimpleBars({ data, dataKey, xKey = 'label', name, unit = '', color = 'rgb(var(--c-accent))', highlight }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -20 }} barCategoryGap="22%">
        <CartesianGrid stroke="rgb(var(--c-line))" strokeOpacity={0.07} vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
        <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} width={40} />
        <Tooltip {...tooltipStyle} formatter={(v) => [`${v}${unit}`, name]} />
        <Bar dataKey={dataKey} name={name} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false}>
          {data.map((d, i) => (
            <Cell key={i} fill={color} fillOpacity={highlight && !highlight(d) ? 0.45 : 1} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}

/** Single-series line for percentages (0–100), gaps where there is no data. */
export function PercentLine({ data, dataKey, xKey = 'label', name }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 10, bottom: 0, left: -20 }}>
        <CartesianGrid stroke="rgb(var(--c-line))" strokeOpacity={0.07} vertical={false} />
        <XAxis dataKey={xKey} tick={axisTick} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
        <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tick={axisTick} axisLine={false} tickLine={false} width={40} unit="%" />
        <Tooltip {...tooltipStyle} cursor={{ stroke: 'rgb(var(--c-line))', strokeOpacity: 0.2 }} formatter={(v) => [v === null ? 'no habits due' : `${v}%`, name]} />
        <Line type="monotone" dataKey={dataKey} name={name} stroke="rgb(var(--c-accent))" strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: 'rgb(var(--c-accent))' }} activeDot={{ r: 5 }} connectNulls={false} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  )
}
