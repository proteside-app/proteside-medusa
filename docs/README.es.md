# Proteside para Medusa

[English](../README.md) · [Português (Brasil)](README.pt-BR.md)

**Instalación:** `npm install @proteside/medusa`, o descarga el paquete adjunto a la [última versión](https://github.com/proteside-app/proteside-medusa/releases/latest). El equipo de Proteside publica este repositorio solo para descarga; no acepta contribuciones. Consultas: [team@proteside.com](mailto:team@proteside.com).

Plugin de Medusa que carga la protección client-side de [Proteside](https://proteside.com) en las
páginas de pago de tu tienda, usando la clave pública del SDK de tu cuenta Proteside. Proteside
monitorea el checkout en el navegador del cliente contra e-skimming (Magecart), manipulación de pagos
(Pix, tarjeta, cripto), inyección de scripts maliciosos, secuestro de formularios y superposiciones
fraudulentas. Ayuda a cumplir los requisitos 6.4.3 y 11.6.1 de PCI DSS 4.0; el plugin por sí solo no
hace que la tienda cumpla, lo que evalúa tu adquirente o QSA.

Cómo funciona la estafa del código QR de Pix en una tienda online (video en portugués):

[![Cómo funciona la estafa del código QR de Pix en una tienda online](https://img.youtube.com/vi/nsJxGjpvqLo/hqdefault.jpg)](https://www.youtube.com/watch?v=nsJxGjpvqLo)

## Cómo funciona

Medusa es headless: la tienda es una app separada (Next.js en el starter oficial). El plugin tiene dos
partes.

**En el servidor Medusa (este paquete)**

- Una página en el admin en **Configuraciones → Proteside** para pegar la clave del SDK y elegir las
  páginas.
- Un módulo que guarda la configuración y el estado de la suscripción en tu base de datos. El estado se
  verifica con Proteside al guardar, al pulsar **Verificar estado** y con un job programado (cada 6, 12
  o 24 horas). Nunca durante una solicitud de la tienda.
- Una ruta de la tienda, `GET /store/proteside/snippet`, que devuelve el script inline listo.

**En la tienda (unas pocas líneas que agregas)**

- Un único `<script>` inline, impreso como primer elemento del `<head>` del layout raíz. Contiene:
  1. el **bootstrapper** (incluido en el plugin, versión en `bootstrapper/VERSION`), con tus reglas de
     bloqueo activas y los contenedores GTM permitidos cuando "Incluir reglas de bloqueo" está activado;
  2. un pequeño **cargador** que inserta `shield.js` (el SDK, asíncrono) solo cuando la ruta coincide
     con las páginas elegidas, en la primera carga o después de una navegación interna. Entre páginas
     elegidas llama a `Proteside.pageChanged(ruta)`.

El bootstrapper corre en toda página que imprime la etiqueta. Solo registra e intercepta APIs del
navegador; no envía nada y no cuenta visitas. Tiene que estar desde la primera página porque una tienda
Next.js llega al checkout desde el carrito sin cargar un documento nuevo. Las visitas las cuenta el
SDK, que solo carga en las páginas elegidas.

## Requisitos

- Medusa **2.22** o más reciente (probado en 2.22.7 y 2.25.8) y Node.js 22.
- Una tienda en la que puedas editar el `<head>` raíz: el starter oficial de Next.js (probado con
  Next.js 15.3 y 16.5, React 19) o cualquier otro framework.
- Una cuenta Proteside. La clave del SDK está en el dashboard en **Ajustes → Páginas y Dominios**.

## Instalación

### 1. Instala el plugin en el servidor Medusa

```bash
npm install @proteside/medusa
```

En `medusa-config.ts`:

```ts
module.exports = defineConfig({
  // …
  plugins: [
    {
      resolve: "@proteside/medusa",
      options: {
        // opcional: URL de la tienda enviada a Proteside cuando el campo del admin está vacío
        storefrontUrl: "https://tienda.ejemplo.com",
      },
    },
  ],
})
```

Ejecuta la migración y reinicia Medusa:

```bash
npx medusa db:migrate
```

### 2. Actívalo en el admin

Abre **Configuraciones → Proteside**, pega la clave del SDK (`pk_live_…`) y guarda. El estado pasa a
**Activo** cuando la suscripción está activa. Revisa la URL de la tienda (se envía a Proteside para
identificar tu tienda; por defecto, el primer origen de `STORE_CORS`).

### 3. Agrega el script a la tienda

**Starter de Next.js (App Router).** Copia `storefront/nextjs/proteside.tsx` de este paquete a la
tienda (por ejemplo `src/lib/proteside.tsx`) y renderízalo como primer hijo del `<head>` en
`src/app/layout.tsx`:

```tsx
import { ProtesideScript } from "@lib/proteside"

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" data-mode="light">
      <head>
        <ProtesideScript />
      </head>
      <body>
        <main className="relative">{props.children}</main>
      </body>
    </html>
  )
}
```

Usa las variables que el starter ya tiene: `NEXT_PUBLIC_MEDUSA_BACKEND_URL` (o `MEDUSA_BACKEND_URL`, de
los starters antiguos) y `NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY`. Si falta una, o si Medusa no responde, el
script no se imprime y aparece un aviso `[proteside]` en el log del servidor de la tienda. Next.js guarda
el script por 5 minutos. Usa un `<script>` normal como en el componente, no
`next/script`: el bootstrapper tiene que correr mientras se lee el HTML.

**Otras tiendas.** En el servidor, solicita:

```bash
curl -H "x-publishable-api-key: pk_…" https://medusa.ejemplo.com/store/proteside/snippet
```

Cuando `enabled` sea `true`, imprime `html` (o `script.js` dentro de un `<script>` con
`script.attributes`) como primer elemento del `<head>`, antes de cualquier otro script, incluido
Google Tag Manager. Guarda la respuesta en caché por unos minutos; no llames a la ruta desde el
navegador en cada página. Cuando `enabled` sea `false`, no imprimas nada (`reason` dice por qué).

### 4. Verifica

Abre el checkout y ejecuta `Proteside.getStatus()` en la consola del navegador. `initialized` debe ser
`true`.

## Configuración

| Opción | Predeterminado | Notas |
| --- | --- | --- |
| Clave del SDK | vacía | `pk_live_` o `pk_test_` + 32 caracteres hexadecimales. Pública por diseño. Vacía = desconectado. |
| URL de la tienda | primer origen de `STORE_CORS` | Se envía a Proteside como `site`. Un dominio distinto solo muestra un aviso. |
| Páginas | checkout, confirmación del pedido | También: carrito, mi cuenta e inicio de sesión, páginas de tienda/producto/categoría/colección, toda la tienda. |
| Patrones de URL personalizados | vacío | Uno por línea, empezando con `/`; `*` coincide con cualquier cosa. Ejemplo: `/*/promo/*`. |
| Incluir reglas de bloqueo | activado | Copia tus reglas activas y los contenedores GTM permitidos al bootstrapper. |
| Canal de release | seguir el dashboard | O forzar `stable` / `latest`. |
| Verificar estado cada | 12 horas | 6, 12 o 24. |
| Calibración | vacía | 10 a 120 s; solo se usa cuando la configuración remota no carga. |

Las páginas incluidas aceptan un primer segmento opcional en la ruta (el prefijo de país o idioma del
starter, como `/dk/checkout` o `/es/checkout`). El admin muestra los patrones exactos en Diagnóstico.

## Cuándo carga la protección

| Última respuesta definitiva de Proteside | Proteside ahora | ¿Carga? |
| --- | --- | --- |
| activo / gracia | accesible | sí (gracia muestra un aviso de facturación) |
| suspendido / inactivo / clave inválida | accesible | no |
| nunca verificado | inaccesible | no |
| activo / gracia, último éxito hace ≤ 48 h | inaccesible | sí |
| activo / gracia, último éxito hace > 48 h | inaccesible | no |

Solo HTTP 200 y 401 cambian la decisión; 429, 5xx y timeouts mantienen el estado anterior. Después de
un cambio, la tienda lo refleja en unos 6 minutos (1 minuto de caché en la ruta de la tienda más 5
minutos en el componente de Next.js).

## Orden de instalación

El SDK verifica que el bootstrapper sea el primer script de la página. En una tienda Next.js no lo es:
React siempre coloca los scripts `async` del propio Next.js por encima de cualquier script inline del
`<head>`, así que el SDK registra `INSTALLATION_ORDER_WARNING` y
`Proteside.getStatus().installationOrderValid` queda en `false`. Probamos el starter oficial (Next.js
15.3.9 y 16.5, build de producción): cuando corrió el bootstrapper, ninguno de esos
scripts de Next.js se había ejecutado (`webpackChunk_N_E` aún no existía). Para ocultar el aviso, abre
la alerta en el dashboard de Proteside (**Alertas**) y elige **No avisar más en esta tienda**. En
tiendas que generan el HTML sin ese reordenamiento, pon la etiqueta primero y el aviso no aparece.

## Content-Security-Policy

- `script-src`: el hash que muestra el admin en Diagnóstico (o un nonce:
  `<ProtesideScript nonce={…} />`) y `https://cdn.proteside.com`.
- `connect-src`: `https://app.proteside.com` y `https://cdn.proteside.com`.

El hash cambia cuando cambian tus reglas inline; con una CSP estricta, prefiere un nonce.

## Servicios externos y datos enviados

- **Desde el servidor Medusa** (al guardar, en **Verificar estado** y con el job programado):
  `GET https://app.proteside.com/api/sdk/status` con la clave del SDK, la URL de la tienda,
  `platform=medusa` y la versión del plugin, y `GET https://app.proteside.com/api/sdk/config` con la
  clave del SDK (reglas activas, contenedores GTM, canal de release). No se envían datos de clientes.
- **Desde el navegador del cliente**, solo en las páginas elegidas, el SDK carga
  `https://cdn.proteside.com/v1/shield.js` y llama a `https://app.proteside.com/api/sdk/config`,
  `/api/sdk/events` (eventos de seguridad, sin números de tarjeta, CVV, contraseñas ni claves de pago)
  y, cuando aparece un cobro Pix dinámico, `/api/sdk/pix-location`. Para detectar scripts modificados
  descarga los scripts externos que la página ya carga, sin cookies.

Al usar Proteside aceptas los [Términos de Uso](https://proteside.com/termos) y la
[Política de Privacidad](https://proteside.com/privacidade). Como dueño de la tienda, informa a tus
clientes según exijan el RGPD / la LGPD. Detalles de lo que recoge el SDK: <https://docs.proteside.com>.

## Lo que no hace

- No agrega el sello de Proteside: el sello es un snippet estático que copias del dashboard
  (Ajustes → Tienda).
- Nunca llama a Proteside al renderizar una página y no guarda secretos (la clave del SDK es pública).

## Limitaciones

- Cuando una página de Next.js responde 404 con `notFound()` (por ejemplo, el checkout del starter sin
  carrito), Next.js arma el `<head>` en el navegador y el script inline no corre en esa página. Ahí no
  hay pago; la siguiente página con respuesta normal carga la protección.
- Probado solo con Medusa 2.22.7 y 2.25.8 y el starter oficial de Next.js.
- `proteside.tsx` queda en tu tienda: actualizar el paquete npm no actualiza ese archivo. Cópialo de nuevo
  cuando el changelog diga que cambió (último cambio: 1.0.3).

## Desarrollo

```bash
npm install
npm test                 # pruebas unitarias (node --test)
npm run typecheck
npm run build            # medusa plugin:build
npx medusa plugin:publish && npx medusa plugin:add @proteside/medusa   # instalación local (yalc)
```

## Soporte

<team@proteside.com> · <https://docs.proteside.com>

## Licencia

MIT
