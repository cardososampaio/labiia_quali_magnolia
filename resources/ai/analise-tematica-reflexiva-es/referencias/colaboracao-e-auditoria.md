# Colaboración, delegación y auditoría

## Contenido

1. Rutas
2. Delegación de IA
3. Registro de interacciones
4. Participación humana
5. Ética y privacidad
6. Estatutos

## 1. Rutas

### Autónoma

Ejecutar F0–F6 sin pausas humanas obligatorias. El análisis puede ser completo cuando se aprueban la cobertura, las evidencias y los puntos de control. Declarar la ausencia de validación humana sin tratarla como falla automática.

### Con pausas

Detenerse después de F0, F2, F4 y F5. En cada pausa, mostrar una síntesis, las decisiones, las limitaciones, las opciones reales y el efecto probable de cada opción.

### Inicio humano

Aceptar memos, códigos, categorías, temas y texto analítico. Registrar origen, fase y efecto. Verificar contra el corpus e indicar qué se mantuvo, qué se reformuló y qué se rechazó. El material humano no es la verdad de referencia (*ground truth*).

### Paralela ciega

1. Compartir pregunta, corpus y F0.
2. Ocultar la lectura humana hasta el cierre de F5.
3. Abrir las lecturas.
4. Comparar convergencias, divergencias, puntos ciegos y pérdidas.
5. No convertir la concordancia en validez.

## 2. Delegación de IA

Completar en F0:

| Fase | Función delegada | Nivel | Entorno/modelo | Verificación prevista | Papel humano |
|---|---|---|---|---|---|
| F0–F6 |  | 0–3 |  |  | no hubo/descripción |

Niveles:

- **0 — sin IA:** trabajo externo a la IA.
- **1 — apoyo:** organización, búsqueda, formato o crítica, sin decisión temática principal.
- **2 — coproducción:** la IA produce códigos, temas o redacción que otra función integrará.
- **3 — autonomía:** la IA ejecuta e integra la fase; la salida sigue sujeta a los puntos de control.

El nivel describe la delegación, no la calidad. Una ruta autónoma puede usar el nivel 3 en todas las fases y aun así reconocer límites epistemológicos.

Registrar:

- entorno, modelo y versión, cuando estén a la vista;
- fecha;
- parámetros visibles;
- límites de contexto;
- procesamiento local o remoto, cuando se conozca;
- retención y políticas conocidas;
- correspondencia entre la posición epistemológica y el tipo de inferencia solicitado;
- técnicas de verificación.

Usar “no informado por el entorno” en lugar de adivinar.

## 3. Registro de interacciones

Usar en todas las fases:

| ID | Fase/función | Entorno/modelo | Objetivo y prompt depurado | Fuentes por ID | Artefacto | Verificación | Intervención humana/efecto |
|---|---|---|---|---|---|---|---|

Registrar la instrucción reproducible o una versión depurada que baste para reconstruir la tarea. Si el prompt incluye datos sensibles, registrar plantilla, finalidad, ID de las fuentes y hash del archivo seguro, no el contenido completo.

No registrar:

- razonamiento interno oculto;
- credenciales o tokens;
- identificadores personales innecesarios;
- conversaciones completas cuando baste un resumen auditable.

## 4. Participación humana

Usar:

| Fase | Participante/papel | Intervención | Efecto analítico | Pendiente |
|---|---|---|---|---|
| F0–F6 | no hubo/descripción |  |  |  |

Distinguir entre aportar contexto, tomar decisiones metodológicas, revisar la interpretación, validar fragmentos, dialogar con participantes y revisar la edición. No resumir todo como “validado”.

## 5. Ética y privacidad

Registrar:

- autorización declarada para usar el corpus;
- si el consentimiento menciona la IA;
- sensibilidad e identificadores;
- entorno de procesamiento;
- minimización y desidentificación;
- incertidumbres y límites de lo que se puede afirmar.

Nunca inventar aprobación ética ni consentimiento. La incertidumbre puede permitir el análisis a pedido del usuario, pero impide afirmar que la adecuación ética está confirmada. Cuando el usuario pida continuar, anonimizar de manera predeterminada la copia de trabajo y la salida, conservar la procedencia con ID seguros y registrar la pérdida de trazabilidad. Volver a preguntar solo si la identidad es indispensable para la pregunta.

### Comprobación de identificadores antes de la entrega

Ejecutar `auditar_analise.py privacidade` sobre la carpeta de salida, pasando en `--nomes` la lista de nombres reales cuando el usuario la haya proporcionado. El script devuelve candidatos: correos electrónicos, teléfonos, CPF (documento de identidad fiscal brasileño), perfiles en redes, nombres informados por el usuario, nombres con apellido abreviado y posibles nombres propios. Muchos candidatos serán lugares, instituciones o autores.

La decisión es del usuario. Mostrar la lista agrupada por clase, con las apariciones, y preguntar qué hacer con cada clase: ya es seudónimo, anonimizar, o mantener porque hay autorización. No tachar ni mantener nada sin avisar. Prestar especial atención a las personas que **no** participaron: quienes negaron el consentimiento, terceros mencionados en lo dicho, familiares.

Si el usuario determinó una ejecución sin preguntas, aplicar el criterio predeterminado (anonimizar), listar en el dosier cada reemplazo hecho y registrar `privacidad: criterio predeterminado aplicado y pendiente de confirmación`.

## 6. Estatutos

Declarar dimensiones independientes:

| Dimensión | Valores |
|---|---|
| flujo | F0–F6 ejecutado; interrumpido |
| cobertura | completa; parcial; indeterminada |
| evidencias | verificables; limitadas; inválidas |
| perfil | aislado; secuencial |
| aptitud | apto; parcial; no apto; N/A |
| cuestionamiento | independiente; informado; ausente — y con efecto estructural; sin efecto estructural |
| evaluación de los puntos de control | independiente; autoevaluación |
| privacidad | decidida por el usuario; criterio predeterminado aplicado y pendiente de confirmación; no aplicable |
| participación humana | mapa por fase |
| validación humana | realizada; parcial; ausente |
| grado de preparación | manuscrito; exploración; auditoría |

“Completo” exige cobertura del corpus declarado y accesible y `PASS` en los puntos de control sustantivos. No exige participación humana. “Listo para manuscrito” exige además citas verificadas y estatutos coherentes.

Formulación máxima:

> ATR autónomo completo en el alcance declarado y auditable; redacción lista para incorporarse a un manuscrito; sin validación humana.

No prometer publicación, verdad, equivalencia humana ni aprobación ética.
