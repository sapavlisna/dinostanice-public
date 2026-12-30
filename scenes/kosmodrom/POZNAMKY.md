# Poznámky ke scéně `kosmodrom`

Odpalovací rampy u moře za soumraku. Krajina je `web/backdrops/kosmodrom.js`, stavby
`web/backdrops/kit-space.js`, rozmístění `web/backdrops/kosmodrom.layout.js`, chování raket
`web/rockets.js`.

## Rakety

Všech šest postaví `tools/make_rocket.py`: kreslenou `raketa` a pět podle skutečných — `mesicni`
(Saturn V), `raketoplan` (Space Shuttle), `trojita` (Falcon Heavy), `sojuz` a `hvezdna_lod`
(Starship). Skutečné jsou mnohem štíhlejší, tyhle jsou schválně baculaté, ať je co vybarvovat.

Na listu leží naležato špičkou doprava (`axes: [1, 2, 0]`), tak vyplní A4 na šířku; ve scéně
stojí. `flip: [1, 1, 1]` drží strany tak, aby nápis od dítěte nebyl zrcadlově. Kresba se promítá
z boku, takže přední ploutev je na listu jen úzký proužek uprostřed. Divák kouká ze strany −X,
proto je raketoplán na nádrži tam; zezadu ho scéna nikdy neukáže.

Plameny šlehají z kostí `Jet…`. Úniková věžička měsíční rakety a Sojuzu je na listu nejtenčí
místo, tenčí už by se nevybarvila.

`eye_joint` je `null`, rakety oko nemají. Odlesk na skle (materiál `Odlesk`) a vnitřek trysky
(`Vnitrek`) mají vlastní barvu, zbytek vybarvuje dítě.

**Po vytištění listů neměnit klidovou pózu ani tvar modelu.**
