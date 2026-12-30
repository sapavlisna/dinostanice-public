# Poznámky ke scéně `dvorek`

Venkovský dvorek mezi moravskou chalupou a stodolou. Krajina je `web/backdrops/dvorek.js`,
věci skládá `web/backdrops/kit-farm.js` a rozmístění je v `web/backdrops/dvorek.layout.js`.
Chalupa a stodola stojí až za zadními drahami, proto jsou upečené do pozadí; plot, studna,
kurník, koryto a ostatní věci jsou živě ve 3D a zvířata je obcházejí.

Slepice a králík mají zakázané zadní dráhy (`except`), byli by tam nečitelně malí.

## Prase, ovečka, slepice, králík

Tvar je stažený, kostra a klipy jsou z `tools/make_dvorek.py`. Úhly kostí se počítají zpětně
z toho, kde má být noha, takže při kroku opravdu stojí na zemi. Králík neběhá, ale skáče:
polovinu cyklu nemá oporu a scéna ho mezitím posouvá průměrnou rychlostí.

`tools/gait_report.py` měří jen kosti pojmenované `Back…`, u těchto čtyř proto hlásí prokluz
0 %, i kdyby klouzali.

Předloha vzniká z klipu `Sheet`: vzdálenější nohy (na listu je blíž pravý bok) jsou o kus
vedle, ať jsou vidět všechny. **Po vytištění listů klip `Sheet` neměnit.**

Ovečka má klíč `ovecka`, ne `sheep`: `sheep` a jeho značka 40 patří listům ze zrušeného
Betléma, které mají jiný tvar.

## Osel

Model i poloha na listu jsou z Betléma beze změny, starý vytištěný list platí dál.
Zmizela jen okénka anděla a hvězdy.
