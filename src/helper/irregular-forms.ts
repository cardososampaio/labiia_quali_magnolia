/**
 * Forms the lexical dictionaries don't give to their lemma, for the search's
 * "all inflections": mostly irregular verbs. The English dictionary maps its
 * function words and commonest verbs to themselves, so "go" would not find
 * "went"; the Portuguese and Spanish ones give "foi" or "fue" to one verb
 * only. Forms that are far more often another, very common word ("fora",
 * "deste", "estado") are left out.
 */

/** "lemma: form form ..." per line. */
const PT = `
ser: fui foste foi fomos fostes foram fosse fosses fôssemos fôsseis fossem for fores formos fordes forem fôramos
ir: fosse
ter: tendo
dizer: dito dita ditos ditas
trazer: trago
pôr: pomos porão posto posta postos postas
querer: querido
saber: sabido
ver: veem via verão vendo vista vistas vistos
vir: vir vimos
dar: demos deem
`

const ES = `
ir: fue fueron fuera fueras fuéramos fuerais fueran fuese fueses fuesen ve
haber: hube hubiste
hacer: haces hecho hecha hechos hechas haz
decir: dicho dicha dichos dichas
poner: puesta puestos puestas
traer: traje
venir: vino ven
ver: vi vista vistas
`

const EN = `
be: am is are was were being been
have: has had having
do: does did done doing
go: goes going went gone
see: sees seeing saw seen
take: takes taking took taken
make: makes making made
say: says saying said
get: gets getting got gotten
know: knows knowing knew known
think: thinks thinking thought
come: comes coming came
give: gives giving gave given
find: finds finding found
tell: tells telling told
become: becomes becoming became
leave: leaves leaving left
feel: feels feeling felt
bring: brings bringing brought
begin: begins beginning began begun
keep: keeps keeping kept
hold: holds holding held
write: writes writing wrote written
stand: stands standing stood
hear: hears hearing heard
let: lets letting
mean: means meaning meant
set: sets setting
meet: meets meeting met
run: runs running ran
pay: pays paying paid
put: puts putting
sit: sits sitting sat
speak: speaks speaking spoke spoken
lie: lies lying lay lain lied
lay: lays laying laid
lead: leads leading led
read: reads reading
grow: grows growing grew grown
lose: loses losing lost
fall: falls falling fell fallen
send: sends sending sent
build: builds building built
understand: understands understanding understood
draw: draws drawing drew drawn
break: breaks breaking broke broken
spend: spends spending spent
cut: cuts cutting
rise: rises rising rose risen
drive: drives driving drove driven
buy: buys buying bought
wear: wears wearing wore worn
choose: chooses choosing chose chosen
eat: eats eating ate eaten
teach: teaches teaching taught
sleep: sleeps sleeping slept
win: wins winning won
fight: fights fighting fought
catch: catches catching caught
sell: sells selling sold
show: shows showing showed shown
child: children
person: people persons
man: men
woman: women
foot: feet
tooth: teeth
mouse: mice
life: lives
wife: wives
half: halves
criterion: criteria
phenomenon: phenomena
analysis: analyses
crisis: crises
thesis: theses
hypothesis: hypotheses
good: better best
bad: worse worst
`

function parse(table: string): Map<string, string[]> {
  return new Map(
    table.trim().split('\n').map((line) => {
      const [lemma, forms] = line.split(':')
      return [lemma, forms.trim().split(' ')] as const
    })
  )
}

export const IRREGULAR_FORMS: Record<'pt' | 'es' | 'en', Map<string, string[]>> = { pt: parse(PT), es: parse(ES), en: parse(EN) }
