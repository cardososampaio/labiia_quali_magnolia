[Português](README.md) · **Español** · [English](README.en.md)

# labiia_quali

Software libre de análisis de datos cualitativos (QDA) en español, portugués e
inglés, construido sobre [Magnolia](https://github.com/caledavis/Magnolia), de
Cale Davis. El README original de Magnolia, con la descripción completa de las
funciones heredadas, está en [README.magnolia.md](README.magnolia.md), en inglés.

[Sitio web](https://cardososampaio.github.io/labiia_quali/es/) ·
[Manual](https://cardososampaio.github.io/labiia_quali/manual/es/) ·
[Novedades](CHANGELOG.labiia.md) (en portugués)

## Descargar

Los instaladores están en la [página de la versión más reciente](https://github.com/cardososampaio/labiia_quali_magnolia/releases/latest).

| Sistema | Archivo |
|---|---|
| Windows 10 u 11, de 64 bits | `labiia_quali_<versión>_x64-setup.exe` |
| Mac con chip Apple, macOS 13.5 o posterior | `labiia_quali_<versión>_aarch64.dmg` |
| Mac con procesador Intel, macOS 13.5 o posterior | `labiia_quali_<versión>_x64.dmg` |
| Ubuntu 22.04, Linux Mint, Debian 12 o posteriores | `labiia_quali_<versión>_amd64.deb` |
| Fedora | `labiia_quali_<versión>_x86_64.rpm` |
| Otros sistemas Linux, sin instalar | `labiia_quali_<versión>_x86_64.AppImage` |

El programa no tiene la firma de pago de Microsoft ni la de Apple, por eso el
sistema puede mostrar un aviso la primera vez que lo abras. El manual explica
qué hacer en [Instalación](https://cardososampaio.github.io/labiia_quali/manual/es/instalacao.html).

## El programa en uso

Un tutorial en video, en portugués, muestra labiia_quali en uso, desde el
proyecto abierto hasta la codificación del material. Haz clic en la miniatura
para verlo en YouTube.

[![Tutorial en video de labiia_quali, en portugués](https://img.youtube.com/vi/QVVkoND5OUU/maxresdefault.jpg)](https://www.youtube.com/watch?v=QVVkoND5OUU)

Dentro del programa, la pestaña **Ayuda** tiene un **tutorial guiado**, con
escenas animadas, y la pantalla de inicio abre un **proyecto de ejemplo**: una
investigación completa sobre inundaciones, con material real y público, ya
codificada y analizada. La codificación del ejemplo fue hecha por inteligencia
artificial, sin revisión humana, y el proyecto está en portugués.

## Qué cambia respecto a Magnolia

- **Interfaz en español, portugués de Brasil e inglés.** El programa se abre en
  el idioma de la computadora (en inglés, si no es ninguno de los tres), y se
  cambia en Preferencias → General → Idioma. Los términos Características y
  Atributos reemplazan a Etiquetas y Categorías.
- **Análisis con IA** en los tres idiomas: temático, completo o rápido, de
  contenido, **teoría fundamentada** y **análisis del discurso**. Cada uno
  entrega un informe con los fragmentos que lo sustentan, y dos pueden hacerse al
  mismo tiempo. La conexión con Claude Desktop, Claude Code, ChatGPT, Codex y
  Antigravity está en una sola pantalla.
- **Transcripción automática de audio y video**, en español, portugués e inglés,
  hecha en la propia computadora: ninguna grabación se envía a nadie. Separa las
  voces, marca el tiempo de cada línea y muestra lo que se dice como subtítulos,
  que se pueden exportar en SRT y WebVTT. Hay un modelo pequeño, uno mediano y
  uno grande por idioma, que se descargan la primera vez. El texto se debe
  revisar con la grabación.
- **Casos y hablantes, fichas y cuadrícula de atributos**, para organizar quién
  dijo qué y comparar personas y grupos.
- **Código sensible y enmascaramiento** de lo que sale del programa.
- **Conteo de palabras en portugués**: viene de Magnolia 2.1, que lee enteras
  las palabras con acentos y trae una lista de palabras vacías en portugués, que
  se puede editar en la herramienta de frecuencia de palabras. Los números y las
  fechas siguen el formato de la región de la computadora.
- **Codificación sin arrastrar**. Selecciona un fragmento y haz clic en la
  flecha junto a la selección para aplicar un código o crear otro. Para crear un
  código sin vincularlo a un fragmento, quita la selección antes de hacer clic
  en **+** en el panel **Códigos**. Así, el fragmento anterior no recibe el
  código nuevo por error.
- **Selección manual en lugar de arrastrar**: el botón "Seleccionar
  manualmente…" permite elegir elementos en una lista en la Consulta, en el
  selector de documentos, al agrupar, en la matriz de síntesis, en Informes y en
  el Mapa de relaciones.
- **Aspecto de Windows**: cinta de opciones con colores por familia de acción,
  botón Iniciar, barra de estado y tema de Windows claro u oscuro.
- **Pregunta antes de cerrar**: si hay cambios, el programa pregunta si debe
  guardar. Con No, el proyecto vuelve a la última vez que lo guardaste.
- **Deshacer la última codificación** de cada código, con el botón derecho.
- **Actualización automática desactivada**: el actualizador heredado instalaría
  versiones de Magnolia encima de labiia_quali. Volverá a activarse cuando
  labiia_quali tenga su propio canal de versiones.

## Análisis léxicos

La pestaña **Análisis léxicos** de la cinta reúne trece pruebas que vienen de
[labiia_lex](https://github.com/cardososampaio/labiia_lex): Nube de palabras,
CHD (método Reinert), Similitud, Emociones, Asociaciones de palabras clave,
Tópicos LDA, Mapa temático, Red textual, YAKE, Sentimiento, Árbol de palabras,
Bigramas y Trigramas. La misma pestaña trae el **Análisis por diccionario**, que
cuenta palabras y expresiones de categorías escritas por ti, muestra cada
fragmento para revisarlo y codifica los que aceptes. Cada prueba se abre en una
pestaña con el selector de documentos, el idioma del corpus (portugués, inglés o
español) y los parámetros de labiia_lex, con los mismos valores predeterminados.
Los resultados (imágenes, tablas y resumen) se pueden exportar en PNG, SVG y CSV
y quedan guardados dentro del archivo del proyecto.

**Cómo funciona**

- **Preparación del corpus** (TypeScript, en un proceso de fondo): cada
  documento es un texto, cortado en segmentos de unas 40 palabras, y las
  palabras se lematizan con los diccionarios de IRaMuTeQ. Todas las pruebas usan
  los mismos segmentos y las mismas palabras que labiia_lex, para que el mismo
  corpus dé los mismos resultados: solo cuentan para las 40 las palabras que
  labiia_lex conserva (fuera de la lista Snowball; las palabras con puntuación
  interna, como "1.1" u "o.com", cuentan enteras); los documentos se leen en
  orden alfabético de nombre (la CHD, el LDA y el Mapa temático cambian según el
  orden, y así el resultado no depende del orden de importación); y una línea
  que empieza con `****` o `-*` se trata como encabezado del formato de
  IRaMuTeQ: queda fuera y el corte vuelve a empezar después de ella. Las palabras
  vacías que labiia_lex elimina permanecen en el texto de los segmentos que se
  muestran, para que sigan siendo legibles, pero las pruebas no las leen. El
  corpus preparado se guarda en una caché en disco: la segunda ejecución con los
  mismos documentos empieza de inmediato.
- **Motores en R**: Nube de palabras, Similitud, Emociones, LDA y CHD usan los
  mismos scripts de R de labiia_lex y de IRaMuTeQ. R (4.0 o posterior) debe estar
  instalado; los paquetes que faltan se instalan, con tu confirmación, en una
  carpeta propia de labiia_quali (en Windows,
  `%LOCALAPPDATA%\labiia_quali\R\library`).
- **Los demás cálculos y gráficos** se hacen en TypeScript y reproducen los
  algoritmos y el dibujo (matplotlib) de labiia_lex.

Comprobado con el corpus "Grupos focais - politica" de labiia_lex: Nube de
palabras (imagen idéntica píxel a píxel), Bigramas, Trigramas, Árbol de
palabras, Asociaciones, CHD y Mapa temático dan los mismos números que
labiia_lex.

**Diferencias respecto a labiia_lex**, elegidas para corregir errores:

- Los saltos de línea escritos como "\n" en el texto no se convierten en palabras
  falsas ("neu", "nolha").
- Los documentos aparecen con su nombre, no como "Doc_0", "Doc_1".
- YAKE cuenta las apariciones reales de cada expresión y lee cada segmento como
  una oración (labiia_lex le entrega el corpus como una sola oración, y las
  puntuaciones empatan).
- Similitud elige las palabras por la frecuencia del lema (labiia_lex usaba la
  frecuencia de la forma escrita igual al lema y perdía verbos frecuentes, como
  "achar").
- Sentimiento y Emociones también leen las palabras que labiia_lex elimina antes
  de las pruebas ("mesmo", "são").
- Una línea `****` dentro de un documento no lo divide en dos documentos en el
  LDA ni en el Mapa temático.
- El dendrograma con palabras de la CHD usa el árbol que construyó la CHD.
- Los segmentos típicos de la CHD se encuentran por los lemas.
- La clasificación doble de la CHD sigue el método de IRaMuTeQ.
- Similitud, la CHD y los AFC usan una semilla fija: el mismo corpus da siempre
  la misma figura.

**Desempeño medido** con un corpus de cerca de 1 millón de palabras: preparación
en 1,5 a 3 segundos, lectura de la caché en menos de 0,1 segundos y la mayoría
de las pruebas en menos de 2 segundos (YAKE en 5 a 12 segundos, según la carga
de la computadora; las pruebas en R dependen de R). Pico de memoria de cerca de
350 MB.

**Variables de los documentos**: cada característica de un documento se convierte
en una variable en el formato de IRaMuTeQ (`*atributo_valor`, o
`*caracteristica_nome` para las características sin atributo), igual que la
carpeta (`*pasta_nome`). La CHD muestra las variables más asociadas a cada clase
(tabla "Variables por clase" y AFC de las variables). Una característica en un
atributo de tipo **fecha** da la fecha del documento (dd/mm/aaaa, mm/aaaa, aaaa o
aaaa-mm-dd); con fechas, Sentimiento y LDA ganan la línea de tiempo. Los
documentos sin fecha quedan fuera de las líneas de tiempo.

**Origen "Códigos"**: en lugar de los documentos enteros, las pruebas se pueden
ejecutar sobre los fragmentos codificados. Elige los códigos (con o sin
subcódigos) y cada fragmento codificado de los documentos seleccionados se
convierte en un texto, que hereda las variables y la fecha de su documento y
recibe la variable `*codigo_nome`. Un mismo fragmento codificado con varios
códigos entra una sola vez, con todas las variables de código. En la CHD, los
fragmentos siguen agrupados por el documento de origen. Los fragmentos sin texto
(áreas de imagen o de PDF) quedan fuera, con un aviso.

Los créditos de los diccionarios, léxicos y scripts incluidos están en
[resources/lexical/README.md](resources/lexical/README.md), en portugués.

## Importar un libro de códigos

En Libro de códigos → **Importar libro de códigos** se aceptan archivos REFI-QDA
(`.qdc`) y libros de códigos escritos en Word (`.docx` y `.doc`), OpenDocument
(`.odt`), RTF (`.rtf`) y Markdown (`.md`). Las categorías son los códigos padre;
los códigos son los hijos, los nietos y así sucesivamente. En un documento, el
programa reconoce tres formas de escribir, una por documento:

- **Títulos de Word**: Título 1 es categoría, Título 2 es código, Título 3 es
  subcódigo (en Markdown, `#`, `##`, `###`);
- **Negrita y número**: una línea entera en negrita que empieza con un número
  ("1. Nivel de reflexión") es categoría; las líneas numeradas sin negrita
  ("0. ninguna", "1. opinión") son sus códigos;
- **Numeración**: "1." es categoría, "1.1" es código, "1.1.1" es subcódigo, o el
  nivel de una lista numerada.

El texto que sigue a un elemento se convierte en su descripción; lo que viene
antes de la primera categoría se trata como introducción y queda fuera, y un
título único al inicio es el nombre del libro. El programa elige solo la forma
que mejor explica el documento, y nada entra en el proyecto antes de la vista
previa: en ella puedes cambiar la forma de lectura, desmarcar líneas, subir o
bajar de nivel un elemento y conservar o quitar los números de los nombres. El
`.doc` se convierte antes con Word o, si no está, con LibreOffice; sin ninguno de
los dos, el programa pide guardarlo como `.docx`. Las tablas dentro del documento
no se leen.

## Base técnica

Desde la versión 0.2.0, labiia_quali funciona sobre la base de Magnolia 2: Tauri,
con el núcleo escrito en Rust, y la interfaz en React. El motor de los análisis
léxicos sigue en TypeScript, sin cambios de lógica, y se ejecuta en un programa
auxiliar Node incluido en el instalador, que llama a R. El mismo programa auxiliar
transcribe las grabaciones, en un proceso aparte, con
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) y ONNX Runtime. Los proyectos de la
versión 0.1 se abren en la 0.2.0 con todo, incluidos los resultados léxicos
guardados, y al revés también.

## Cómo ejecutarlo en desarrollo

Requisitos: Windows 10 u 11, macOS o Linux; Node.js 24 o posterior; Rust (rustup;
en Windows, con MSVC); y, para los cinco análisis que usan R, R. En Linux, las
bibliotecas del sistema están en [linux.yml](.github/workflows/linux.yml).

```bash
npm ci
npm run prepare:helper   # Node auxiliar (versión fija, verificada) y empaquetado
npm run dev
```

Pruebas: `npm run typecheck`, `npx vitest run` y `cargo test --workspace`.
Detalles para quien programa en [AGENTS.md](AGENTS.md), en portugués.

## Generar los instaladores

```bash
npm run build
```

En Windows, genera
`target/release/bundle/nsis/labiia_quali_<versión>_x64-setup.exe`, el asistente en
español, portugués e inglés. Después de copiar los archivos, busca R y pregunta si
debe instalar lo que falta: los paquetes, si encuentra R 4.5 o posterior, o R
4.6.1 de CRAN (verificado con SHA-256, solo para tu usuario, sin contraseña de
administrador) y los paquetes, si no lo encuentra. El programa funciona sin R; los
análisis que lo necesitan lo avisan.

Para instalar sin pantallas: `labiia_quali_<versión>_x64-setup.exe /S /R=packages`
(o `/R=install-r`, `/R=skip`).

Los archivos para Mac y Linux se generan y se prueban en GitHub, con
[mac.yml](.github/workflows/mac.yml) y [linux.yml](.github/workflows/linux.yml).

## Traducciones

La interfaz usa el sistema de traducción de Magnolia: cada texto tiene una clave
(`t('labiia.lexical.run')`) y las traducciones están en
`src/renderer/locales/pt-BR.json`, `es.json` y `en.json`. Los términos de
labiia_quali (Características y Atributos en lugar de Etiquetas y Categorías, y el
nombre del programa) están en una capa propia, en `src/renderer/locales/labiia/`,
para que las versiones nuevas de Magnolia entren sin conflicto.

## Licencia

labiia_quali se distribuye bajo la [EUPL-1.2](LICENSE), la licencia de Magnolia,
del que deriva. Quien lo redistribuya, modificado o no, debe usar la EUPL-1.2 o
una de las licencias compatibles que figuran en su anexo, ofrecer el código fuente
y conservar los avisos de autoría y de licencia. Los análisis léxicos vienen de
labiia_lex (GPL-3.0 o posterior) e incluyen obras con licencias propias (scripts y
diccionarios de IRaMuTeQ bajo GPL, YAKE bajo LGPL-3.0, ElhPolar bajo LGPLLR,
OpLexicon), que figuran en
[resources/lexical/README.md](resources/lexical/README.md). El léxico de emociones
NRC, que usa el paquete de R syuzhet en la prueba Emociones, es libre para
investigación y enseñanza; el uso comercial requiere una licencia del National
Research Council Canada. R y los paquetes de CRAN no vienen dentro del programa y
cada uno tiene su licencia (la lista está en Ayuda → Licencia).

Los modelos de transcripción tampoco vienen dentro del programa: se descargan de
huggingface.co y github.com cuando la persona elige uno, y cada uno tiene su
licencia. El modelo pequeño de portugués es CC BY-NC 4.0, solo para uso no
comercial, y la ventana lo avisa; los demás son CC BY 4.0 o Apache-2.0.
