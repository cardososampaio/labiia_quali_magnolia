# Evidencias e informe

## Contenido

1. Registro único de evidencias
2. Estatuto de las fuentes
3. Fragmentos: literal, paráfrasis, contexto y hablante
4. Distribución de la evidencia
5. Informe analítico
6. Literatura
7. Sobreafirmación
8. Lista de verificación del informe
9. Dosier de auditoría

## 1. Registro único de evidencias

`evidencias.jsonl` es la única referencia válida sobre qué sustenta qué. Una línea por registro, con el campo `tipo`. Las genealogías, los conteos y las matrices se generan a partir de él; cuando el texto de una fase no coincide con el registro, el texto está equivocado.

```json
{"tipo": "fonte", "id": "F01", "arquivo": "P01.txt", "estatuto": "fala_primaria"}
{"tipo": "excerto", "id": "Q001", "fonte": "F01", "forma": "literal", "texto": "...", "localizador": "linha 42", "contexto": "linhas 38-46", "falante": "P01", "provocacao": "pregunta 3 del guion"}
{"tipo": "codigo", "id": "C01", "rotulo": "...", "excertos": ["Q001"], "estado": "ativo"}
{"tipo": "tema", "id": "TC1", "fase": "candidato", "nome": "...", "conceito": "...", "codigos": ["C01"]}
{"tipo": "tema", "id": "TF1", "fase": "final", "nome": "...", "conceito": "...", "codigos": ["C01"], "origem": ["TC1"], "ancoras": ["Q001"], "evidencia_decisiva": ["Q001"], "tensoes": ["Q014"]}
{"tipo": "hipotese", "id": "H1", "texto": "...", "destino": "pendente"}
{"tipo": "nao_representado", "id": "N1", "excerto": "Q030", "tratamento": "fuera del mapa; registrado como límite en TF2"}
{"tipo": "citacao_externa", "id": "L1", "texto": "...", "referencia": "..."}
```

| Tipo | Campos obligatorios | Campos útiles |
|---|---|---|
| `fonte` | `id`, `arquivo`, `estatuto` | `caso` |
| `excerto` | `id`, `fonte`, `texto`, `forma`; si es literal, `localizador` y `contexto` | `falante`, `voz`, `provocacao` |
| `codigo` | `id`, `rotulo`, `excertos` | `estado`, `destino`, `justificativa`, `compartilhado`, `nota`, `origem` |
| `tema` | `id`, `fase`, `nome`, `conceito`, `codigos` | `origem`, `ancoras`, `evidencia_decisiva`, `tensoes`, `busca_contraevidencia` |
| `hipotese` | `id`, `texto`, `destino` | `evidencia` |
| `nao_representado` | `id`, `excerto`, `tratamento` | |
| `citacao_externa` | `id`, `texto`, `referencia` | |

Reglas que comprueba el auditor:

- `arquivo` es la ruta de la fuente tal como aparece en el campo `source` del manifiesto;
- un fragmento listado en `tensoes` puede constar también en `nao_representado`; uno que esté en `ancoras`, en `evidencia_decisiva` o en un código del tema, no;
- `estado` del código: `activo` (predeterminado), `fusionado` (con `destino`), `rechazado` o `residuo` (con `justificativa`);
- al final, todo código `activo` pertenece a un tema final;
- un código en más de un tema final necesita el campo `compartilhado`, que dice qué hace en cada uno;
- `ancoras` y `evidencia_decisiva` solo aceptan fragmentos literales;
- un tema final registra `tensoes` o, si no se encontró nada, `busca_contraevidencia` con la descripción de la búsqueda (si falta, se genera una alerta);
- `origem` de un tema final lista los candidatos de los que proviene; es lo que permite calcular fusiones, divisiones y abandonos.

El registro crece durante el análisis. No borrar códigos rechazados ni temas candidatos abandonados: cambiar su estado. La historia del análisis queda en el archivo.

## 2. Estatuto de las fuentes

| Estatuto | Qué es | Consecuencia |
|---|---|---|
| `habla_primaria` | transcripción de habla, ya revisada | puede citarse como habla |
| `texto_del_participante` | respuesta escrita, publicación, carta | se cita como texto de quien lo escribió |
| `documento` | norma, informe institucional, noticia | se cita como documento, con autoría institucional |
| `transcripcion_automatica` | habla transcrita por una máquina, sin revisar | citar con la salvedad; no tratar como habla confirmada |
| `nota_de_mediador` | informe de moderador, nota de campo, síntesis de sesión | voz de quien medió; nunca entre comillas como habla de un participante |
| `resumen_de_segunda_mano` | ficha de lectura, reseña, resumen hecho por terceros o por IA | voz de quien resumió, guardada como `voz: mediador`; el análisis trata de la lectura de quien resumió |
| `otro` | describir en F0 | definir la consecuencia en F0 |

Dos cuidados que cambian lo que el análisis puede afirmar:

**Nota de mediador.** “Considera los votos estratégicos” es una frase del moderador sobre alguien. Puede ser evidencia de lo que registró el moderador. No es un fragmento de habla y no sustenta, por sí sola, una afirmación sobre cómo los participantes construyen sentido.

**Resumen de segunda mano.** Cuando el corpus está formado por fichas de lectura, el vocabulario recurrente puede ser de quien las hizo. Un patrón “encontrado” en veinte resúmenes escritos por la misma mano puede ser un hábito de escritura. Declarar en F0 que el análisis trata de lecturas de textos, formular la pregunta en ese nivel y no atribuir a los autores originales palabras que solo existen en el resumen.

**Cita dentro de un resumen.** Cuando la ficha o la nota reproduce entre comillas un documento o algo dicho por alguien, el fragmento sigue siendo del resumen: quien eligió y recortó el pasaje fue quien resumió. Guardarlo con `voz: mediador` y decir en el texto “la ficha cita…”. Para afirmar algo sobre el documento o la persona citada, hace falta la fuente original en el corpus.

**Cómo nombrar la fuente en el informe.** Identificar el resumen y el texto resumido sin transferir la autoría de las palabras: “la ficha de [autor, año] describe…”, y no “[autor] afirma…”. El auditor alerta cuando más de la mitad de los fragmentos de los temas viene de una fuente mediada, resumida o transcrita por una máquina; la respuesta es decir, en el informe, de quién es la voz analizada.

Es común que un corpus mezcle estatutos. Registrar el estatuto de cada fuente y comprobar, en la matriz de distribución, si los temas se apoyan en habla o en registro mediado.

## 3. Fragmentos: literal, paráfrasis, contexto y hablante

**Literal.** Copiado carácter por carácter, con localizador estable (línea, turno, página o tiempo) y `verified_exact`. Preferir el formato `linha N` del derivado textual: es el que calcula el verificador y el que puede leer el análisis de posición en el corpus; la página o el tiempo del original entran como complemento. Las supresiones internas se marcan con `[...]`; cada parte tiene que existir en el mismo fragmento.

**Paráfrasis.** Cualquier texto alterado, resumido, “limpiado” o reconstruido. Registrarlo con `forma: parafrase`, sin comillas en el informe, con la fuente y la palabra “paráfrasis”. No ancla un tema ni sirve de evidencia decisiva. Una cita armada con partes de dos intervenciones o de dos archivos es una paráfrasis.

**Contexto.** `contexto` señala la ventana alrededor del fragmento. Una frase de cuatro palabras rara vez basta para sustentar una interpretación; el auditor alerta sobre las anclas cortas. Leer la ventana antes de interpretar y registrar en `provocacao` la pregunta o la intervención que provocó el fragmento cuando cambia su sentido: la respuesta a una pregunta que induce lo que se contesta es coproducción.

**Hablante.** Usar el identificador anonimizado. Cuando la transcripción no atribuye lo dicho, guardar `nao_atribuido` y escribir “una participante del grupo”, no un individuo. No inferir un perfil (ingresos, voto, religión) que no esté en el corpus.

**Sustitución.** Cuando el verificador devuelve `substituir`, el pasaje sugerido es otro texto. Releerlo en su contexto, confirmar que sustenta el mismo código y la misma afirmación y solo entonces cambiarlo. Si el sentido cambió, descartar el fragmento y revisar lo que dependía de él.

## 4. Distribución de la evidencia

El auditor devuelve la matriz de temas por fuente y la posición de los fragmentos en el corpus. Leerla antes de cerrar F5:

| Señal | Pregunta por responder |
|---|---|
| tema apoyado en una sola fuente | ¿es un patrón o el relato de un caso? |
| un hablante ancla más de la mitad de los temas | ¿el análisis está contando la historia de una persona elocuente? |
| fragmentos concentrados en un tercio del corpus | ¿el resto se leyó con la misma atención? |
| fuente o tipo de fuente que nunca se cita | ¿qué dicen esas fuentes que los temas no alcanzan? |
| muchos fragmentos de fuente mediada | ¿los temas describen a los participantes o la mirada de quien medió? |

No corregir la distribución por cuotas. Un tema puede apoyarse legítimamente en pocas fuentes; lo que no puede es que eso quede invisible.

## 5. Informe analítico

El informe es el lugar donde el análisis ocurre por escrito. Un informe que enumera citas o resume asuntos todavía no es un análisis.

### Estructura

1. título analítico, estatuto en pocas líneas y resumen;
2. pregunta, corpus y cómo se hizo el análisis, en pocos párrafos;
3. **visión sinóptica**: tabla o mapa con los temas, el concepto organizador de cada uno y cómo se relacionan;
4. narrativa integradora: la respuesta general antes de los temas;
5. un argumento por tema;
6. relaciones entre temas y, según el nivel elegido, diálogo con la literatura;
7. **lo que este análisis no puede afirmar**;
8. conclusión proporcional al corpus y referencias efectivamente citadas.

Los pasaportes, los registros de IA, los puntos de control y las tablas de verificación quedan en el dosier. Quien lee el informe no debería tener que atravesar la auditoría para llegar al argumento.

### Movimiento de cada tema

1. **Afirmación.** Lo que el tema argumenta, en una o dos frases.
2. **Fragmento.** Literal, del registro, con fuente y localizador.
3. **Lo que hace el fragmento.** No repetir el fragmento con otras palabras. Decir qué hay en él que sustenta la afirmación: una elección de palabra, una condición, una vacilación, lo que da por supuesto.
4. **Variación o tensión.** El caso que complica, con su fragmento. Un tema sin variación suele ser un tópico.
5. **Respuesta.** Lo que el tema agrega a la respuesta a la pregunta.

Repetir los pasos 2 a 4 cuantas veces lo pida el argumento. La prueba de cada fragmento: si se puede quitar sin que el párrafo pierda sentido, estaba ahí como ilustración.

### Reglas

- Ninguna cita sin comentario interpretativo a continuación. Si hay dos citas seguidas, poner un comentario entre ellas o elegir una.
- Ningún tema apoyado en un solo fragmento y, de preferencia, tampoco en una sola fuente.
- Toda cita está en el registro como literal verificada. Las citas de la literatura entran como `citacao_externa`.
- Los conteos (“la mayoría”, porcentajes) no sustentan temas. Cuando describen el corpus, van en la presentación del corpus.
- Primera persona y verbos de construcción: “construí”, “interpreto”, “propongo”. Los temas no emergen.
- Un nombre de tema que afirme algo. “Opiniones sobre X” y “Ventajas y desventajas de Y” son nombres de tópico.

## 6. Literatura

| Nivel | Qué entra | Cómo registrarlo |
|---|---|---|
| sin literatura | nada | una frase en el método y en los límites |
| literatura proporcionada | solo textos entregados por el usuario | lista de las fuentes en F0; pasajes citados como `citacao_externa` |
| búsqueda comprobada | referencias localizadas y abiertas en el entorno | referencia completa y dónde se comprobó |

Usar la literatura para situar, tensionar o nombrar lo que el análisis construyó, no para tomar prestada su autoridad. Un concepto ajeno solo entra si el corpus lo sustenta; decir dónde.

Cuando la literatura proporcionada venga en fichas de lectura, citar la ficha como la fuente consultada. Usar comillas solo para lo que esté textualmente en el archivo, sin afirmar que son palabras del autor original, salvo que la ficha traiga la cita con página.

Una referencia recordada y no comprobada no entra en ningún nivel. Sin acceso a la fuente, escribir que el diálogo con la literatura quedó pendiente.

## 7. Sobreafirmación

`auditar_analise.py sobrealegacao` lista las frases que contienen cuatro familias de términos, fuera de las citas:

| Familia | Ejemplos | Riesgo |
|---|---|---|
| generalización | todos los, siempre, la mayoría, por lo general, “el votante de…” | afirmar algo sobre una población a partir de un corpus cualitativo |
| causalidad | lleva a, tiende a, hace que, se debe a, prueba que, determina | afirmar un mecanismo que el diseño no observa |
| cuantificación | porcentajes, “12 de 40” | usar el conteo como peso de la evidencia |
| vocabulario incompatible | emergió, surgieron de los datos, saturación, sesgo, variable independiente, confiabilidad, triangulación | importar criterios de otra tradición |

El script marca `negado_na_frase` cuando hay una negación antes del término en la misma frase; suele ser un uso legítimo, pero aun así pide respuesta. Para cada elemento, una de tres respuestas, registrada en el dosier: **mantener** con la evidencia que lo sustenta, **restringir** al corpus (“en este grupo”, “en las entrevistas analizadas”) o **suprimir**. Citar un término para rechazarlo (“no busqué saturación”) es un uso legítimo: responder “mantener” con esa razón.

La lista no es exhaustiva. El evaluador de los puntos de control lee el informe buscando el mismo problema sin depender de los términos.

## 8. Lista de verificación del informe

La aplica al informe el evaluador de los puntos de control. Adaptada de Braun y Clarke (2006, lista de quince criterios; 2021, preguntas de evaluación); consultar la fuente primaria antes de citarla en un manuscrito.

**Coherencia entre lo que se dice y lo que se hace**

- [ ] Están declarados el enfoque de análisis temático y sus supuestos.
- [ ] Lo que describe el método corresponde a lo que muestran los archivos.
- [ ] El lenguaje es coherente con la posición declarada; el investigador aparece como agente activo.
- [ ] No hay criterios importados de otra tradición presentados como calidad.

**Temas**

- [ ] Los temas son patrones de significado con concepto organizador, no asuntos ni preguntas del instrumento.
- [ ] Son coherentes por dentro y distintos entre sí.
- [ ] Se compararon unos con otros y con el corpus.

**Evidencia e interpretación**

- [ ] Los datos se interpretaron, no se parafrasearon.
- [ ] El análisis y los fragmentos se corresponden: el fragmento muestra lo que el texto afirma.
- [ ] Hay equilibrio entre narrativa analítica y fragmentos; ningún fragmento habla solo.
- [ ] La codificación cubrió el corpus, sin depender de unos pocos ejemplos vívidos.

**Texto**

- [ ] El informe cuenta una historia organizada y responde a la pregunta.
- [ ] Hay una visión sinóptica de los temas.
- [ ] Están escritos los límites de lo que se puede afirmar.

Cada elemento recibe `sí`, `en parte` o `no`, con el pasaje del informe que lo justifica. El evaluador señala los dos elementos más débiles.

## 9. Dosier de auditoría

`07-dossie-de-auditoria.md` reúne lo que permite rehacer y cuestionar el análisis: estatuto completo, manifiesto de IA, delegación, funciones aisladas y lo que recibió cada una, interacciones, mapa humano, cobertura, verificación de citas, adecuación, puntos de control computados e interpretativos, alertas del auditor con su respuesta, elementos de sobreafirmación con su respuesta, decisión de privacidad, efecto del cuestionamiento, destino de las hipótesis, pasaportes y lista del paquete de salida.

El dosier puede ser largo. El informe no tiene por qué serlo.
