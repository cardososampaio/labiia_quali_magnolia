# F6 — Dosier de auditoría

Guía de uso: este archivo se convierte en `07-dossie-de-auditoria.md`. Reúne lo que permite rehacer y cuestionar el análisis. Borrar guías y corchetes en la salida.

## A. Estatuto de la entrega

| Dimensión | Registro |
|---|---|
| Flujo |  |
| Perfil de ejecución |  |
| Aptitud |  |
| Cobertura |  |
| Evidencias |  |
| Cuestionamiento y su efecto |  |
| Evaluación de los puntos de control |  |
| Privacidad |  |
| Participación humana |  |
| Validación humana |  |
| Grado de preparación |  |

Valores posibles: flujo F0–F6 ejecutado o interrumpido; perfil aislado o secuencial; aptitud apto, parcial, no apto o N/A; cobertura completa, parcial o indeterminada; evidencias verificables, limitadas o inválidas; cuestionamiento independiente, informado o ausente, con o sin efecto estructural; evaluación independiente o autoevaluación; privacidad decidida por el usuario, criterio predeterminado aplicado y pendiente de confirmación, o no aplicable; validación humana realizada, parcial o ausente; grado de preparación manuscrito, exploración o auditoría.

Formulación máxima permitida, cuando se aprueben todos los puntos de control sustantivos y la cobertura sea completa:

> ATR autónomo completo en el alcance declarado y auditable; redacción lista para incorporarse a un manuscrito; sin validación humana.

## B. Manifiesto estructurado de IA

| Campo | Registro final |
|---|---|
| Fecha y entorno |  |
| Modelo/versión del analista principal |  |
| Modelo/versión de las funciones aisladas |  |
| Parámetros visibles |  |
| Skill y versión | analise-tematica-reflexiva |
| Ruta, profundidad y perfil |  |
| Corpus procesado |  |
| Limitaciones |  |

## C. Funciones y aislamiento

| Función | Entorno/modelo | Qué recibió | Qué se le ocultó | Artefacto devuelto |
|---|---|---|---|---|
| analista rival |  |  |  |  |
| cuestionador |  |  |  |  |
| evaluador de adecuación |  |  |  |  |
| evaluador de los puntos de control |  |  |  |  |

## D. Matriz final de delegación

| Fase | Función delegada | Nivel 0–3 | Entorno/modelo | Verificación | Papel humano |
|---|---|---|---|---|---|
|  |  |  |  |  |  |

## E. Registro de interacción con IA

| ID | Fase/función | Entorno/modelo | Objetivo y prompt depurado | Fuentes por ID | Artefacto | Verificación | Intervención humana/efecto |
|---|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |  |

## F. Mapa de participación humana

| Fase | Participante/papel | Intervención | Efecto analítico | Pendiente |
|---|---|---|---|---|
|  |  |  |  |  |

## G. Cobertura

Archivos: `manifesto-corpus.jsonl`, `leitura.jsonl` y, si corresponde, `manifesto-derivados.jsonl`.

- resultado del auditor:
- fuentes incompletas y consecuencia:
- estatuto de las fuentes y peso de cada tipo en los temas:

## H. Verificación de citas

Archivos: `citacoes.jsonl` y `verificacao-citacoes.jsonl`.

- fragmentos literales en el registro y cuántos están `verified_exact`:
- correcciones por relocalización:
- sustituciones aceptadas, con la nueva evaluación de adecuación de cada una:
- fragmentos descartados:
- citas del informe comprobadas contra el registro:

## I. Comprobación de adecuación

| Fragmento | Afirmación | Respuesta | Acción |
|---|---|---|---|
|  |  |  |  |

## J. Puntos de control

| Fase | Computado | Evidencia | Interpretativo | Evaluador/independencia | Efecto en el estatuto |
|---|---|---|---|---|---|
| F0 |  |  |  |  |  |
| F1 |  |  |  |  |  |
| F2 |  |  |  |  |  |
| F3 |  |  |  |  |  |
| F4 |  |  |  |  |  |
| F5 |  |  |  |  |  |
| F6 |  |  |  |  |  |

Evaluador/independencia: contexto limpio, autoevaluación o humano. Cualquier `FAIL` sustantivo, o criterio `insuficiente`, bloquea “completo” y “listo para manuscrito”, sin impedir la entrega diagnóstica.

### Ranking forzado por fase

| Fase | Tema más débil | Problema más grave | Afirmación más expuesta | Qué se hizo |
|---|---|---|---|---|
|  |  |  |  |  |

### Lista de verificación del informe

| Elemento | sí / en parte / no | Pasaje del informe |
|---|---|---|
|  |  |  |

## K. Alertas del auditor y respuestas

Archivo: `auditoria-integridade.json`.

| Código | Alerta | Respuesta | Cambio hecho |
|---|---|---|---|
|  |  |  |  |

Guía: toda alerta recibe una respuesta. Los errores se corrigen antes de la entrega; los que queden se listan aquí con su efecto en el estatuto.

## L. Sobreafirmación

Archivo: `sobrealegacao.json`.

| Dónde | Término | Respuesta | Razón |
|---|---|---|---|
|  |  |  |  |

Respuestas: mantener con evidencia, restringir, suprimir.

## M. Privacidad

Archivo: `privacidade.json`.

- clases de candidatos encontradas:
- qué se le preguntó al usuario y qué decidió:
- reemplazos hechos en la salida:
- pendientes:

## N. Cuestionamiento

- efecto calculado:

| Tema | Rival | Estatuto | Condición de derrota y quién la escribió | Contraevidencia | Exclusión | Decisión |
|---|---|---|---|---|---|---|
|  |  |  |  |  |  |  |

## O. Hipótesis y contaminación

| Hipótesis | Destino | Evidencia |
|---|---|---|
|  |  |  |

- elementos del registro de contaminación y qué pasó con cada uno:

## P. Pasaportes de los temas

[Insertar los pasaportes de F5 o remitir a `05-temas-finais-e-passaportes.md`.]

## Q. Paquete de salida

| Archivo | ¿Presente? | Observación |
|---|---|---|
| `00` a `07` (.md) |  |  |
| `evidencias.jsonl` |  |  |
| `genealogia.md` |  |  |
| `citacoes.jsonl` y `verificacao-citacoes.jsonl` |  |  |
| `manifesto-corpus.jsonl` y `leitura.jsonl` |  |  |
| `auditoria-integridade.json` |  |  |
| `privacidade.json` y `sobrealegacao.json` |  |  |
| `manifesto-derivados.jsonl` |  |  |
| `aptidao.json` |  |  |
| carpeta `rival/` |  |  |
| `homogeneizacao.json` y síntesis comparativa |  |  |

Registrar `N/A` para lo que no se aplique.
