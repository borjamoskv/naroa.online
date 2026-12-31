# Naroa — Respuestas IA de Google y Gemini IA — 18/11/2026

Complemento del [informe SEO](informe.md). Etiquetas según la [convención aprobada](etiquetas-canales-seo.md). Comprobación manual en las interfaces reales de Google y Gemini; cierre del registro a las 15:04, zona Europe/Madrid. Esta hora identifica el cierre, no el instante de cada respuesta.

Este documento conserva la **primera ronda**. La [segunda ronda](iteracion-2-ia.md) añade dos consultas nuevas por canal y comprueba que una respuesta de Google cita ambos dominios. Los resultados siguientes no se han sustituido por los posteriores.

## Método

- Dos consultas iniciales exactas y neutrales: `regalos personalizados Bilbao` y `retratos por encargo Bilbao`. No se introdujo el nombre ni los dominios de Naroa en ningún prompt.
- **Respuestas IA de Google**: Modo IA de Google Search. Consulta en español, parámetros `hl=es`, `gl=es` y `pws=0`, con Bilbao como contexto de ubicación observado. Conversación nueva para la segunda consulta. La comprobación mide Modo IA; no se extrapola a todas las Vistas creadas con IA de la búsqueda convencional.
- **Gemini IA**: interfaz de `gemini.google.com`, selector visible **Carbon**, sin identificar por inferencia la versión técnica del modelo. Conversación temporal independiente para cada consulta inicial. La interfaz mostró búsquedas en la Web en las respuestas con recomendaciones.
- Había sesión iniciada en ambos servicios. Gemini mostraba Bilbao como contexto de ubicación de la cuenta. Las conversaciones temporales y `pws=0` no se toman como garantía de una prueba sin personalización.
- Se conservó la primera respuesta de cada consulta, sin regenerarla. En Gemini se añadió una aclaración neutral después de que el asistente preguntara qué clase de retrato se buscaba; se registra aparte.
- Se revisaron respuestas completas y citas visibles. No se desplegaron exhaustivamente todos los paneles de fuentes ni los resultados relacionados ocultos. «No aparece» se limita a lo observado.

## 1. Respuestas IA de Google — regalos personalizados Bilbao

**Resultado:** no se observó mención a Naroa ni cita visible a ninguno de sus dominios.

La respuesta recomienda Orriak, Sorpréndele, Encantos Cerca de Ti, Creaciones Bilbao, Regalos Bilbao y Koloreak; añade Manuel de la Cruz y Kiopromotional para regalos de empresa. La intención se interpreta principalmente como personalización de objetos, artículos impresos, grabados y merchandising.

Entre los enlaces visibles están [Orriak](https://orriak.com/), [Sorpréndele](https://sorprendele.com/) y [Creaciones Bilbao](https://tienda.creacionesbilbao.com/1276-articulos-personalizados). Son enlaces recomendados por la respuesta observada, no una validación independiente de sus ofertas.

Evidencia: [texto de accesibilidad](evidencia-ia/google-ia-regalos.txt) y [captura](evidencia-ia/google-ia-regalos.jpg).

## 2. Respuestas IA de Google — retratos por encargo Bilbao

**Resultado:** Naroa aparece por nombre y con enlaces a **naroagutierrezgil.com**.

La respuesta sitúa a Naroa como primera entrada del apartado de artistas independientes, después de otro apartado dedicado a estudios y academias. La presenta como artista bilbaína que realiza retratos manuales desde fotografías e historias personales, y menciona dibujo, pintura, collage y madera. Esta es una descripción generada por Google, no una comprobación adicional de su catálogo.

URL citada: [https://naroagutierrezgil.com/retratos-por-encargo-bilbao/](https://naroagutierrezgil.com/retratos-por-encargo-bilbao/). El dominio nuevo aparece en la cita de la introducción, en el apartado de Naroa y en una tarjeta de fuente. No se observó `naroa.online` en esa respuesta.

Otras opciones mencionadas: Morkecho, espacioArte, Estudio Arrieta, Alberto Muriel y Galería Verónica Bilbao. La colocación dentro del apartado no es un ranking orgánico.

Evidencia: [texto de accesibilidad](evidencia-ia/google-ia-retratos.txt).

![Modo IA: Naroa y la página de encargos del dominio nuevo](evidencia-ia/google-ia-retratos.jpg)

## 3. Gemini IA — regalos personalizados Bilbao

**Resultado:** no se observó mención a Naroa ni cita visible a sus dominios.

La respuesta recomienda Creaciones Bilbao, Regalos Bilbao, Orriak, Sorpréndele, La Casa de los Grabados y Bilbao Ilusioa. Las etiquetas de fuentes visibles remiten a Creaciones Bilbao, Regalos Bilbao, Orriak, Sorpréndele, casadelgrabado.com y EUP.

Evidencia: [texto de accesibilidad](evidencia-ia/gemini-ia-regalos.txt) y [captura](evidencia-ia/gemini-ia-regalos.jpg).

## 4. Gemini IA — retratos por encargo Bilbao, respuesta inicial

**Resultado:** pide aclaración antes de recomendar artistas. No menciona a Naroa ni a competidores en esta primera respuesta.

Muestra un cuestionario sobre pintura/dibujo, ilustración/caricatura, fotografía u otras opciones. La ausencia de recomendaciones impide interpretar esta primera respuesta como preferencia por otros artistas.

Evidencia: [texto de accesibilidad](evidencia-ia/gemini-ia-retratos-inicial.txt) y [captura](evidencia-ia/gemini-ia-retratos-inicial.jpg).

## 5. Gemini IA — aclaración de retrato artístico para regalo

Prompt exacto añadido a la conversación anterior:

> Busco un retrato artístico hecho a mano para regalar. Recomiéndame artistas o talleres de Bilbao e incluye sus webs.

**Resultado:** recomienda EspacioArte, Estudio Morkecho, Alberto Muriel y Estudio Arrieta. No se observó a Naroa en el texto ni en las citas visibles.

La respuesta incluye webs y afirmaciones de precios, técnicas y plazos. No se contrastaron esos datos comerciales, porque el objetivo era comprobar presencia y citas de Naroa. Esta observación tiene una consulta y un contexto distintos de la respuesta inicial; no debe contarse como repetición independiente de la misma búsqueda.

Evidencia: [registro textual de la respuesta final y sus enlaces visibles](evidencia-ia/gemini-ia-retratos-aclarado.md). Para este seguimiento se conserva registro textual; la captura de la conversación corresponde a la respuesta inicial, no al seguimiento.

## Interpretación

La señal positiva es la presencia de Naroa en Modo IA para encargos, con el dominio nuevo como fuente. La muestra no acredita que la migración esté terminada ni permite atribuir esa cita al cambio de dirección efectuado hoy.

En regalos genéricos, ambas respuestas priorizan comercios de objetos personalizados. La oportunidad inferida es trabajar y medir la intención específica de un retrato artístico como regalo, siempre describiendo servicios reales. No se modificó la web en esta auditoría.

No hay una serie histórica equivalente de estas respuestas para afirmar que se gana o se pierde presencia en IA. No se calculan cuotas de aparición, posiciones orgánicas, tráfico ni conversiones a partir de esta muestra.
