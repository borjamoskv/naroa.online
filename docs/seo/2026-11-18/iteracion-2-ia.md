# Naroa — Segunda ronda de Respuestas IA de Google y Gemini IA

Fecha: **18/11/2026**, posterior a la [primera ronda](observaciones-ia.md). Resultado incorporado al [informe principal](informe.md). La comprobación HTTP complementaria se ejecutó a las 15:11, Europe/Madrid.

## Condiciones

Se usaron las mismas dos consultas en ambos servicios, sin introducir el nombre de Naroa ni sus dominios. Una conversación nueva por consulta y una sola respuesta, sin regeneraciones. En Gemini se activó conversación temporal y se mantuvo el selector visible **Carbon**; no se atribuye una versión técnica del modelo. No se contestó al cuestionario de la primera consulta.

Google: **Modo IA**, `hl=es`, `gl=es`, `pws=0`. Ambos servicios tenían sesión iniciada. La localización textual de las consultas fue Bilbao; no se fijó una coordenada ni se garantiza ausencia de personalización. Se revisaron textos completos y citas visibles; no se desplegaron todos los paneles de fuentes. [Registro del método](evidencia-ia/ronda-2/metodo.json).

## Resultados

| Consulta exacta | Canal | Resultado observado | Evidencia |
|---|---|---|---|
| `retratos personalizados para regalar Bilbao` | Respuestas IA de Google — Modo IA | Menciona a Naroa en primer lugar dentro del apartado de artistas. Cita el dominio antiguo en la introducción y una tarjeta, y el nuevo en la recomendación. | [Texto](evidencia-ia/ronda-2/google-retratos-regalar.txt) · [Captura](evidencia-ia/ronda-2/google-retratos-regalar.jpg) |
| `retratos personalizados para regalar Bilbao` | Gemini IA | Pide elegir técnica, presupuesto y plazos. No recomienda artistas todavía; no debe contarse como preferencia por competidores. | [Texto](evidencia-ia/ronda-2/gemini-retratos-regalar.txt) · [Captura](evidencia-ia/ronda-2/gemini-retratos-regalar.jpg) |
| `regalos artísticos personalizados Bilbao` | Respuestas IA de Google — Modo IA | Sin mención de Naroa ni cita visible a sus dominios. | [Texto](evidencia-ia/ronda-2/google-regalos-artisticos.txt) · [Captura](evidencia-ia/ronda-2/google-regalos-artisticos.jpg) |
| `regalos artísticos personalizados Bilbao` | Gemini IA | Sin mención de Naroa ni cita visible a sus dominios. | [Texto](evidencia-ia/ronda-2/gemini-regalos-artisticos.txt) · [Captura](evidencia-ia/ronda-2/gemini-regalos-artisticos.jpg) |

### Retratos para regalar: fuentes antiguas y nuevas en la misma respuesta

Google describe a Naroa como artista de retratos manuales de autor y enlaza su recomendación a [la página nueva de encargos](https://naroagutierrezgil.com/retratos-por-encargo-bilbao/). La fuente asociada a la introducción y una tarjeta conservan [la URL antigua](https://naroa.online/retratos-por-encargo-bilbao/). También aparece una imagen identificada como retratos por encargo de Naroa.

Otros artistas y estudios mencionados: Morkecho, Espacio Arte, Estudio Arrieta e Ilustraciones MaryF. Después aparecen tiendas de fotografía y regalos. El primer lugar del apartado es una posición dentro de una respuesta generada, **no un puesto orgánico de Google Search**.

![Google cita los dominios antiguo y nuevo en una respuesta sobre retratos para regalar](evidencia-ia/ronda-2/google-retratos-regalar.jpg)

La comprobación pública por GET obtuvo:

| URL | Estado HTTP | Destino o canonical |
|---|---|---|
| `https://naroa.online/retratos-por-encargo-bilbao/` | 308 | Location: URL equivalente en `naroagutierrezgil.com` |
| `https://naroagutierrezgil.com/retratos-por-encargo-bilbao/` | 200 | Canonical: la misma URL nueva |

[Resultado HTTP con fecha y metadatos](evidencia-ia/ronda-2/http-encargos.json). Se verificaron estas dos URLs; no es una auditoría de todas las redirecciones del sitio. La convivencia de citas no demuestra un fallo HTTP, y tampoco permite determinar la causa o el plazo de actualización de las fuentes de Google.

### Regalos artísticos personalizados: otras opciones recomendadas

**Respuestas IA de Google:** agrupa artesanía y diseño local (Orriak, topARt!, Nahiarte, Bilbao 48007 y LOTUNE), personalización (Creaciones Bilbao, Bilbao Ilusioa y Yumilab) y encargos artísticos (Arrieta, Espacio Arte, MaryF e Iratxe Cerámica).

**Gemini IA:** propone Orriak y Marmoka; Ganboa Jewellery y Estudio 14; Iris Galerie y EspacioArte; Cocomotora y Kéyah. En esta respuesta sí hay recomendaciones concretas y Naroa no figura en el texto o las citas visibles. Las descripciones comerciales generadas no se han verificado como ofertas vigentes.

## Propuesta editorial concreta — borrador, sin aplicar

URL objetivo: [página de encargos existente](https://naroagutierrezgil.com/retratos-por-encargo-bilbao/).

La página actual ya contiene un configurador, ejemplos de obras, proceso, condiciones y preguntas frecuentes. La propuesta consiste en hacer más explícita la intención de regalo, conservando ese recorrido y las obras; no parte de una supuesta ausencia de contenido. Fuente: lectura pública de la página el 18/11/2026.

**Title propuesto:** `Retratos personalizados para regalar en Bilbao | Naroa`

**H1 propuesto:** `Retratos de autor para regalar, hechos a mano en Bilbao`

**Meta description propuesta:** `Regala una obra con historia. Encarga a Naroa un retrato de autor hecho a mano en Bilbao. Cuéntale tu idea y consulta materiales, formato y presupuesto.`

**Breve bloque para integrar junto al configurador:**

> Un retrato para regalar, con una historia dentro.
>
> Piensa en esa persona: un gesto, una afición, algo que solo vosotros entendéis. Cuéntame qué te gustaría celebrar y buscamos cómo convertirlo en una obra de autor.

**CTA propuesto:** `Cuéntame a quién quieres regalar un retrato`

Son alternativas de redacción para revisar, no cambios publicados ni una promesa de aparecer en respuestas IA. No se añaden precios, fechas de entrega ni servicios nuevos. Mantener la ruta y sus obras evita abrir otra página que compita por la misma intención.

## Prioridades y comprobación propuesta

| Prioridad | Acción | Evidencia | Riesgo y paso verificable | Métrica de éxito | Estado |
|---|---|---|---|---|---|
| P1 | Reforzar «retrato para regalar» en la página de encargos existente | Presencia en Modo IA para esa intención y ausencia en regalos artísticos más amplios | Cambiar title/H1 puede alterar el enfoque; revisar el borrador y conservar obras, configurador y URL | Consultas de regalos identificables en GSC, clics a la página y menciones con cita en las consultas fijas; línea base cualitativa en este informe | Propuesta |
| P1 | Vigilar el dominio de las citas y las redirecciones | Google cita ambos dominios; GET antiguo 308 y nuevo 200 con canonical propio | No inferir fallo de una cita antigua; repetir las dos comprobaciones HTTP y registrar qué URL se cita | Mantener redirección válida; registrar sustitución o persistencia de citas antiguas sin fijar un plazo garantizado | Comprobación inicial hecha; seguimiento propuesto |
| P2 | Separar en el seguimiento de Gemini las recomendaciones y las solicitudes de aclaración | Gemini responde con cuestionarios a consultas de retratos y con listas a regalos artísticos | Contar una aclaración como rechazo falsearía el resultado; usar siempre el mismo seguimiento neutral si se decide comparar respuestas aclaradas | Clasificación reproducible: pide aclaración / recomienda / menciona / cita; sin mezclarlas como una sola tasa | Propuesta |

Experimento propuesto de 28 días: mantener las cuatro consultas exactas de las dos rondas, las etiquetas y las condiciones; registrar una observación semanal sin elegir regeneraciones favorables. Comparar en GSC ventanas equivalentes, con los mismos país, dispositivo, tipo de búsqueda y filtros. Esta propuesta no crea una automatización ni garantiza una mejora.

Línea base: observaciones por consulta en los informes y cifras GSC ya exportadas. Clics de contacto, formularios, solicitudes cualificadas y conversiones: **N/D**, sin medición verificada en esta iteración. Las cuatro consultas del mismo día no forman una serie temporal ni permiten afirmar una subida o caída del ranking.
