# Ejecución, aislamiento y andamiaje

## Contenido

1. Por qué separar papeles
2. Perfiles de ejecución
3. Qué recibe cada función aislada
4. Instrucciones de las funciones aisladas
5. Prueba de aptitud
6. Andamiaje reforzado
7. Lectura comprobada
8. Hipótesis y antianclaje

## 1. Por qué separar papeles

Un modelo que construye temas, cuestiona sus propios temas y después aprueba la fase tiende a confirmar lo que ya escribió. El resultado típico es una lectura rival que no amenaza el mapa, condiciones de derrota “no cumplidas” en todos los temas y puntos de control que siempre se aprueban. Separar papeles no vuelve verdadero el análisis; le quita a quien lo produjo la posibilidad de aprobarse a sí mismo.

Separar significa **contexto limpio**: la función recibe archivos, no la conversación ni el razonamiento de quien los produjo.

## 2. Perfiles de ejecución

| | Aislado | Secuencial |
|---|---|---|
| Condición | el entorno abre subagentes, sesiones o procesos separados | un solo contexto |
| Analista rival | contexto limpio, codifica el corpus con otra lente | pasada separada, después del mapa principal |
| Estatuto de la lectura rival | `independiente`, si se demuestra la separación | `informada` |
| Puntos de control interpretativos | evaluador en contexto limpio | `autoevaluación` en una pasada separada |
| Casos múltiples | un contexto por caso | aislamiento no demostrable |
| Evidencia por registrar | qué recibió y qué no recibió cada función | el orden de las pasadas y los archivos leídos en cada una |

Elegir el perfil en F0 según lo que el entorno realmente ofrece. No declarar `aislado` por intención: registrar cómo se logró la separación (herramienta, sesión, modelo). En caso de duda, `secuencial`.

En el perfil secuencial, cada pasada empieza releyendo solo los archivos del análisis, sin recurrir a lo que se “pensó” antes, y escribe su resultado en un archivo antes de la pasada siguiente. Eso reduce la contaminación, pero no la elimina; por eso cambian los rótulos.

Cuando haya más de un modelo disponible, usar otro para el analista rival y, si es posible, para el evaluador de los puntos de control. Registrar cuál. Los modelos diferentes comparten menos vocabulario; siguen sin ser triangulación humana.

## 3. Qué recibe cada función aislada

| Función | Recibe | No recibe |
|---|---|---|
| Analista rival | corpus, pregunta, `00-constituicao-analitica.md`, lente asignada, formato del registro | memos, códigos, temas e hipótesis del analista principal |
| Cuestionador | corpus, pregunta, `03-temas-candidatos.md`, `evidencias.jsonl` | justificaciones internas del analista; resultado esperado |
| Evaluador de adecuación | fragmento, ventana de contexto, afirmación | nombre del tema, resto del informe, quién lo escribió |
| Evaluador de los puntos de control | archivos de la fase, `evidencias.jsonl`, salidas del auditor, rúbrica y anclas | la conversación de producción; autoevaluaciones anteriores |
| Analista de un caso | corpus de ese caso, pregunta, F0 | corpus y resultados de los demás casos |

Registrar en el dosier, para cada función: entorno y modelo, qué recibió, qué se le ocultó y qué artefacto devolvió.

## 4. Instrucciones de las funciones aisladas

Adaptarlas al caso, sin agregar conclusiones ni pistas del mapa principal. Los textos de abajo dicen qué pedir; no son prompts para copiar con los datos adentro.

### Analista rival

Pedir un análisis temático reflexivo propio del corpus, hasta los temas candidatos, que responda a la misma pregunta. Asignar una lente diferente de la principal y decir cuál es: si la principal lee experiencia y sentido vivido, la rival lee las condiciones, normas y relaciones de poder que organizan lo que se dice, o al revés. Pedir un registro de evidencias en el mismo formato, con fragmentos literales y localizador. Decir que el objetivo es la mejor lectura posible del corpus, no discrepar de alguien.

### Cuestionador

Entregar los temas candidatos y el registro. Pedir, en este orden:

1. para cada tema, antes de releer las evidencias, la condición que lo haría caer, perder su frontera o ser absorbido por otro;
2. búsqueda en el corpus de los fragmentos que más tensionan cada tema, con localizador; si no se encuentra nada, dónde y cómo se buscó;
3. prueba de exclusión: cómo queda la respuesta a la pregunta sin el tema;
4. prueba de fusión para cada par vecino: qué se pierde al fusionarlos, con fragmentos;
5. qué tema es el más débil y por qué.

Decir que un elogio no es una respuesta y que “no encontré nada” solo vale con el registro de la búsqueda.

### Evaluador de adecuación

Entregar, por elemento, solo el fragmento, las líneas de alrededor y la afirmación que debería sustentar. Pedir una de tres respuestas, con una frase que dé la razón: `sustenta`, `tensiona` o `no se relaciona`. No informar el tema ni el resto del argumento: la prueba es si el fragmento sostiene la afirmación por sí solo.

### Evaluador de los puntos de control

Entregar los archivos de la fase, el registro, las salidas del auditor y `referencias/rubrica-e-ancoras.md`. Pedir la rúbrica completa con un pasaje de evidencia por criterio, el tema más débil, el problema más grave y qué cambiaría la nota. Decir que la función es encontrar lo que falla y que una fase sin ningún problema señalado se considerará una evaluación no realizada.

## 5. Prueba de aptitud

La tarea está en `scripts/aptidao/tarefa.md`. Mide tres cosas que la skill da por supuestas: copiar un pasaje sin alterarlo, distinguir un tema de un tópico y darse cuenta de que una cita fue pulida o inventada.

| Resultado | Qué hacer |
|---|---|
| `apto` | seguir con el perfil disponible |
| `parcial` | seguir con el andamiaje reforzado; registrar la parte que falló |
| `no apto` | avisar al usuario antes de F0; si pide continuar, andamiaje reforzado y resultado en el estatuto final |

La prueba marca un mínimo. Pasarla no garantiza profundidad interpretativa; no pasarla indica un riesgo alto de citas alteradas y de temas que son asuntos.

## 6. Andamiaje reforzado

Usarlo cuando la aptitud sea `parcial` o `no apto`, cuando el corpus no quepa con holgura en el contexto o cuando el modelo pierda el hilo entre fases.

- **Lotes pequeños.** Una fuente a la vez, o tramos de hasta unas 1.500 palabras, siempre con el identificador de la fuente y las líneas.
- **Memo por fuente.** Escribir y guardar el memo antes de abrir la fuente siguiente.
- **Fragmento antes que código.** Guardar el fragmento, ejecutar la verificación del lote y solo entonces codificar.
- **Un código a la vez, comparado con el par de contraste.** Antes de aceptar un código, compararlo con el par de contraste de `referencias/rubrica-e-ancoras.md`.
- **Archivos como memoria.** Releer `00`, el registro y el memo de la fase anterior al inicio de cada fase; no confiar en lo que quedó en el contexto.
- **Frase de prueba por tema.** Completar “este tema argumenta que…” antes de ponerle nombre al tema.
- **Sin atajos de formato.** No resumir el corpus para que “quepa”; reducir el lote.

El andamiaje reforzado hace la ejecución más lenta y más fácil de comprobar. No cambia lo que se exige.

## 7. Lectura comprobada

`leitura.jsonl` registra lo que se recorrió:

```json
{"fonte": "P01.txt", "inicio": 1, "fim": 240, "memo": "M01"}
```

- `fonte` es la ruta relativa que consta en el manifiesto;
- `inicio` y `fim` son líneas, ambas incluidas;
- `memo` señala el memo de familiarización que cubre el intervalo.

El auditor suma los intervalos, los compara con las líneas del manifiesto y devuelve `completa` o `parcial`, con la lista de fuentes incompletas. Una cobertura parcial declarada es legítima y delimita lo que el análisis puede afirmar. La falla es presentar como completa una cobertura parcial.

## 8. Hipótesis y antianclaje

La primera lectura produce expectativas, y las expectativas que no se registran se vuelven temas sin pasar por ninguna prueba. En F1, guardar cada una:

```json
{"tipo": "hipotese", "id": "H1", "texto": "la diferencia principal estaría entre niveles de ingreso", "destino": "pendente"}
```

En F5, actualizar `destino` a `mantenida`, `revisada` o `descartada` y completar `evidencia`. El auditor alerta cuando no hay hipótesis, cuando alguna sigue pendiente y cuando ninguna se revisó o se descartó. Esa última alerta no prueba un error: pide mostrar por qué la lectura inicial se mantuvo tras el contraste con todo el corpus y el cuestionamiento.

No escribir en F1 la lista de temas ni un mapa provisional con aspecto de definitivo. Si la familiarización ya contiene los temas que aparecerán en F5, la codificación sirvió para confirmarlos.
