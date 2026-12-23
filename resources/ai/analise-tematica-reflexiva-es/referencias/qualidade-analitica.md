# Calidad analítica en el ATR

## Contenido

1. Tres capas de calidad
2. Códigos
3. Temas
4. Rigor y auditabilidad
5. Errores recurrentes
6. Puntos de control por fase
7. Auditoría final

## 1. Tres capas de calidad

Evaluar de forma acumulativa:

1. **Fidelidad al ATR:** investigador activo, recursividad, coherencia epistemológica y temas construidos.
2. **Calidad analítica:** riqueza interpretativa, concepto organizador, coherencia, distinción, complejidad y narrativa.
3. **Calidad del uso de la IA:** trazabilidad, contestabilidad y conservación de la experiencia.

La tercera capa no corrige fallas en las dos primeras. Un análisis superficial con buena documentación sigue siendo superficial.

Las dos primeras capas se evalúan con la rúbrica graduada de `referencias/rubrica-e-ancoras.md`, a cargo de un evaluador en contexto limpio. La tercera la comprueba, en buena parte, `scripts/auditar_analise.py`.

## 2. Códigos

Un código útil:

- nombra algo específico;
- aclara qué aspecto del fragmento importa;
- permanece vinculado a la fuente;
- puede revisarse;
- distingue descripción e interpretación cuando hace falta;
- evita juicios morales sin sustento.

### Diagnóstico de vaguedad

Preguntar:

- ¿el código podría aplicarse a casi cualquier cosa que se diga?
- ¿solo repite el tópico de la pregunta?
- ¿se puede explicar por qué este fragmento recibió el código?
- ¿dos códigos vecinos tienen una diferencia analítica clara?
- ¿el código depende de un contexto que no se registró?

No exigir:

- un mínimo de apariciones;
- estabilidad entre rondas;
- criterios rígidos de inclusión y exclusión;
- una única aplicación correcta;
- distribución uniforme por fuente.

Un código que aparece una sola vez puede conservar una contradicción decisiva. Un código frecuente puede ser banal.

## 3. Temas

Un tema fuerte:

- responde a la pregunta;
- tiene un concepto organizador central;
- produce una afirmación, no solo un título;
- reúne fragmentos por significado compartido;
- presenta coherencia sin borrar la variación;
- es distinto de los demás;
- tiene un alcance manejable;
- contribuye a una narrativa integradora.

### Prueba del concepto organizador

Completar:

> Este tema argumenta que...

Si la frase solo enumera asuntos, participantes o preguntas, es probable que el tema resuma un dominio.

### Coherencia interna

Los datos no tienen que decir lo mismo. Tienen que participar de una relación interpretativa que se pueda explicar. Una contradicción puede formar parte del tema cuando el argumento muestra su función.

### Distinción externa

Preguntar qué se perdería si dos temas se fusionaran. Si no se pierde nada sustantivo, fusionar.

### Cantidad de temas

No hay un número correcto ni un mínimo. Dos temas densos pueden responder mejor que seis superficiales. Muchos temas suelen indicar que se ascendieron códigos o asuntos a tema; por eso el auditor alerta por encima de ocho. Reducir el número juntando temas sin un concepto organizador común cambia un problema por otro.

### Casos divergentes

No usarlos como prueba positivista de falsación. Examinar cómo restringen, complican o redirigen la lectura.

## 4. Rigor y auditabilidad

Adaptar la tradición de *trustworthiness* sin importar supuestos incompatibles:

### Credibilidad

Demostrar un trabajo detenido con el corpus, interpretaciones densas, tensiones tratadas y diálogo humano cuando lo hubo.

### Dependabilidad

Permitir que se reconstruyan las decisiones, los cambios y las condiciones del proceso. No prometer que otro analista produciría los mismos temas.

El manifiesto computado prueba la identidad, el tamaño y la integridad de los archivos; no prueba la lectura. Los intervalos recorridos, los lotes y los memos sustentan la afirmación de cobertura como rastro del proceso, pero siguen abiertos a una nueva comprobación y no deben presentarse como observación externa de la actividad del agente.

### Confirmabilidad

Mostrar cómo se vinculan las afirmaciones con los datos y cómo influyeron los posicionamientos en las elecciones. No prometer objetividad.

### Transferibilidad

Ofrecer contexto suficiente para que quienes leen evalúen si el análisis es pertinente en otros escenarios. No reivindicar validez externa estadística.

### Reflexividad

En el caso de los humanos, registrar posición, relaciones, experiencia y elecciones. En el caso de la IA, registrar solo la reflexividad operativa:

- instrucciones recibidas;
- supuestos movilizados;
- influencia de la pregunta y de las teorías proporcionadas;
- incertidumbres y alternativas;
- limitaciones de acceso, contexto y capacidad.

## 5. Errores recurrentes

| Error | Corrección |
|---|---|
| temas iguales a las preguntas | reconstruir por significado compartido |
| muchos códigos genéricos | volver a los fragmentos y precisar la acción o la idea |
| frecuencia como importancia | justificar la relevancia para la pregunta |
| categoría obligatoria | quitarla cuando no agregue interpretación |
| consenso de agentes | sustituirlo por rivalidad argumentada |
| cita pulida | usar el texto literal o marcar la paráfrasis |
| la teoría sugerida domina el corpus | producir una lectura rival sustantiva; independiente solo si hay aislamiento demostrado |
| prosa sofisticada sin sustento | mostrar genealogía y fragmentos |
| casos poco frecuentes relegados a una sección aparte | probar si tensionan los temas centrales |
| incertidumbre borrada | registrar la zona y la consecuencia |

### Poder, memoria y situación de entrevista

| Situación | Tratamiento |
|---|---|
| autoridad institucional | tratar cargo, mandato, interés y acceso como posición, no como superioridad epistémica |
| reivindicación de liderazgo o de mérito | comparar autoría declarada, temporalidad, trabajo colectivo y condiciones de posibilidad |
| eufemismo o negativa a responder | separar lo dicho, lo no dicho, lo inferido y lo documentado; no convertir el silencio en confirmación |
| explicación retrospectiva | analizar la atribución causal como posición; distinguir secuencia, mecanismo, evidencia y contrafactual |
| pregunta que induce la respuesta | registrar coproducción, asimetría y correcciones posteriores |
| contenido confidencial | separar el material analizable del fragmento publicable y mantener la procedencia con un ID seguro |

Evitar la deferencia y la moralización. Una versión institucional puede ser relevante sin ser automáticamente verdadera; un cuestionamiento puede ser fuerte sin acusar a los participantes de mentir o de tener intenciones ocultas.

## 6. Puntos de control por fase

Cada fase tiene un punto de control computado y uno interpretativo, registrados por separado.

- **Computado:** `PASS`, `FAIL` o `N/A`, con el archivo del auditor o del verificador que lo comprueba.
- **Interpretativo:** `fuerte`, `adecuado`, `frágil` o `insuficiente` por criterio de la rúbrica, con pasaje de evidencia, tema más débil y problema más grave. `insuficiente` cuenta como `FAIL` sustantivo.

Un `FAIL` permite continuar el flujo y producir un diagnóstico, pero bloquea “análisis completo” y “listo para manuscrito”.

| Fase | Punto de control computado | Punto de control interpretativo | Falla que impide la aprobación |
|---|---|---|---|
| F0 | manifiesto generado; aptitud corregida | decisiones, estatuto de las fuentes, contaminación y límites explícitos | inventar autorización, modelo, parámetro o posición |
| F1 | lectura conciliada con el manifiesto | memos por fuente; hipótesis sin lista de temas | leer una muestra y afirmar que se leyó el corpus completo |
| F2 | fragmentos `verified_exact`; registro sin errores | códigos específicos y que van más allá del instrumento de recolección | código sin fragmento verificado; codificar de memoria |
| F3 | temas candidatos en el registro | clasificación de cada tema: patrón de significado, mixto o resumen de tópico | tópico, pregunta o resumen de dominio mantenido como tema |
| F4 | diferencia entre candidatos y finales calculada | lectura rival sustantiva; condiciones de derrota de quien cuestiona; contraevidencia, exclusión y fusión registradas | lectura rival ausente, caricaturesca o falsamente independiente |
| F5 | ningún código huérfano; anclas literales; hipótesis con destino | pasaporte; adecuación de cada par fragmento–afirmación | tema sin genealogía; ancla que no sustenta la afirmación |
| F6 | ninguna cita fuera del registro; sin marcadores de plantilla | rúbrica del informe y lista de verificación | sobreafirmación mantenida sin respuesta; literalidad no demostrada |

Un punto de control evaluado por quien produjo la fase es una autoevaluación y así debe rotularse. Los puntos de control que siempre se aprueban, sin ningún problema señalado, indican que la evaluación no se hizo de verdad.

Aplicar el bloqueo a la afirmación, no al archivo:

- mantener la salida parcial para auditoría;
- excluir las citas no verificadas del cuerpo publicado;
- delimitar el subconjunto realmente analizado;
- no convertir un aviso en `PASS`;
- no exigir validación humana para completar una ruta autónoma.

## 7. Auditoría final

- [ ] La pregunta, la epistemología y las afirmaciones son coherentes.
- [ ] La cobertura del corpus está declarada.
- [ ] Los códigos sustantivos tienen fragmentos y localización.
- [ ] Los temas no reproducen tópicos del guion.
- [ ] Los conceptos organizadores son claros.
- [ ] La variación y la contradicción se interpretaron.
- [ ] Los fragmentos publicados están `verified_exact`.
- [ ] Se trataron las lecturas rivales y los residuos.
- [ ] El estatuto de la lectura rival es independiente, informada o ausente, sin ambigüedad.
- [ ] El efecto del cuestionamiento (estructural o sin efecto estructural) está declarado.
- [ ] Los puntos de control computados e interpretativos están separados, con el evaluador identificado.
- [ ] Ningún registro de mediador, resumen o paráfrasis aparece como habla.
- [ ] Todos los `FAIL` aparecen en el estatuto final.
- [ ] El texto presenta un argumento, no un inventario.
- [ ] Las limitaciones no se convirtieron en promesas.
