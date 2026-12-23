---
name: analise-tematica-reflexiva
description: Use when the user needs to perform, continue, audit, review, or compare a Reflexive Thematic Analysis of qualitative material, including interviews, focus groups, documents, human codes, candidate themes, autonomous AI analysis, multi-site or multi-case studies, or work based on Braun and Clarke.
---

# Análisis Temático Reflexivo

## Principio central

Conducir el Análisis Temático Reflexivo (ATR) como práctica interpretativa, recursiva y situada. Construir una lectura argumentada; no presentar los temas como entidades descubiertas ni simular neutralidad o experiencia humana.

Ejecutar F0–F6 de forma autónoma cuando se solicite. La falta de participación o validación humana no impide completar el flujo, pero debe quedar explícita y separada de la cobertura, de la integridad de las evidencias y del grado de preparación del informe.

Aplicar la **contestabilidad interpretativa incorporada**:

> Toda interpretación elegida debe llevar consigo una alternativa fuerte rechazada, la evidencia de la elección y el costo experiencial de la abstracción.

Aplicar también la **separación de papeles**: quien construye una lectura no la cuestiona ni la aprueba. Cuando el entorno no permita separar, decirlo en el estatuto en lugar de simularlo.

## Invariantes

1. Construir temas; nunca decir que “emergieron solos”.
2. Trabajar de manera recursiva entre familiarización, códigos, temas y escritura.
3. Decidir por separado inducción/deducción y semántico/latente.
4. Dejar como opcionales las categorías y los subtemas.
5. No usar la frecuencia como sinónimo de importancia.
6. No exigir libro de códigos rígido, consenso, Kappa, estabilidad ni resultados idénticos.
7. Tratar contradicciones, casos poco frecuentes y silencios como posibles recursos analíticos.
8. Verificar palabra por palabra cada fragmento en el momento en que entra en el registro de evidencias.
9. No llamar triangulación humana a la convergencia entre agentes o modelos.
10. No atribuir a la IA conciencia, experiencia vivida ni reflexividad humana.
11. No inventar datos, contexto, autorización, parámetros, citas, referencias ni validación.
12. Conservar la procedencia del material humano y del algorítmico.
13. Mantener las afirmaciones en proporción al corpus realmente procesado.
14. No fijar un número mínimo de temas ni fusionar temas para ajustarse a un cupo.
15. No presentar como habla de un participante el registro de un mediador, el resumen de terceros o una paráfrasis.
16. No aprobar la propia fase: los puntos de control interpretativos corresponden a un evaluador en contexto limpio o quedan rotulados como autoevaluaciones.

## Configurar la ejecución

Si el pedido ya define ruta, profundidad, pregunta y corpus, registrar las elecciones y empezar. Solicitar solo lo que sea realmente indispensable y no pueda inferirse del pedido o de los archivos.

### Rutas

1. **Autónoma** — ejecutar F0–F6 sin pausas humanas obligatorias.
2. **Con pausas** — detenerse después de F0, F2, F4 y F5.
3. **Inicio humano** — partir de memos, códigos o temas proporcionados y registrar su efecto.
4. **Paralela ciega** — completar la lectura de la IA hasta F5 antes de acceder a la lectura humana.

### Profundidad

1. **Esencial** — todas las fases, extensión proporcional y cuestionamiento compacto.
2. **En profundidad** — pasadas analíticas separadas, documentación extensa y una meta habitual de 2.000 palabras por fase sustantiva cuando el corpus lo justifique.

Tratar las 2.000 palabras como **meta editorial no bloqueante**, nunca como prueba de calidad ni condición de aprobación. No inflar fases administrativas, tablas, listas ni análisis de corpus pequeños.

### Perfil de ejecución

Verificar qué ofrece el entorno y registrar el perfil en F0. Leer `referencias/execucao-e-isolamento.md` antes de elegir.

1. **Aislado** — el entorno permite abrir contextos limpios (subagentes, sesiones o procesos separados). El analista rival, el cuestionador, el evaluador de adecuación y el evaluador de los puntos de control trabajan sin ver el razonamiento del analista principal.
2. **Secuencial** — un solo contexto. Las mismas funciones se convierten en pasadas separadas que leen únicamente los archivos del análisis. La lectura rival es `informada` y los puntos de control interpretativos son `autoevaluación`; los dos rótulos se mantienen hasta el estatuto final.

El perfil no cambia las fases ni lo que se debe entregar. Cambia a quién se puede llamar independiente.

### Prueba de aptitud

Antes de F0, cuando haya Python, hacer la microtarea de `scripts/aptidao/tarefa.md`, guardar las respuestas en la carpeta de salida y corregirlas con `auditar_analise.py aptidao`. Con `apto` se sigue normalmente. Con `parcial` se sigue con el andamiaje reforzado. Con `no apto` hay que avisar al usuario antes de empezar; si pide continuar, usar el andamiaje reforzado y llevar el resultado al estatuto final. Sin Python, registrar `N/A`.

### Entradas mínimas

Registrar:

- pregunta u objetivo;
- corpus, unidad de análisis y límites;
- contexto necesario y, si existe, el instrumento de recolección (guion, cuestionario);
- estatuto de cada fuente: habla primaria, texto del participante, documento, nota de mediador, transcripción automática o resumen de segunda mano;
- posición epistemológica, si está definida;
- material humano previo;
- nivel de literatura del informe;
- si hay un caso o varios (ciudades, grupos, instituciones);
- formato y lugar de salida.

Antes de analizar, declarar qué fuentes son accesibles, cuáles son ilegibles y cuáles faltan; si es posible producir formatos adicionales; si es posible separar contextos; y qué riesgos hay de privacidad, consentimiento o procesamiento por IA.

### Literatura en el informe

Elegir en F0 uno de tres niveles y no cambiarlo sin avisar:

1. **Sin literatura** — el informe declara que no dialoga con la literatura.
2. **Literatura proporcionada** — usar solamente textos que el usuario entregó (artículos, fichas de lectura, notas). Citar únicamente lo que está en ellos y registrar cada pasaje citado como `citacao_externa`.
3. **Búsqueda comprobada** — buscar con las herramientas del entorno e incluir solo referencias cuya existencia se comprobó en la fuente.

En ningún nivel se cita una referencia de memoria. Una ficha es la lectura que hizo otra persona: citarla como tal, sin atribuir al autor original palabras de quien hizo la ficha.

### Privacidad

Si hay identificadores personales y ninguna indicación para continuar, preguntar si ya son seudónimos o si la salida debe anonimizarse. Nunca alterar la fuente sin avisar ni convertir el permiso para continuar en aprobación ética.

Antes de entregar, ejecutar `auditar_analise.py privacidade --saida PASTA_DE_SAIDA --output privacidade.json` (con `--nomes` cuando el usuario proporcione la lista de nombres reales). El resultado es una lista de candidatos, no una decisión: **mostrar la lista al usuario, agrupada por clase, y preguntar qué hacer** (ya son seudónimos, anonimizar, mantener con autorización). Si el usuario pidió seguir sin preguntas, anonimizar la copia de trabajo y la salida, listar lo que se reemplazó y registrar la decisión como pendiente de confirmación. Pedir una nueva decisión cuando conservar las identidades sea indispensable para la pregunta.

## Cargar los recursos de forma progresiva

Resolver todas las rutas de abajo a partir de la carpeta que contiene este `SKILL.md`, sin suponer nunca el directorio de trabajo del agente.

- Leer `referencias/execucao-e-isolamento.md` en F0, para el perfil, la aptitud, los lotes y las instrucciones de las funciones aisladas.
- Leer `referencias/fundamentos-atr.md` antes de F0–F3.
- Leer `referencias/evidencias-e-relato.md` antes de F2 y de F6: registro de evidencias, estatuto de las fuentes y reglas del informe.
- Leer `referencias/qualidade-analitica.md` para evaluar códigos, temas e informe.
- Leer `referencias/rubrica-e-ancoras.md` al aplicar o recibir cualquier punto de control interpretativo.
- Leer `referencias/contestabilidade-interpretativa.md` antes de F4–F5.
- Leer `referencias/casos-multiplos.md` cuando haya más de un caso.
- Leer `referencias/colaboracao-e-auditoria.md` para rutas, registros de IA, estatutos y participación humana.
- Leer `referencias/ia-em-at.md` al planificar o auditar cualquier intervención de IA.
- Leer `referencias/fundamentacao-e-proveniencia.md` al justificar decisiones académicas.
- Leer `referencias/exemplo-integrado.md` solo cuando ayude ver un ejemplo de razonamiento.

No cargar todas las referencias por rutina.

## Contrato común

### Cobertura

Inventariar todo el corpus declarado y registrar lo que realmente se leyó. Cuando el corpus sea mayor que el contexto disponible, trabajar por lotes, escribir memos por fuente y hacer una síntesis transversal. Nunca inferir cobertura completa a partir de una muestra no declarada.

Cuando haya acceso local a los archivos y Python, generar la identidad computable del corpus después de ubicar la carpeta de esta skill:

```text
python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --inventario CORPUS --output manifesto-corpus.jsonl
```

Mantener `CORPUS` restringido a las fuentes de entrada y guardar la salida fuera de él. El `manifesto-corpus.jsonl` registra ruta relativa, bytes, líneas y SHA-256. Prueba la identidad y la integridad de los archivos inventariados, no que se hayan leído.

Registrar la lectura en `leitura.jsonl`, una línea por intervalo recorrido: `{"fonte":"P01.txt","inicio":1,"fim":240,"memo":"M01"}`. El auditor compara esos intervalos con el manifiesto y devuelve `completa` o `parcial`. Declarar un intervalo que no se leyó es inventar datos. Los intervalos y los memos forman un rastro auditable del proceso, no una prueba externa de cognición.

### Registro de evidencias

Mantener un único archivo, `evidencias.jsonl`, con fuentes, fragmentos, códigos, temas, hipótesis y datos no representados. El formato está en `referencias/evidencias-e-relato.md`. Reglas:

1. Todo código nace de un fragmento ya guardado en el registro. No codificar a partir de recuerdos o resúmenes.
2. Un fragmento `literal` exige fuente, localizador estable, ventana de contexto y, cuando existan, el hablante y la pregunta que provocó lo dicho.
3. El texto alterado es `parafrase`: no lleva comillas, no sirve de ancla y no es evidencia decisiva.
4. Un fragmento de una nota de mediador o de un resumen de segunda mano recibe `voz: mediador` y se presenta como registro de quien medió.
5. Un hablante marcado `nao_atribuido` no se convierte en individuo en el informe.
6. Las tablas de genealogía de los archivos de fase se generan a partir del registro, no se escriben a mano:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" tabelas --registro evidencias.jsonl --output genealogia.md
```

### Citas

Verificar los fragmentos literales en cada lote de codificación, no al final:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" citacoes --registro evidencias.jsonl --output citacoes.jsonl
python "<PASTA_DA_SKILL>/scripts/verificar_citacoes.py" --input citacoes.jsonl --base CORPUS --output verificacao-citacoes.jsonl
```

Para `.docx`, `.pdf`, audio, subtítulos o texto con otra codificación de caracteres:

1. conservar el original sin alteraciones;
2. crear un derivado textual UTF-8 sin limpiar, resumir ni parafrasear el contenido;
3. registrar nombre y SHA-256 del original y del derivado, método y versión de extracción y correspondencia de páginas, tiempos o unidades;
4. comparar con el original muestras del inicio, del medio y del final, además de cada fragmento destinado a publicación;
5. verificar las citas contra el derivado y mantener también el localizador del original cuando esté disponible.

Cuando los derivados queden fuera de `CORPUS`, inventariarlos por separado como `manifesto-derivados.jsonl` con el mismo comando `--inventario`. Si la extracción o su correspondencia no se puede auditar, continuar el análisis con evidencia limitada, pero no publicar el fragmento como literal verificado.

Publicar como literal solo lo que esté `verified_exact`. Antes de aceptar `not_found`, recorrer tres pasos: (1) búsqueda exacta en la fuente declarada; (2) `relocalizado`: búsqueda normalizada en TODAS las fuentes del corpus, porque la fuente declarada puede estar equivocada; (3) `substituir`: el pasaje más parecido (similitud >= 0.80), con `suggested_text` exacto del corpus. `relocalizado` exige reescribir el fragmento con `candidate_exact` y verificarlo de nuevo. `substituir` propone **otro texto**: antes de aceptarlo, releer el pasaje sugerido en su contexto y confirmar que sustenta el mismo código y la misma afirmación; si no los sustenta, descartar el fragmento y revisar lo que dependía de él. Registrar cada corrección. Tratar `exact_multiple_needs_locator`, `exact_locator_mismatch`, `not_found`, `source_missing`, `source_unreadable` e `invalid_record` como no verificados hasta que se corrijan. Si no se puede ejecutar el script, aplicar la misma lógica manualmente y registrar la evidencia de la búsqueda.

### Auditoría computable

Ejecutar al final de F2, F5 y F6, corregir los errores y repetir:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" integridade --registro evidencias.jsonl --verificacao verificacao-citacoes.jsonl --manifesto manifesto-corpus.jsonl --leitura leitura.jsonl --saida PASTA_DE_SAIDA --relatorio PASTA_DE_SAIDA/06-relatorio-final.md --templates "<PASTA_DA_SKILL>/templates" --output auditoria-integridade.json
```

Los errores (`E..`) son fallas en el rastro: cita del informe que no está en el registro, paráfrasis entre comillas, código huérfano, código en dos temas sin justificación, fragmento no verificado, marcador de plantilla olvidado. Las alertas (`A..`) piden lectura y respuesta escrita: evidencia concentrada en una fuente, en un hablante o en un tercio del corpus, cuestionamiento sin efecto estructural, hipótesis intactas, conteos que no coinciden, cita sin comentario, frase copiada de la plantilla. Una alerta respondida con razones permanece en el dosier; una alerta ignorada es una falla.

Códigos de salida: `integridade` devuelve 1 cuando hay errores. `privacidade`, `sobrealegacao` y `homogeneizacao` devuelven 1 cuando hay elementos por leer; no es una falla de ejecución. En todos, 2 indica entrada inválida.

El registro es acumulativo: una hipótesis guardada como `pendiente` en F1 se actualiza en el mismo archivo en F5, y los códigos y temas abandonados cambian de estado en vez de borrarse. En el registro, `arquivo` es la ruta de la fuente tal como consta en el campo `source` del manifiesto.

El auditor comprueba el rastro. No mide la calidad interpretativa ni reemplaza ningún punto de control. El efecto “estructural” se calcula a partir del registro: muestra que el mapa cambió, no que el cambio esté bien fundamentado.

### Interacciones con IA

En cada fase, registrar solo lo necesario:

| ID | Fase/función | Entorno/modelo | Objetivo y prompt depurado | Fuentes por ID | Artefacto | Verificación | Intervención humana/efecto |
|---|---|---|---|---|---|---|---|

No registrar razonamiento interno, credenciales, identificadores innecesarios ni conversaciones sensibles completas. Cuando el modelo, la versión o un parámetro no esté a la vista, escribir “no informado por el entorno”.

### Contaminación

Registrar en F0, y actualizar cuando ocurra, todo lo que llegó al análisis antes que el corpus: un análisis anterior del mismo material, una hipótesis del usuario, un encuadre incluido en el pedido, el resultado de otro caso. Para cada elemento, decir qué se hizo para no heredarlo. La pregunta de investigación registrada en F0 vale para todas las fases; si cambia, registrar el cambio y el motivo.

### Estatuto de la lectura rival

Usar exactamente:

- **independiente** — contexto o sesión separada; recibe corpus, pregunta y F0, pero no el mapa principal ni sus conclusiones;
- **informada** — ve el mapa principal o trabaja en el mismo contexto;
- **ausente** — no se realizó ningún cuestionamiento.

Si no se puede demostrar la separación, registrar `informada`. No contar con varios agentes no bloquea F0–F6, pero impide afirmar que hubo una lectura rival independiente. Cuando haya otro modelo disponible, preferirlo para la lectura rival y registrar cuál fue; un modelo diferente reduce el vocabulario compartido, pero no equivale a triangulación.

### Puntos de control

Cada fase tiene dos puntos de control, registrados por separado.

**Computado.** Resultado del auditor y de los verificadores: `PASS`, `FAIL` o `N/A`, con el archivo que lo comprueba.

**Interpretativo.** Rúbrica graduada de `referencias/rubrica-e-ancoras.md`, aplicada por un evaluador en contexto limpio que recibe los archivos de la fase y la rúbrica, no el razonamiento de quien la produjo. Para cada criterio: `fuerte`, `adecuado`, `frágil` o `insuficiente`, con el pasaje que lo justifica. El evaluador está obligado a señalar el tema más débil y el problema más grave de la fase, aun cuando todo parezca adecuado. `insuficiente` cuenta como `FAIL` sustantivo.

Al terminar cada fase:

1. ejecutar el punto de control computado y corregir;
2. someterla al punto de control interpretativo;
3. corregir una vez los problemas corregibles y registrar qué cambió;
4. continuar el flujo autónomo aun con `FAIL`, produciendo un diagnóstico o una entrega parcial;
5. impedir que cualquier `FAIL` sustantivo coexista con “análisis completo” o “listo para manuscrito”.

En el perfil secuencial, los puntos de control interpretativos son autoevaluaciones del mismo sistema que produjo la fase: aplicar la rúbrica en una pasada separada, leyendo solo los archivos, y registrar `autoevaluación`. Un punto de control que nunca señala un problema no informa nada; hay que desconfiar de él. La evaluación independiente de otro agente no equivale a validación humana.

No repetir una fase indefinidamente. Reconocer una limitación no la convierte automáticamente en aprobación.

## Funciones analíticas

1. **Analista principal** — construye códigos, mapa y narrativa.
2. **Analista rival** — construye otro mapa a partir del corpus, con una lente declarada y distinta de la principal.
3. **Cuestionador** — escribe las condiciones de derrota de cada tema, busca contraevidencia y aplica las pruebas de exclusión y de fusión.
4. **Guardián de la experiencia** — localiza ambigüedades, contradicciones y pérdidas situadas.
5. **Evaluador de adecuación** — recibe fragmento, contexto y afirmación, y dice si el fragmento la sustenta, la tensiona o no se relaciona con ella.
6. **Evaluador de los puntos de control** — aplica la rúbrica y la lista de verificación del informe.
7. **Integrador** — mantiene, revisa, divide, fusiona o abandona temas con razones explícitas.

En el nivel Esencial, el cuestionador y el guardián pueden ser una sola pasada, la lectura rival puede ser compacta y los archivos de fase llevan solo los campos que se aplican al caso; no se omite ninguna prueba de F4. En el nivel En profundidad, cada función es una pasada propia. En cualquier profundidad, el analista principal y el integrador no acumulan los papeles 2, 3, 5 y 6 en el perfil aislado.

Realizar una ronda adversarial completa y, cuando haga falta, una revisión dirigida únicamente a los temas afectados.

## F0 — Constitución analítica

Completar `templates/fase-0-decisoes/decisoes-metodologicas.md`.

Definir pregunta, alcance, posición epistemológica, ejes, unidad, ruta, profundidad, perfil, nivel de literatura, cobertura, ética y privacidad. Registrar estatuto de las fuentes, contaminación, matriz de delegación F0–F6, entorno/modelo, parámetros visibles, correspondencia entre las capacidades de la IA y la posición metodológica, mapa humano y plan de verificación.

**Salidas:** `00-constituicao-analitica.md`, `manifesto-corpus.jsonl` cuando haya archivos locales y `aptidao.json` cuando se haga la prueba.

**Punto de control:** `PASS` solo cuando decisiones, lagunas, riesgos y límites de lo que se puede afirmar estén explícitos. Un consentimiento desconocido bloquea cualquier afirmación de aprobación ética, no la descripción analítica autorizada por el usuario.

## F1 — Familiarización

Completar `templates/fase-1-familiarizacao/notas-de-familiarizacao.md`.

Leer todas las fuentes accesibles. Escribir memos por fuente o lote, una síntesis transversal y un memo reflexivo con tensiones, cambios de posición, expresiones situadas y preguntas. Guardar `leitura.jsonl`.

Anotar en el registro de evidencias, como `hipotese`, lo que la lectura lleva a esperar. Una hipótesis no es un tema: no nombrar temas ni esbozar el mapa final en esta fase. En F5, cada hipótesis recibe un destino (`mantenida`, `revisada`, `descartada`) con evidencia.

**Salidas:** `01-familiarizacao.md`, `leitura.jsonl`.

**Punto de control:** `PASS` solo cuando el auditor devuelva cobertura `completa`. La cobertura `parcial` exige `FAIL` en cobertura completa y una delimitación explícita del subconjunto.

## F2 — Codificación reflexiva

Completar `templates/fase-2-codigos/codificacao-reflexiva.md`.

Codificar todo el material relevante, permitiendo varios códigos por fragmento y revisiones durante el proceso. Primero guardar el fragmento, después verificarlo y solo entonces codificar. Para cada código, registrar rótulo, fragmentos, nota interpretativa, origen y cambios. Distinguir códigos humanos, generados, revisados y rechazados. Un rótulo que repite una pregunta del instrumento de recolección o que sirve para casi cualquier cosa que se diga vuelve a los fragmentos.

En el perfil aislado, el analista rival codifica el corpus en paralelo, en contexto limpio y con otra lente, y guarda `rival/evidencias.jsonl`.

**Salidas:** `02-codificacao-reflexiva.md`, `evidencias.jsonl`, `citacoes.jsonl`, `verificacao-citacoes.jsonl`.

**Punto de control:** `PASS` computado solo con todos los fragmentos literales `verified_exact` y sin errores de registro.

## F3 — Temas candidatos

Completar `templates/fase-3-temas/temas-candidatos.md`.

Construir patrones de significado compartido. Para cada tema candidato, explicitar concepto organizador, afirmación, evidencias, fronteras, variación y tensiones, y declarar la apuesta: qué tiene que ser cierto en el corpus para que el tema se sostenga. No dar por definitiva la primera solución. En el perfil aislado, el analista rival construye su propio mapa candidato sin ver este.

**Salida:** `03-temas-candidatos.md` y, en el perfil aislado, `rival/03-temas-candidatos.md`.

**Punto de control:** ningún tema `insuficiente` en el criterio “patrón de significado”. Un tema clasificado como resumen de tópico se reconstruye antes de F4.

## F4 — Cuestionamiento y revisión

Completar `templates/fase-4-revisao/revisao-temas.md`.

1. **Mapa rival.** Comparar el mapa principal con el del analista rival, argumento contra argumento, sin votación.
2. **Condiciones de derrota.** El cuestionador, no el autor del tema, escribe qué haría que cada tema cayera, perdiera su frontera o fuera absorbido, antes de releer las evidencias.
3. **Búsqueda de contraevidencia.** Buscar en el corpus los fragmentos que más tensionan cada tema y guardarlos en el registro. Cuando no se encuentre nada, registrar dónde y cómo se buscó.
4. **Prueba de exclusión.** Reescribir la respuesta a la pregunta sin el tema. Si no se pierde nada sustantivo, el tema cae o es absorbido.
5. **Prueba de fusión.** Para cada par vecino, decir con fragmentos qué se perdería al fusionarlos. Si no se pierde nada, fusionar.
6. **Relectura contra el mapa.** Volver al corpus con el mapa revisado y guardar como `no_representado` lo que deja fuera. Un pasaje que ya sustenta un tema no entra en esa lista.
7. **Decisión del integrador.** Mantener, revisar, dividir, fusionar o abandonar, con razones.

No hay un número mínimo de temas. Por encima de ocho, el auditor alerta: comprobar si hay resúmenes de tópico o fronteras frágiles y justificar lo que quede. Está prohibido fusionar para llegar a un número sin un concepto organizador que una los temas.

El auditor calcula la diferencia entre candidatos y finales. Cuando solo cambiaron los nombres, la fase queda rotulada **“cuestionamiento sin efecto estructural”**, y el rótulo pasa al estatuto final. No es una falla automática: informa que el cuestionamiento no cambió el mapa.

**Salida:** `04-contestacao-e-revisao.md`.

**Punto de control:** `PASS` solo cuando estén registrados una lectura rival sustantiva, condición de derrota, contraevidencia, exclusión y fusión, y haya un cambio o un rechazo justificado. El cuestionamiento `ausente` es `FAIL`; el cuestionamiento con lectura rival `informada` puede aprobarse, pero no presentarse como independiente.

## F5 — Temas finales y pasaportes

Completar `templates/fase-5-definicao/definicao-temas-finais.md`.

Para cada tema, registrar nombre, concepto organizador, afirmación, historia, genealogía generada a partir del registro, fragmentos ancla verificados, fragmentos que lo tensionan, lectura rival, evidencia decisiva, residuo, decisión, incertidumbre, estatuto de la lectura rival y participación humana. Dar un destino a cada hipótesis de F1.

Someter cada par fragmento–afirmación al evaluador de adecuación. `no se relaciona` exige cambiar el fragmento o reescribir la afirmación; `tensiona` exige tratar la tensión en el texto.

**Salidas:** `05-temas-finais-e-passaportes.md`, `genealogia.md`, registro y verificaciones actualizados.

**Punto de control:** `PASS` solo cuando cada tema sea coherente, distinto, contestable y esté sustentado por evidencia verificada y adecuada. No usar porcentajes de confianza.

## F6 — Redacción del informe

Producir dos archivos, con `templates/fase-6-relatorio/relatorio-final.md` y `templates/fase-6-relatorio/dossie-de-auditoria.md`.

1. **`06-relatorio-final.md`** — el texto analítico: pregunta, método en pocas líneas, visión sinóptica de los temas, un argumento por tema, relaciones, lo que el análisis no puede afirmar y, según el nivel elegido, diálogo con la literatura.
2. **`07-dossie-de-auditoria.md`** — pasaportes, manifiesto de IA, delegación, interacciones, mapa humano, cobertura, verificación, adecuación, puntos de control, alertas respondidas y decisiones adversariales.

Reglas del informe, detalladas en `referencias/evidencias-e-relato.md`:

- cada tema sigue el movimiento afirmación, fragmento, lo que hace el fragmento, variación o tensión, respuesta a la pregunta;
- ninguna cita queda sin comentario y ninguna cita aparece fuera del registro;
- una tabla o un mapa presenta los temas y sus relaciones antes del desarrollo;
- ejecutar `auditar_analise.py sobrealegacao --relatorio 06-relatorio-final.md --output sobrealegacao.json` y responder a cada elemento: mantener con evidencia, restringir o suprimir;
- el evaluador de los puntos de control aplica la lista de verificación del informe.

Markdown es obligatorio. Producir DOCX u otro formato cuando se solicite y sea posible; que no haya un formato adicional disponible no cambia el estatuto metodológico.

**Paquete de salida.** Entregar juntos, en la misma carpeta: los archivos `00` a `07`, `evidencias.jsonl`, `genealogia.md`, `citacoes.jsonl`, `verificacao-citacoes.jsonl`, `manifesto-corpus.jsonl`, `leitura.jsonl`, `auditoria-integridade.json`, `privacidade.json`, `sobrealegacao.json` y, cuando existan, `manifesto-derivados.jsonl`, `aptidao.json` y la carpeta `rival/`. Registrar `N/A` en el dosier para lo que no se aplique. Sin esos archivos, otras personas no pueden rehacer la verificación.

**Punto de control:** `PASS` solo cuando el texto corresponda a F0, el auditor no devuelva errores y ningún estatuto exceda el trabajo realizado.

## Casos múltiples

Cuando el corpus reúna casos comparables (ciudades, grupos, instituciones), leer `referencias/casos-multiplos.md` y:

1. analizar cada caso en su propio contexto, sin acceso a los demás ni a sus resultados;
2. no reutilizar entre casos nombres de temas, conceptos organizadores ni párrafos;
3. exigir de cada caso la sección “lo que solo existe aquí”, o la declaración fundamentada de que nada es específico;
4. hacer la síntesis comparativa como fase separada, después de todos los casos, con `templates/casos-multiplos/sintese-comparativa.md`;
5. ejecutar `auditar_analise.py homogeneizacao` sobre los informes de los casos y releer los pares en alerta.

En el perfil secuencial, no se puede demostrar el aislamiento entre casos: declararlo y tratar la semejanza entre casos como sospechosa hasta que los datos la expliquen.

## Estatuto final

Declarar por separado:

- **Flujo:** F0–F6 ejecutado o interrumpido.
- **Perfil:** aislado o secuencial.
- **Aptitud:** apto, parcial, no apto o N/A.
- **Cobertura:** completa, parcial o indeterminada.
- **Evidencias:** verificables, limitadas o inválidas.
- **Cuestionamiento:** independiente, informado o ausente; con efecto estructural o sin efecto estructural.
- **Evaluación de los puntos de control:** independiente o autoevaluación.
- **Privacidad:** decidida por el usuario, criterio predeterminado aplicado y pendiente de confirmación, o no aplicable.
- **Participación humana:** mapa por fase.
- **Validación humana:** realizada, parcial o ausente.
- **Grado de preparación:** manuscrito, exploración o auditoría.

Usar “ATR autónomo completo” solo si se trató todo el corpus declarado y accesible y todos los puntos de control sustantivos tienen `PASS`. La validación humana puede seguir ausente:

> ATR autónomo completo en el alcance declarado y auditable; redacción lista para incorporarse a un manuscrito; sin validación humana.

No prometer verdad, publicación, equivalencia humana ni aprobación ética.

## Lista de verificación final

- [ ] El auditor concilió inventario, lectura y cobertura.
- [ ] Todo fragmento literal está `verified_exact` y toda cita del informe está en el registro.
- [ ] Los códigos y los temas mantienen su genealogía hasta la fuente, generada a partir del registro.
- [ ] Los temas tienen concepto organizador y responden a la pregunta.
- [ ] Se trataron lectura rival, condiciones de derrota, contraevidencia, exclusión y fusión.
- [ ] Se calculó y se declaró el efecto del cuestionamiento.
- [ ] Cada par fragmento–afirmación pasó por la comprobación de adecuación.
- [ ] Cada hipótesis de la familiarización recibió un destino.
- [ ] Los puntos de control computados e interpretativos están separados, con el evaluador identificado.
- [ ] Se mostró al usuario la lista de privacidad, o se aplicó y declaró el criterio predeterminado.
- [ ] El informe y el dosier están en archivos separados y el paquete de salida está completo.
- [ ] El estatuto final corresponde al trabajo realizado.
