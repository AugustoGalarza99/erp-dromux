import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Plus, Save, Trash2 } from 'lucide-react';
import AvisoError from '../../../compartido/componentes/AvisoError';
import Boton from '../../../compartido/componentes/Boton';
import Campo from '../../../compartido/componentes/Campo';
import Contenido from '../../../compartido/componentes/Contenido';
import Esqueleto from '../../../compartido/componentes/Esqueleto';
import Tarjeta from '../../../compartido/componentes/Tarjeta';
import { useAuth } from '../../../compartido/contextos/AuthContext';
import { documentSettings, saveDocumentControls, saveDocumentSettings } from '../../produccion/compartido/productionDocuments';
import { notifyError, notifySuccess, friendlyError } from '../../../compartido/utilidades/notifications';

const empty = { logo_data: '', document_code: 'OP', revision: '01', labels: '', controls: [] };
const MAX_LABELS = 12;
const MAX_CONTROLS = 12;
const newControl = () => ({ nombre: '', unidad: '', referencia: '', activo: true });

async function readLogo(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2_000_000) {
    throw new Error('Seleccioná un logo PNG, JPG o WebP de hasta 2 MB.');
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const ratio = Math.min(1, 360 / bitmap.width, 160 / bitmap.height);
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const data = canvas.toDataURL('image/png');
  if (data.length > 120000) throw new Error('El logo es demasiado complejo. Usá una imagen más simple.');
  return data;
}

const labelList = (text) => text.split('\n').map((line) => line.trim()).filter(Boolean);

export default function ProductionDocumentSettings() {
  const { activeCompanyId: company, user, role } = useAuth();
  const client = useQueryClient();
  const fileRef = useRef(null);
  const [form, setForm] = useState(empty);
  const [saved, setSaved] = useState(JSON.stringify(empty));
  const [busy, setBusy] = useState(false);
  const canEdit = role === 'administrador';

  const query = useQuery({
    queryKey: ['production-document-settings', user?.id, company],
    queryFn: () => documentSettings(company),
    enabled: Boolean(company),
  });
  useEffect(() => {
    const next = query.data
      ? { ...query.data, labels: (query.data.observation_labels ?? []).join('\n'), controls: query.data.controls ?? [] }
      : empty;
    setForm(next);
    setSaved(JSON.stringify(next));
  }, [query.data, company]);

  const labels = labelList(form.labels);
  const tooMany = labels.length > MAX_LABELS;
  const dirty = JSON.stringify(form) !== saved;

  const names = form.controls.map((control) => control.nombre.trim().toLowerCase());
  const controlError = (index) => {
    if (names[index].length < 2) return 'Escribí un nombre de al menos 2 letras o quitá el control.';
    return names.indexOf(names[index]) !== index ? 'Ya hay un control con este nombre.' : undefined;
  };
  const controlsInvalid = form.controls.some((_, index) => controlError(index));
  const changeControl = (index, patch) => setForm({
    ...form,
    controls: form.controls.map((control, at) => (at === index ? { ...control, ...patch } : control)),
  });

  async function upload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const logo = await readLogo(file);
      setForm((current) => ({ ...current, logo_data: logo }));
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
      event.target.value = '';
    }
  }

  async function save(event) {
    event.preventDefault();
    if (busy || tooMany || controlsInvalid || query.error) return;
    setBusy(true);
    try {
      await saveDocumentSettings(company, form);
      await saveDocumentControls(company, form.controls);
      await client.invalidateQueries({ queryKey: ['production-document-settings'] });
      setSaved(JSON.stringify(form));
      notifySuccess('Formato de producción actualizado');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  // Sin los datos guardados el formulario se vería vacío, como si no hubiera formato.
  if (query.isPending) {
    return <Contenido><Esqueleto bloques={[true, true]} /></Contenido>;
  }

  return (
    <Contenido>
      {query.error && (
        <AvisoError titulo="No se pudo cargar el formato" texto={friendlyError(query.error)}
          onReintentar={() => query.refetch()} />
      )}
      {!canEdit && <p className="aj-nota">Solo el administrador puede cambiar el formato. Acá lo ves tal como está.</p>}

      <form className="aj-documentos" onSubmit={save}>
        <div className="dx-bloque">
          <Tarjeta titulo="Logo">
            <div className="dx-bloque">
              <p className="dx-nota">Aparece en el encabezado de las órdenes de fabricación y de los remitos. PNG, JPG o WebP de hasta 2 MB; se ajusta solo.</p>
              <div className="aj-logo">
                {form.logo_data
                  ? <img src={form.logo_data} alt="Logo de la empresa" />
                  : <span className="dx-nota">Sin logo</span>}
              </div>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden
                disabled={busy || !canEdit} onChange={upload} aria-label="Elegir archivo de logo" />
              <div className="dx-grupo">
                <Boton disabled={busy || !canEdit} onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={16} aria-hidden="true" /> {form.logo_data ? 'Cambiar logo' : 'Elegir logo'}
                </Boton>
                {form.logo_data && (
                  <Boton disabled={busy || !canEdit} onClick={() => setForm({ ...form, logo_data: '' })}>
                    <Trash2 size={16} aria-hidden="true" /> Quitar logo
                  </Boton>
                )}
              </div>
            </div>
          </Tarjeta>

          <Tarjeta titulo="Identificación del documento">
            <div className="dx-pares">
              <Campo etiqueta="Código del documento" required maxLength={40} disabled={!canEdit}
                value={form.document_code}
                onChange={(event) => setForm({ ...form, document_code: event.target.value })} />
              <Campo etiqueta="Revisión" required maxLength={20} disabled={!canEdit} value={form.revision}
                onChange={(event) => setForm({ ...form, revision: event.target.value })} />
            </div>
          </Tarjeta>

          <Tarjeta titulo="Campos de observación">
            <div className="dx-bloque">
              <p className="dx-nota">Un título por línea. Quien fabrica los completa en cada orden. Las órdenes ya creadas conservan los títulos que tenían.</p>
              <Campo etiqueta="Títulos" como="textarea" rows={7} disabled={!canEdit} value={form.labels}
                onChange={(event) => setForm({ ...form, labels: event.target.value })}
                placeholder={'Ej.:\nControl de calidad\nEquipo utilizado\nResponsable de liberación'}
                error={tooMany ? `${labels.length} de ${MAX_LABELS} campos: quitá algunos para poder guardar.` : undefined}
                ayuda={`${labels.length} de ${MAX_LABELS} campos`} />
            </div>
          </Tarjeta>

          <Tarjeta titulo="Controles de la hoja de producción">
            <div className="dx-bloque">
              <p className="dx-nota">Lo que se mide al fabricar. La hoja en PDF deja un renglón para anotar cada valor a mano. Las órdenes ya creadas no cambian.</p>
              {!form.controls.length && <p className="dx-nota">Todavía no hay controles: la hoja sale sin esta tabla.</p>}
              {form.controls.map((control, index) => (
                <fieldset className="aj-control" key={index} disabled={!canEdit}>
                  <legend className="sr-only">Control {index + 1}</legend>
                  <Campo etiqueta="Nombre" required maxLength={80} value={control.nombre}
                    placeholder="Ej.: Temperatura, Humedad, Peso de muestra" error={dirty ? controlError(index) : undefined}
                    onChange={(event) => changeControl(index, { nombre: event.target.value })} />
                  <Campo etiqueta="Unidad (opcional)" maxLength={20} value={control.unidad}
                    onChange={(event) => changeControl(index, { unidad: event.target.value })} />
                  <Campo etiqueta="Referencia (opcional)" maxLength={80} value={control.referencia}
                    placeholder="Ej.: entre 20 y 25"
                    onChange={(event) => changeControl(index, { referencia: event.target.value })} />
                  <div className="aj-control-pie">
                    <label className="dx-casilla">
                      <input type="checkbox" checked={control.activo}
                        onChange={(event) => changeControl(index, { activo: event.target.checked })} />
                      Aparece en el PDF
                    </label>
                    {canEdit && (
                      <Boton onClick={() => setForm({ ...form, controls: form.controls.filter((_, at) => at !== index) })}>
                        <Trash2 size={16} aria-hidden="true" /> Quitar
                      </Boton>
                    )}
                  </div>
                </fieldset>
              ))}
              {canEdit && (
                <div className="dx-grupo">
                  <Boton disabled={form.controls.length >= MAX_CONTROLS}
                    onClick={() => setForm({ ...form, controls: [...form.controls, newControl()] })}>
                    <Plus size={16} aria-hidden="true" /> Agregar control
                  </Boton>
                  <span className="dx-nota">{form.controls.length} de {MAX_CONTROLS}</span>
                </div>
              )}
            </div>
          </Tarjeta>

          {canEdit && (
            <div className={`aj-guardar ${dirty ? 'con-cambios' : ''}`}>
              <span>{dirty ? 'Tenés cambios sin guardar.' : 'Sin cambios pendientes.'}</span>
              <Boton type="submit" variante="principal" cargando={busy} disabled={!dirty || tooMany || controlsInvalid || Boolean(query.error)}>
                <Save size={16} aria-hidden="true" /> Guardar formato
              </Boton>
            </div>
          )}
        </div>

        <Tarjeta titulo="Vista previa del encabezado" className="aj-previa">
          <div className="aj-hoja">
            <div className="aj-hoja-cabeza">
              <div className="aj-hoja-logo">{form.logo_data ? <img src={form.logo_data} alt="" /> : <span>Logo</span>}</div>
              <div>
                <strong>Orden de fabricación</strong>
                <span className="dx-sub">Código {form.document_code || '—'} · Rev. {form.revision || '—'}</span>
              </div>
            </div>
            <div className="aj-hoja-lineas" aria-hidden="true"><i /><i /><i /></div>
            {labels.length > 0 && (
              <ul className="aj-hoja-campos">
                {labels.slice(0, MAX_LABELS).map((label, index) => (
                  <li key={`${label}-${index}`}><span>{label}</span><i /></li>
                ))}
              </ul>
            )}
            {form.controls.some((control) => control.activo && control.nombre.trim()) && (
              <ul className="aj-hoja-campos">
                {form.controls.filter((control) => control.activo && control.nombre.trim()).map((control, index) => (
                  <li key={index}>
                    <span>{control.nombre}{control.unidad ? ` (${control.unidad})` : ''}</span><i />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Tarjeta>
      </form>
    </Contenido>
  );
}
