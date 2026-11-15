import en from "./json/en.json" with { type: "json" }
import es from "./json/es.json" with { type: "json" }
import ptBR from "./json/ptBR.json" with { type: "json" }

// Keys use the language codes of the Medusa Admin (en, es, ptBR). Every key lives under
// "proteside" so it cannot collide with the admin's own strings or with other plugins.
export default {
  en: { translation: en },
  es: { translation: es },
  ptBR: { translation: ptBR },
}
