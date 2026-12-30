# Poznámky ke scéně `vesmir`

Obloha nad Měsícem se Zemí a základnou. Krajina je `web/backdrops/vesmir.js`, stavby
`web/backdrops/kit-space.js`, rozmístění `web/backdrops/vesmir.layout.js`, kdo kudy létá
`web/cosmos.js` podle `motions.space` v `render.js`.

## Obyvatelé

Všech sedm postaví `tools/make_space.py`: planeta s prstencem, družice, kometa, létající talíř,
tříoký mimozemšťan, kosmonaut a hvězdička. Kreslí se zepředu a ve scéně pořád koukají na
diváka, takže nápis od dítěte není nikdy zrcadlově; kometa proto létá jen zleva doprava.

Oči, úsměvy a odlesky (materiály `Vnitrek` a `Odlesk`) mají vlastní barvu, zbytek vybarvuje
dítě. `eye_joint` je `null`, oči nese model sám. Pasažér talíře je jen obrys v kupoli, na modelu
má navíc oči a úsměv.

Kresba se promítá zepředu, takže co je za jiným dílem (zadní půlka prstence, boky hlavy), dostane
barvu toho, co je před ním. Proto se planeta natáčí jen o pár stupňů (`drift.sway`).

**Po vytištění listů neměnit klidovou pózu ani tvar modelu.**
