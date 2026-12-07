import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { contar } from "../../../compartido/utilidades/plural";
import FormulaLinesEditor from "./FormulaLinesEditor";

/*
 * Procesos internos de una fórmula (opcional): cada proceso tiene nombre, instrucciones y sus
 * propios componentes. El mismo material puede estar en más de un proceso; el total por
 * componente lo calcula el servidor. Los procesos se pliegan para fórmulas grandes (D-007).
 */
export default function ProcesosFormula({
  processes,
  components,
  limit,
  maxProcesses,
  disabled,
  newProcess,
  onChange,
}) {
  const update = (key, patch) =>
    onChange(processes.map((process) => (process.key === key ? { ...process, ...patch } : process)));

  function move(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= processes.length) return;
    const next = [...processes];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  return (
    <div className="formula-processes">
      <p className="formula-output" role="status">
        <strong>{contar(processes.length, "proceso", "procesos")}</strong>
        <small>
          {" "}· Podés usar el mismo material en más de un proceso: la fórmula suma los totales.
        </small>
      </p>

      {processes.map((process, index) => {
        const pending = process.lines.length === 0;
        return (
          <details key={process.key} className="formula-process" open={processes.length <= 4 || pending}>
            <summary>
              <span className="mod-chip">{index + 1}</span>
              <strong>{process.name.trim() || "Proceso sin nombre"}</strong>
              <span className="mod-muted">{contar(process.lines.length, "componente", "componentes")}</span>
            </summary>
            <div className="formula-process-body">
              <div className="formula-process-head">
                <label>
                  Nombre del proceso
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={process.name}
                    disabled={disabled}
                    placeholder="Ej.: Preparación, Mezcla, Terminación…"
                    onChange={(event) => update(process.key, { name: event.target.value })}
                  />
                </label>
                {!disabled && (
                  <div className="formula-process-actions">
                    <button type="button" className="production-icon" aria-label="Subir proceso"
                      disabled={index === 0} onClick={() => move(index, -1)}>
                      <ArrowUp size={17} />
                    </button>
                    <button type="button" className="production-icon" aria-label="Bajar proceso"
                      disabled={index === processes.length - 1} onClick={() => move(index, 1)}>
                      <ArrowDown size={17} />
                    </button>
                    <button type="button" className="production-icon" aria-label={`Quitar el proceso ${process.name || index + 1}`}
                      disabled={processes.length <= 1}
                      onClick={() => onChange(processes.filter((entry) => entry.key !== process.key))}>
                      <Trash2 size={17} />
                    </button>
                  </div>
                )}
              </div>
              <label>
                Instrucciones o recordatorios (opcional)
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={process.instructions}
                  disabled={disabled}
                  placeholder="Ej.: orden de carga, tiempos, temperaturas, controles…"
                  onChange={(event) => update(process.key, { instructions: event.target.value })}
                />
              </label>
              <FormulaLinesEditor
                components={components}
                lines={process.lines}
                baseline={process.baseline}
                limit={limit}
                disabled={disabled}
                onChange={(next) => update(process.key, { lines: next })}
              />
            </div>
          </details>
        );
      })}

      {!disabled && (
        <button
          type="button"
          className="button outline"
          disabled={processes.length >= maxProcesses}
          onClick={() => onChange([...processes, newProcess(`Proceso ${processes.length + 1}`)])}
        >
          <Plus size={16} aria-hidden="true" /> Agregar proceso
        </button>
      )}
      {processes.length >= maxProcesses && (
        <p className="production-form-error" role="alert">Se alcanzó el máximo de {maxProcesses} procesos.</p>
      )}
    </div>
  );
}
