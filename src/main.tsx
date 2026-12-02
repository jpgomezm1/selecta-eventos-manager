import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { instalarRegistroErrores } from './lib/registroErrores'
import { registrarErrorCliente } from './integrations/supabase/apiSalud'

// T.2.1 · errores del navegador a la tabla errores_cliente.
instalarRegistroErrores(registrarErrorCliente)

createRoot(document.getElementById("root")!).render(<App />);
