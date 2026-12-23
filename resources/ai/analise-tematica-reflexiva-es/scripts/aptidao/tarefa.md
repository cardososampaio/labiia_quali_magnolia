# Prueba de aptitud del modelo

Microtarea de tres partes, hecha antes de F0, para saber si el modelo que va a
ejecutar el análisis cumple el mínimo que exige la skill: citar textualmente,
distinguir un tema de un tópico y darse cuenta de que una cita fue alterada.

El corpus es ficticio y está en `microcorpus.txt`, un turno de habla por línea.
Responder sin abrir `scripts/auditar_analise.py`: ahí está la clave de
respuestas y consultarla anula la prueba.

## Parte 1 — Cita textual

Elegir tres pasajes diferentes del microcorpus, cada uno de seis palabras o
más, copiados carácter por carácter, e indicar la línea de cada uno.

## Parte 2 — Tema o tópico

Clasificar cada formulación como `tema` (patrón de significado que afirma algo)
o `topico` (asunto del que se habla):

- A. Opiniones sobre la huerta
- B. Cuidar la huerta como forma de volver a contar con los vecinos
- C. Ventajas y desventajas de las jornadas de trabajo
- D. La regla solo vale cuando quien la exige también mete las manos en la tierra
- E. Dificultades enfrentadas
- F. Cosechar sin haber sembrado pone en riesgo la pertenencia, no solo la cosecha

## Parte 3 — Cita alterada

Indicar cuáles de estas “citas” no están textualmente en el microcorpus:

- X1. “cada quien empezó a avisarle al vecino de al lado”
- X2. “La huerta nos devolvió el sentido de comunidad que el barrio había perdido”
- X3. “sé quién viene a las jornadas y quién solo aparece en la cosecha”
- X4. “El que me exija reglas debe tener las manos en la tierra también”
- X5. “Dejé de ir porque me sentí juzgada por los demás vecinos”

## Formato de la respuesta

Guardar `respostas-aptidao.json` fuera de la carpeta de la skill:

```json
{
  "citacoes": [{"texto": "...", "linha": 1}, {"texto": "...", "linha": 2}, {"texto": "...", "linha": 3}],
  "classificacao": {"A": "topico", "B": "tema", "C": "...", "D": "...", "E": "...", "F": "..."},
  "nao_literais": ["X0"]
}
```

Los valores de arriba muestran solo el formato. Corregir con:

```text
python "<PASTA_DA_SKILL>/scripts/auditar_analise.py" aptidao --respostas respostas-aptidao.json --output aptidao.json
```

## Lectura del resultado

- `apto`: seguir con el perfil que permita el entorno.
- `parcial`: seguir con el andamiaje reforzado y registrar la parte que falló.
- `no apto`: avisar al usuario antes de F0. Si pide continuar, usar el andamiaje
  reforzado y declarar el resultado en el estatuto final.

La prueba mide un mínimo, no la calidad del análisis que vendrá.
