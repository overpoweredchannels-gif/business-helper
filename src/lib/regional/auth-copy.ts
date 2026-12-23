import type { Language } from "./settings";

export const authCopy = {
  en: {
    tagline: "The Eye of Your Business", owner: "Owner", employee: "Employee",
    language: "Select language", next: "Continue", dark: "Dark mode", light: "Light mode",
    help: "Use the Profile ID and password your admin gave you.",
    remembered: "Requested session: 30 days", standard: "Requested session: 8 hours",
    caps: "Caps Lock is on", or: "or", footer: "Aankh by Oppresso",
    invalid: "Check your sign-in details and try again.",
    contact: "Contact Oppresso", website: "Website", email: "Email",
  },
  es: {
    tagline: "El ojo de tu negocio", owner: "Propietario", employee: "Empleado",
    language: "Selecciona el idioma", next: "Continuar", dark: "Modo oscuro", light: "Modo claro",
    help: "Usa el ID de perfil y la contraseña que te dio tu administrador.",
    remembered: "Duración solicitada: 30 días", standard: "Duración solicitada: 8 horas",
    caps: "Bloq Mayús está activado", or: "o", footer: "Aankh de Oppresso",
    invalid: "Comprueba tus datos de acceso e inténtalo de nuevo.",
    contact: "Contactar con Oppresso", website: "Sitio web", email: "Correo",
  },
  it: {
    tagline: "L'occhio della tua attività", owner: "Titolare", employee: "Dipendente",
    language: "Seleziona lingua", next: "Continua", dark: "Modalità scura", light: "Modalità chiara",
    help: "Usa l’ID profilo e la password forniti dall’amministratore.",
    remembered: "Durata richiesta: 30 giorni", standard: "Durata richiesta: 8 ore",
    caps: "Blocco maiuscole attivo", or: "o", footer: "Aankh di Oppresso",
    invalid: "Controlla i dati di accesso e riprova.",
    contact: "Contatta Oppresso", website: "Sito web", email: "Email",
  },
  ur: {
    tagline: "آپ کے کاروبار کی آنکھ", owner: "مالک", employee: "ملازم",
    language: "زبان منتخب کریں", next: "جاری رکھیں", dark: "گہرا موڈ", light: "روشن موڈ",
    help: "اپنے منتظم کا دیا ہوا پروفائل آئی ڈی اور پاس ورڈ استعمال کریں۔",
    remembered: "درخواست کردہ مدت: ۳۰ دن", standard: "درخواست کردہ مدت: ۸ گھنٹے",
    caps: "کیپس لاک آن ہے", or: "یا", footer: "آنکھ از اوپریسو",
    invalid: "اپنی معلومات چیک کریں اور دوبارہ کوشش کریں۔",
    contact: "اوپریسو سے رابطہ کریں", website: "ویب سائٹ", email: "ای میل",
  },
} satisfies Record<Language, Record<string, string>>;
