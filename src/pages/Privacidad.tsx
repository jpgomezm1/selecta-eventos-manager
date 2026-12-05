import { LOGO } from "@/lib/marca";

/**
 * Política de privacidad pública (/privacidad). La pide Google para publicar la conexión
 * OAuth del Gmail de compras (permiso gmail.readonly).
 */
export default function Privacidad() {
  return (
    <main className="min-h-screen bg-background">
      <div className="mx-auto max-w-2xl px-5 py-10 space-y-6 text-sm leading-relaxed">
        <img src={LOGO.magenta} alt="Selecta" className="h-10" />
        <h1 className="text-2xl font-semibold">Política de privacidad · Selecta Eventos</h1>
        <p className="text-muted-foreground">Vigente desde el 5 de diciembre de 2026.</p>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Qué es esta aplicación</h2>
          <p>
            Selecta Eventos es la herramienta interna de gestión de Selecta (catering y eventos). Solo la usan personas del equipo
            de Selecta con una cuenta creada por la empresa; no está abierta al público.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Qué datos de Google usamos</h2>
          <p>
            Si una persona autorizada conecta el correo de compras de Selecta, la aplicación pide a Google un permiso de{" "}
            <strong>solo lectura</strong> del correo (gmail.readonly). Con él busca los mensajes que traen facturas electrónicas
            (archivos ZIP o XML de la DIAN) y su PDF, y lee de esas facturas: el proveedor y su NIT, el número, las fechas, los
            productos, las cantidades, los precios, los impuestos y el total.
          </p>
          <p>
            La aplicación no envía, borra, modifica ni marca correos, y no lee el contenido de los mensajes que no traen factura.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Para qué los usamos</h2>
          <p>
            Únicamente para la operación de Selecta: registrar las compras y sus proveedores, programar los pagos y calcular el
            costo de las recetas y de los eventos. Los datos no se venden, no se usan para publicidad y no se comparten con
            terceros. No se usan para entrenar modelos de inteligencia artificial.
          </p>
          <p>
            El uso de la información recibida de las APIs de Google se ajusta a la{" "}
            <a className="underline" href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
              Política de datos de usuario de los servicios de API de Google
            </a>
            , incluidos los requisitos de uso limitado.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Dónde se guardan</h2>
          <p>
            Las facturas leídas y sus archivos se guardan en la base de datos privada de la aplicación (Supabase), con acceso
            restringido por rol al equipo de compras, finanzas y administración. La llave de acceso al correo se guarda cifrada y
            nunca llega al navegador.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Cómo retirar el acceso</h2>
          <p>
            El titular del correo puede retirar el permiso en cualquier momento desde{" "}
            <a className="underline" href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
              myaccount.google.com/permissions
            </a>
            . Desde ese momento la aplicación deja de leer el correo. Para pedir que se borren las facturas ya registradas,
            escribe al administrador de la aplicación en Selecta.
          </p>
        </section>
      </div>
    </main>
  );
}
