# Casos múltiples

## Contenido

1. El riesgo
2. Aislamiento entre casos
3. Lo que solo existe aquí
4. Detector de semejanza
5. Síntesis comparativa
6. Estatuto

## 1. El riesgo

Cuando el mismo agente analiza varios casos comparables en secuencia (ciudades, grupos, escuelas), el mapa del primer caso tiende a volverse molde de los siguientes. Las señales: el mismo orden de temas en todos los casos, nombres con la misma construcción, párrafos idénticos, una familiarización que ya compara un caso con otro y rasgos locales que sobreviven solo en los ejemplos. El resultado parece comparable y es, en parte, el mismo análisis aplicado varias veces.

La semejanza entre casos puede ser un hallazgo. Para serlo, tiene que haberse construido después de leer cada caso por sí mismo.

## 2. Aislamiento entre casos

En el perfil aislado:

1. un contexto por caso, que recibe el corpus de ese caso, la pregunta y F0;
2. ningún caso recibe corpus, memos, códigos, temas ni informe de otro;
3. cada caso tiene su propia carpeta de salida y su propio registro de evidencias, con el campo `caso` en las fuentes;
4. la pregunta y las decisiones de F0 son comunes; la lente, los nombres y la arquitectura de temas no lo son;
5. quedan registrados el orden de ejecución y lo que recibió cada contexto.

En el perfil secuencial, el aislamiento no se puede demostrar. Para reducir el daño: terminar y guardar cada caso antes de abrir el siguiente, no releer archivos de casos anteriores y declarar la limitación. Tratar la semejanza entre casos como sospechosa.

En cualquier perfil, no usar como punto de partida un “modelo de temas” común ni pedir que los casos sigan la misma estructura temática para facilitar la comparación. Comparar es trabajo de la síntesis.

## 3. Lo que solo existe aquí

Cada informe de caso tiene una sección con ese nombre. Responde:

- qué tema, tensión o modo de decir aparece en este caso y depende de algo propio de él (un acontecimiento, un lugar, una institución, una historia);
- qué fragmentos lo muestran;
- qué se perdería si este caso se leyera como un ejemplo más del conjunto.

Si la respuesta es “nada es específico”, mostrar la búsqueda: qué se buscó y dónde. Un detalle local que aparece en `nao_representado` y no llega al informe es la señal más común de que el molde le ganó al dato.

## 4. Detector de semejanza

Después de todos los casos:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" homogeneizacao --relatorios CASO_A/06-relatorio-final.md CASO_B/06-relatorio-final.md CASO_C/06-relatorio-final.md --templates "<PASTA_DA_SKILL>/templates" --output homogeneizacao.json
```

El script compara los informes de dos en dos, sin contar las citas ni el texto de las plantillas, y devuelve la proporción de secuencias de seis palabras en común y los títulos parecidos. Por encima del umbral, o con títulos parecidos, el par entra en alerta.

Para cada par en alerta, responder por escrito:

1. qué es igual: estructura, nombres, párrafos de método, interpretación;
2. si la interpretación igual se sostiene en los fragmentos de cada caso por separado;
3. qué se reescribirá, a partir de los datos del caso, y qué queda como convergencia para tratar en la síntesis.

El umbral es un aviso para releer, no una medida de validez. Que la semejanza sea baja no prueba sensibilidad al dato.

## 5. Síntesis comparativa

Es una fase propia, que se hace después de todos los casos con `templates/casos-multiplos/sintese-comparativa.md`. Trabaja sobre los informes y registros de los casos y vuelve al corpus cuando necesita comprobar algo.

Preguntas de la síntesis:

- qué patrones de significado atraviesan los casos, y con qué diferencia en cada uno;
- qué patrones existen en un caso y faltan en otro, y qué sugiere eso;
- dónde la misma palabra cumple funciones diferentes según el caso;
- qué no permite decir la comparación (los casos no son muestras de poblaciones).

Reglas:

- la convergencia entre casos no es validación: el mismo tipo de sistema analizó los casos;
- una categoría comparativa solo vale si cada caso la sustenta con fragmentos propios;
- la síntesis puede mostrar que el tema de un caso era, después de todo, débil; registrarlo y volver al caso, en una revisión dirigida;
- la síntesis tiene su propio cuestionamiento: una lectura rival sobre qué une y qué separa los casos.

## 6. Estatuto

Declarar, además del estatuto de cada caso:

- aislamiento entre casos: demostrado, parcial o no demostrable;
- resultado del detector y pares en alerta, con la respuesta dada;
- qué parte de la síntesis es convergencia construida y qué es solo la estructura común de los informes.
