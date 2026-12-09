import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { instalarRegistroErrores } from './lib/registroErrores'
import { registrarErrorCliente } from './integrations/supabase/apiSalud'

// T.2.1 · errores del navegador a la tabla errores_cliente.
instalarRegistroErrores(registrarErrorCliente)

// Tras un despliegue, una pestaña abierta pide piezas de la versión anterior que ya no existen.
// Se recarga una sola vez para tomar la nueva (la marca evita un ciclo si el fallo es otro).
window.addEventListener("vite:preloadError", (e) => {
  const marca = "recarga-version-nueva";
  if (sessionStorage.getItem(marca)) return;
  sessionStorage.setItem(marca, "1");
  e.preventDefault();
  window.location.reload();
});
window.addEventListener("load", () => setTimeout(() => sessionStorage.removeItem("recarga-version-nueva"), 10000));

createRoot(document.getElementById("root")!).render(<App />);
