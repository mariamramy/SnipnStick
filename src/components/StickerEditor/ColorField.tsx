// A row of ready-made colors plus a "custom" swatch that opens the full color
// picker (on iPad: the system color wheel). Big round targets for fingers.

const SWATCHES = ['#ffffff', '#000000', '#fff4e0', '#ffd6e8', '#e3d7ff', '#cfe8ff', '#d3f5df', '#fff1a8', '#ef4444', '#9ca3af']

interface ColorFieldProps {
    label: string
    value: string
    onChange: (hex: string) => void
}

export default function ColorField({ label, value, onChange }: ColorFieldProps) {
    const isCustom = !SWATCHES.includes(value.toLowerCase())
    return (
        <div className="color-field">
            <span className="color-field-label">{label}</span>
            <div className="color-swatches" role="radiogroup" aria-label={label}>
                {SWATCHES.map((c) => (
                    <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={value.toLowerCase() === c}
                        aria-label={c}
                        className={`color-swatch ${value.toLowerCase() === c ? 'selected' : ''}`}
                        style={{ background: c }}
                        onClick={() => onChange(c)}
                    />
                ))}
                <label className={`color-swatch custom ${isCustom ? 'selected' : ''}`} title="Pick any color"
                    style={isCustom ? { background: value } : undefined}>
                    <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
                </label>
            </div>
        </div>
    )
}
