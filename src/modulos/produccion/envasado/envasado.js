import { supabase } from "../../../compartido/utilidades/supabase";

// Las funciones de envasado llegan con el cambio 017 de la base.
function unwrap({ data, error }) {
  if (!error) return data;
  if (/PGRST202|42883|Could not find the function/i.test(`${error.code} ${error.message}`)) {
    throw new Error("Falta aplicar el cambio 017 en la base para usar el envasado.");
  }
  throw error;
}

export async function presentacionesDe(empresa, granel) {
  return unwrap(await supabase.rpc("produccion_presentaciones_de", { p_empresa: empresa, p_granel: granel }));
}

export async function familiasPresentacion(empresa, busqueda, pagina) {
  return unwrap(
    await supabase.rpc("stock_familias_presentacion", {
      p_empresa: empresa,
      p_busqueda: busqueda,
      p_pagina: pagina,
    }),
  );
}

export async function paginaEnvasados(empresa, granel, pagina) {
  return unwrap(
    await supabase.rpc("produccion_envasados_pagina", {
      p_empresa: empresa,
      p_granel: granel || null,
      p_pagina: pagina,
    }),
  );
}

export async function asignarEnvaseVacio(empresa, tipo, item) {
  return unwrap(
    await supabase.rpc("produccion_asignar_envase_vacio", {
      p_empresa: empresa,
      p_tipo: tipo,
      p_item: item,
    }),
  );
}

export async function crearPresentaciones(empresa, granel, tipos) {
  return unwrap(
    await supabase.rpc("produccion_crear_presentaciones", {
      p_empresa: empresa,
      p_granel: granel,
      p_tipos: tipos,
    }),
  );
}

export async function envasar(empresa, datos, solicitud) {
  return unwrap(
    await supabase.rpc("produccion_envasar", {
      p_empresa: empresa,
      p_granel: datos.granel,
      p_orden: datos.orden,
      p_deposito_origen: datos.origen,
      p_deposito_destino: datos.destino,
      p_lote: datos.lote,
      p_lineas: datos.lineas,
      p_merma: datos.merma,
      p_nota: datos.nota,
      p_solicitud: solicitud,
    }),
  );
}

export async function anularEnvasado(empresa, envasado, motivo) {
  return unwrap(
    await supabase.rpc("produccion_anular_envasado", {
      p_empresa: empresa,
      p_envasado: envasado,
      p_motivo: motivo,
    }),
  );
}
