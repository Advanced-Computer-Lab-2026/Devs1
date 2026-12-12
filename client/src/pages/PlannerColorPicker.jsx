import { useId, useRef, useState } from "react";

const presets = ["#087f8c", "#497cc4", "#9871bd", "#41916a", "#cf9347", "#c65b68"];
const rgb = hex => [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16));
const hex = channels => `#${channels.map(channel => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
function hsv(color) {
  const [r, g, b] = rgb(color).map(channel => channel / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
  const h = !delta ? 0 : max === r ? ((g - b) / delta + 6) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { h: h * 60, s: max ? delta / max : 0, v: max };
}
function fromHsv(h, s, v) {
  const channel = n => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return hex([channel(5), channel(3), channel(1)]);
}

export default function PlannerColorPicker({ value, onChange, disabled, alwaysOpen = false }) {
  const id = useId(), trigger = useRef(null);
  const [open, setOpen] = useState(false), [draft, setDraft] = useState(null);
  const [selection, setSelection] = useState(() => ({ color: value, ...hsv(value) }));
  const current = selection.color === value ? selection : hsv(value), channels = rgb(value);
  const hue = current.h;
  const choose = (color, next = hsv(color)) => { setSelection({ ...next, color }); setDraft(null); onChange(color); };
  const close = () => { setOpen(false); setDraft(null); trigger.current?.focus(); };
  const pickSpectrum = event => {
    const rect = event.currentTarget.getBoundingClientRect();
    const saturation = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const brightness = 1 - Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    choose(fromHsv(hue, saturation, brightness), { h: hue, s: saturation, v: brightness });
  };
  return <>
    <div className="planner-field"><label id={`${id}-label`}>Color</label>{alwaysOpen ? <div className="planner-color-trigger" role="img" aria-label={`Color ${value}`}><span style={{ backgroundColor: value }} /></div> : <button ref={trigger} type="button" className="planner-color-trigger" aria-labelledby={`${id}-label`} aria-expanded={open} aria-controls={`${id}-panel`} disabled={disabled} onClick={() => { setOpen(!open); setDraft(null); }}><span style={{ backgroundColor: value }} /></button>}</div>
    {(alwaysOpen || open) && <div id={`${id}-panel`} className="planner-color-picker-panel" role="group" aria-label="Category color picker">
      <header><span>Choose color</span>{!alwaysOpen && <button type="button" aria-label="Close color picker" onClick={close}>✕</button>}</header>
      <div className="planner-color-spectrum" aria-hidden="true" style={{ backgroundColor: `hsl(${hue} 100% 50%)` }}
        onPointerDown={event => { if (disabled || event.button !== 0) return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); pickSpectrum(event); }}
        onPointerMove={event => { if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) pickSpectrum(event); }}>
        <span style={{ left: `${current.s * 100}%`, top: `${(1 - current.v) * 100}%`, backgroundColor: value }} />
      </div>
      <label className="planner-color-hue-label">Hue<input className="planner-color-hue" type="range" min="0" max="359" step="1" value={Math.round(hue) % 360} disabled={disabled} onChange={event => { const nextHue = Number(event.target.value); choose(fromHsv(nextHue, current.s, current.v), { ...current, h: nextHue }); }} /></label>
      <div className="planner-color-values"><label>Hex<input aria-label="Hex color" value={draft ?? value} maxLength={7} pattern="#[0-9a-fA-F]{6}" required spellCheck={false} disabled={disabled} onBlur={() => setDraft(null)} onChange={event => { const next = event.target.value; setDraft(next); if (/^#[0-9a-fA-F]{6}$/.test(next)) onChange(next.toLowerCase()); }} /></label>
        {channels.map((channel, index) => <label key={index}>{["R", "G", "B"][index]}<input type="number" aria-label={["Red", "Green", "Blue"][index]} min="0" max="255" step="1" value={channel} disabled={disabled} onChange={event => { const next = [...channels]; next[index] = Math.max(0, Math.min(255, Number(event.target.value) || 0)); choose(hex(next)); }} /></label>)}
      </div>
      <div className="planner-color-presets" role="group" aria-label="Preset colors">{presets.map(color => <button type="button" key={color} aria-label={`Use ${color}`} aria-pressed={value.toLowerCase() === color} disabled={disabled} style={{ "--planner-preset-color": color }} onClick={() => choose(color)} />)}</div>
    </div>}
  </>;
}
