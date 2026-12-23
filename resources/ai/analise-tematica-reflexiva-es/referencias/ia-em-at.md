# La IA en el Análisis Temático Reflexivo

## Contenido

1. Estatuto de la integración
2. Riesgos centrales
3. Controles operativos
4. Informe
5. Evidencia y límites

## 1. Estatuto de la integración

La IA puede ejecutar F0–F6, incluso sin participación humana durante el flujo. Eso constituye una ruta metodológica y técnica deliberada, no una prueba de equivalencia con un investigador humano.

Separar:

- la capacidad de producir todos los artefactos;
- la cobertura efectiva del corpus;
- la integridad de las evidencias;
- la calidad interpretativa;
- el cuestionamiento;
- la validación humana posterior.

La literatura comparativa que se usó para construir esta skill es predominantemente híbrida y suele mantener la autoridad humana final. Los estudios en que la IA trabaja sola son menos numerosos y presentan resultados frágiles para el ATR abierto. Ese panorama justifica controles fuertes, pero no obliga a esta skill a abandonar la experimentación autónoma.

## 2. Riesgos centrales

### Complacencia (sycophancy)

Tendencia a acomodar el análisis a la hipótesis, teoría o preferencia ya presentada. Controlarla con una lectura principal anterior al cuestionamiento, una lectura rival sustantiva y el registro de los cambios.

### Fabricación o pulido de citas

Un texto plausible puede ser inventado, fusionado o mejorado. Usar búsqueda exacta, localizador y `scripts/verificar_citacoes.py`. Nunca tratar la similitud semántica como literalidad.

### Ilusión de significados

Una prosa coherente puede simular profundidad sin concepto organizador, genealogía ni evidencia. Exigir la frase “este tema argumenta que...”, fuentes localizadas y una lectura rival capaz de alterar el mapa.

### Borramiento de la experiencia

Las abstracciones pueden suprimir vacilaciones, ambivalencias, marcas culturales, metáforas materiales y experiencias poco frecuentes. El riesgo puede ser silencioso y más difícil de detectar que una alucinación explícita.

### Human Experiential Content — HEC

Usar HEC (contenido experiencial humano) como lente de atención al contenido vivido, culturalmente situado o corporal que el modelado textual tiende a volver genérico. No atribuir a la IA la experiencia que solo describe.

### Reflexive Uncertainty Framework — RUF

Tratar las zonas de ambigüedad o inestabilidad como señales epistémicas por investigar, no como simple ruido. Registrar la incertidumbre y su efecto en el pasaporte del tema.

### Triangulación superficial

La convergencia entre modelos o pasadas puede reflejar entrenamiento, prompt o vocabulario compartido. No llamarla triangulación humana ni validación.

### Autoaprobación

El sistema que escribió la fase tiende a aprobarla. Lecturas rivales que no amenazan el mapa, condiciones de derrota que nunca se cumplen y puntos de control que siempre se aprueban son el síntoma. Controlarla con contextos limpios para el analista rival, el cuestionador y el evaluador, condiciones de derrota escritas por quien cuestiona y ranking forzado en la evaluación. Cuando no sea posible separar, rotular: lectura rival `informada`, puntos de control `autoevaluación`.

### Anclaje en la primera lectura

Los temas esbozados en la familiarización atraviesan la codificación sin ponerse a prueba. Registrar hipótesis en F1 y dar un destino a cada una en F5.

### Homogeneización entre casos

En estudios con varios casos, el mapa del primero se vuelve molde de los siguientes. Aislar los casos, exigir lo que es específico de cada uno y medir la semejanza entre informes.

### Voz mediada tratada como habla

Las notas de moderador, los resúmenes y las fichas de lectura entran en el corpus con la voz de quien los escribió, incluso si fue otra IA. Registrar el estatuto de cada fuente y no citar un registro mediado como habla de un participante.

### Confusión entre niveles

Los modelos pueden mezclar fragmento, código, categoría y tema. Conservar la jerarquía y exigir un concepto organizador para los temas.

## 3. Controles operativos

### Delegación explícita

Registrar nivel 0–3 por fase, función, modelo, fuentes y verificación. No usar “la IA ayudó” como descripción suficiente.

### Punto óptimo de uso (sweet spot)

Aprovechar la IA donde más aporta: búsqueda de contraejemplos, rastreo, reorganización y crítica. Someter las abstracciones temáticas a cuestionamiento y a la conservación de la experiencia antes de integrarlas.

### Responsabilidad algorítmica

Registrar las condiciones técnicas que afectaron el análisis: modelo, versión, parámetros visibles, ventana de contexto, lotes, repetición, posprocesamiento y fallas.

### Correflexión

Documentar cómo influyeron en las decisiones las instrucciones humanas, el material anterior y el procesamiento algorítmico. En la ruta sin humanos, registrar explícitamente “no hubo intervención humana” y conservar la reflexividad operativa de la IA.

### Seguridad y consentimiento

Minimizar los datos, registrar si el procesamiento es local o remoto cuando se sepa y no inventar autorización. La incertidumbre ética limita lo que se puede afirmar; no invalida automáticamente la interpretación.

## 4. Informe

Un informe inspirado en TROUT-AI, COREQ y SRQR debe incluir, cuando corresponda:

- modelo, versión, fecha y entorno;
- parámetros visibles;
- ruta y delegación por fase;
- prompts o versiones depuradas;
- corpus realmente procesado;
- métodos de verificación;
- intervenciones humanas;
- cambios después del cuestionamiento;
- limitaciones técnicas, culturales y epistemológicas;
- archivos producidos.

No registrar razonamiento interno ni datos sensibles solo para aumentar la apariencia de transparencia.

## 5. Evidencia y límites

Hallazgos usados como anclas:

- Naeem et al. (2025): la descomposición paso a paso mejora la estructura, pero no elimina la dependencia interpretativa.
- Nguyen-Trung (2025): los prompts detallados ayudan y aun así dejan confusiones conceptuales.
- Jowsey et al. (2025), Wachinger et al. (2025) y Vikan et al. (2026): las citas fabricadas y la profundidad desigual exigen una comprobación literal.
- Sakaguchi et al. (2025): los temas culturalmente situados fueron más difíciles que los temas descriptivos.
- Pretorius y Pretorius (2025): el diálogo puede reconfigurar la lectura, sin volverse requisito para toda ruta.
- Kempny et al. (2026): con frecuencia, los modelos y los parámetros se informan de manera incompleta.
- Costa y Bem-Haja (2025): la incertidumbre puede conservarse como señal epistémica.

La literatura comparativa también registra evidencia concentrada en el inicio de las transcripciones, fragmentos cortos y sin contexto, y evaluación circular cuando un modelo juzga su propia salida. Esos hallazgos orientan la matriz de distribución, la ventana de contexto obligatoria y la separación entre quien produce y quien evalúa; las referencias específicas deben comprobarse en la fuente antes de citarlas.

HEC, sycophancy, ilusión de significados, sweet spot, TROUT-AI, responsabilidad algorítmica y correflexión funcionan aquí como conceptos sensibilizadores y controles. Antes de citarlos en un manuscrito académico, verificar la referencia primaria correspondiente. La skill no convierte esos conceptos en escalas validadas.
