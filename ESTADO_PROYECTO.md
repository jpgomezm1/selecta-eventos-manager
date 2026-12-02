# Estado del proyecto — Selecta Eventos Manager

> Actualizado: 2026-12-01. Documento interno de seguimiento. El detalle técnico vive en `CLAUDE.md`.
> Este repositorio es **público**: aquí no van credenciales, correos de cuentas de prueba ni datos de clientes.

## Dónde estamos

El backlog técnico (fases 0 a 3) está **construido y desplegado** en `https://selecta-eventos.netlify.app`:

- **Comercial**: cotizador con versiones y opciones, transporte calculado con la fórmula del cliente (rutas reales, peajes, moto y mensajería), aprobaciones, link público, pipeline.
- **Evento**: cupos y turnos del personal con link y GPS, consumos, cierre, acta, reporte de facturación, rentabilidad (compras reales, transporte real repartido por ruta).
- **Bodega**: reservas con disponibilidad por fechas (salida, regreso y lavado), alistamiento, remisión firmada, conteo solo en bodega, envíos urgentes.
- **Cocina y compras**: recetario oficial con sub-recetas, producción escalada, pedidos a proveedor, recepción y cuentas por pagar.
- **Logística**: tramos automáticos, optimizador semanal propio (dos camiones + apoyo), plan aprobado, replanificación, costo real por evento, hoja de ruta del conductor en el celular.
- **Finanzas y gerencia**: cartera y cobranza por correo, gastos generales, programación de pagos, flujo de caja, estado de resultados, tablero de gerencia con correo del lunes.
- **Sistema**: salud del sistema (procesos automáticos, funciones, errores del navegador), topes diarios de Anthropic y Google Maps, CI en GitHub.

La bitácora tarea por tarea está fuera del repo (diagnóstico privado del proyecto).

## Qué falta

### Decisiones y datos del cliente
- **Exportación a ContaPyme (F3.3.5)**: falta el formato que usa contabilidad.
- **Llave del mapa del navegador** (`VITE_GOOGLE_MAPS_BROWSER_KEY` en Netlify): sin ella el tablero de Logística usa el mapa abierto.
- **Destinatarios del reporte de gerencia** (Parámetros → Finanzas): vacío = no se envía.
- **Meta de ventas mensual** (Parámetros → Finanzas): en 0 = sin meta.
- Datos operativos pendientes: costos de insumos y de reposición del menaje, recetas faltantes, placas y pico y placa de los camiones, peajes sin valor, usuarios conductores asignados a cada camión.

### El riesgo real: adopción
**Hay 0 eventos reales en el sistema.** Todo lo de evento, bodega, logística y gerencia nace vacío hasta que una cotización real se apruebe y recorra el ciclo. La adopción sigue siendo el riesgo principal, no la técnica.

### Pendiente técnico
- **Regresión de punta a punta en navegador (T.1.3)**: no se ha corrido; la verificación se hace con SQL en transacciones revertidas (`supabase/tests/`) y pruebas de la lógica.
- **Rotar llaves compartidas por chat** (AgentMail, entre otras): se rotan en el Vault de Supabase sin tocar código. Lo hace el responsable del proyecto.

### Descartado / pospuesto
- Acciones del dashboard de Supabase (rotar service role key, upgrade de Postgres, OTP, leaked password protection) — descartadas el 2026-07-15. Riesgo residual asumido.
- Tope de gasto de Anthropic: se descartó en julio; existe el contador diario y el parámetro `tope_diario_anthropic` está en 0 (sin tope).

## Convenciones operativas (recordatorio)

- Nunca commitear directo a `main`: rama + merge tras validar. Cada push a `main` despliega en Netlify y corre la CI.
- Antes de subir: `npx tsc --noEmit -p tsconfig.app.json` (0 errores), `npm run lint` (0 errores) y `npm test`.
- Migraciones: se aplican a mano (SQL Editor o MCP) y se registran en `supabase/migrations/`. Toda función nueva de `public` nace con `execute` para `anon`: revocarlo nombrando a `anon`.
- Datos de prueba con prefijo `[E2E]`, siempre en transacciones revertidas. No borrar las dos cotizaciones de demo ("Boda Valentina & Andrés — Llanogrande" y "Cóctel Corporativo Altavista").
- Las cuentas de prueba por rol están en el gestor de contraseñas del equipo.
